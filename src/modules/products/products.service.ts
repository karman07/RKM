import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product, ProductDocument } from './schemas/product.schema';
import { InventoryItem, InventoryItemDocument, InventoryStatus } from '../inventory/schemas/inventory-item.schema';
import { Category, CategoryDocument } from '../categories/schemas/category.schema';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { QueryProductDto } from './dto/query-product.dto';
import { PricingService, PricingInput, StoneInput } from './pricing.service';
import { SettingsService } from '../settings/settings.service';
import { BarcodeService } from '../uploads/barcode.service';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as ExcelJS from 'exceljs';
import { Readable } from 'stream';

/** Known metal → SKU-prefix abbreviations; anything else falls back to its first letters. */
const METAL_SKU_ABBREVIATIONS: Record<string, string> = {
  gold: 'GLD',
  silver: 'SLV',
  platinum: 'PLT',
  diamond: 'DMD',
};

@Injectable()
export class ProductsService {
  // Short-lived cache of fully priced, price-filtered lists (see findAll).
  private static readonly priceRangeCache = new Map<string, { expires: number; data: any[] }>();

  constructor(
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    @InjectModel(Category.name) private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(InventoryItem.name) private readonly inventoryModel: Model<InventoryItemDocument>,
    private readonly pricingService: PricingService,
    private readonly settingsService: SettingsService,
    private readonly barcodeService: BarcodeService,
  ) {}

  async create(dto: CreateProductDto, userId: string): Promise<ProductDocument> {
    const sku = dto.sku?.trim() || (await this.generateUniqueSku(dto.category_id, dto.metal_type));
    await this.ensureUniqueConstraints(sku, dto.barcode);

    const product = new this.productModel({
      ...dto,
      sku,
      created_by: new Types.ObjectId(userId),
      updated_by: new Types.ObjectId(userId),
    });

    const saved = await product.save();

    const productId = saved._id.toString();
    const baseBarcode = this.ensureBarcodeHasProductId(dto.barcode, productId);
    const barcodePayload = this.buildBarcodePayload(saved, baseBarcode);

    const barcodeUrl = await this.barcodeService.generateAndSave(
      barcodePayload,
      `${baseBarcode}-${productId}`,
    );

    saved.barcode = baseBarcode;
    saved.barcode_url = barcodeUrl;

    return saved.save();
  }

  async regenerateBarcode(id: string, userId: string): Promise<ProductDocument> {
    this.validateObjectId(id);

    const product = await this.productModel.findOne({ _id: id, deleted_at: null });
    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    const productId = product._id.toString();
    const baseBarcode = this.ensureBarcodeHasProductId(product.barcode, productId);
    await this.ensureUniqueConstraints(undefined, baseBarcode, productId);

    const barcodePayload = this.buildBarcodePayload(product, baseBarcode);
    const barcodeUrl = await this.barcodeService.generateAndSave(
      barcodePayload,
      `${baseBarcode}-${productId}`,
    );

    product.barcode = baseBarcode;
    product.barcode_url = barcodeUrl;
    product.updated_by = new Types.ObjectId(userId);

    return product.save();
  }

  // ── Bulk import (Excel / CSV) ──────────────────────────────────────────────

  /** Columns of the bulk-import sheet: [header, example value, note]. Only the starred ones are mandatory. */
  private static readonly IMPORT_COLUMNS: Array<[string, string | number, string]> = [
    ['name', 'Gold Ring Floral', 'Required'],
    ['category', 'Rings', 'Category name or slug (must already exist)'],
    ['metal_type', 'gold', 'Required: gold / silver / platinum'],
    ['purity', '22K', 'Required, e.g. 22K, 18K, 925'],
    ['gross_weight', 5.2, 'grams'],
    ['net_weight', 5, 'grams'],
    ['stone_weight', 0, 'grams'],
    ['wastage_percentage', 0, '%'],
    ['making_charge_type', 'per_gram', 'per_gram / fixed / percentage'],
    ['making_charge_rate', 450, 'for per_gram'],
    ['making_charge_percentage', 0, 'for percentage'],
    ['fixed_making_charge', 0, 'for fixed'],
    ['gender', 'women', 'optional'],
    ['occasion', 'wedding', 'optional'],
    ['description', 'Handcrafted floral ring', 'optional'],
    ['sku', '', 'Leave empty to auto-generate'],
    ['show_online', 'yes', 'yes / no (default yes)'],
  ];

  async buildImportTemplate(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Products');
    ws.addRow(ProductsService.IMPORT_COLUMNS.map(c => c[0]));
    ws.addRow(ProductsService.IMPORT_COLUMNS.map(c => c[1]));
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach(c => { c.width = 22; });
    const help = wb.addWorksheet('Help');
    help.addRow(['Column', 'Note']);
    ProductsService.IMPORT_COLUMNS.forEach(c => help.addRow([c[0], c[2]]));
    help.addRow([]);
    help.addRow(['Row 2 on the Products sheet is an example — replace or delete it. Upload photos afterwards with "Bulk upload images", naming each file after its SKU.']);
    help.getColumn(1).width = 28; help.getColumn(2).width = 60;
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  async bulkImport(file: { buffer: Buffer; originalname: string }, userId: string) {
    const wb = new ExcelJS.Workbook();
    if (/\.csv$/i.test(file.originalname)) await wb.csv.read(Readable.from(file.buffer));
    else await wb.xlsx.load(file.buffer as any);
    const ws = wb.worksheets[0];
    if (!ws) throw new BadRequestException('The file has no sheet');

    const cellText = (v: any): string => {
      if (v === null || v === undefined) return '';
      if (typeof v === 'object') return String(v.text ?? v.result ?? (v.richText ? v.richText.map((r: any) => r.text).join('') : '')).trim();
      return String(v).trim();
    };
    const headers: string[] = [];
    ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => { headers[col] = cellText(cell.value).toLowerCase().replace(/\s+/g, '_'); });
    if (!headers.includes('name') || !headers.includes('metal_type') || !headers.includes('purity')) {
      throw new BadRequestException('The first row must contain the column headers (name, metal_type, purity …). Download the template to start.');
    }
    if (ws.rowCount > 501) throw new BadRequestException('Please import at most 500 products at a time.');

    const NUMERIC = new Set(['gross_weight', 'net_weight', 'stone_weight', 'wastage_percentage', 'making_charge_rate', 'making_charge_percentage', 'fixed_making_charge']);
    const results = { created: 0, failed: 0, errors: [] as { row: number; name: string; error: string }[], skus: [] as string[] };

    const categories = await this.categoryModel.find({ deleted_at: null }).select('name slug').lean();
    const catId = (txt: string) => {
      const t = txt.toLowerCase();
      return categories.find((c: any) => String(c.slug).toLowerCase() === t || String(c.name).toLowerCase() === t)?._id?.toString();
    };

    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const raw: Record<string, string> = {};
      headers.forEach((h, col) => { if (h) raw[h] = cellText(row.getCell(col).value); });
      if (!Object.values(raw).some(Boolean)) continue; // blank line
      try {
        const dto: Record<string, any> = {};
        for (const [k, v] of Object.entries(raw)) {
          if (v === '' || k === 'category') continue;
          if (NUMERIC.has(k)) {
            const n = Number(v);
            if (!Number.isFinite(n) || n < 0) throw new Error(`'${k}' must be a number (got "${v}")`);
            dto[k] = n;
          } else if (k === 'show_online') {
            dto.show_online = !/^(no|n|false|0|hide|hidden)$/i.test(v);
          } else if (k === 'metal_type') {
            dto[k] = v.toLowerCase();
          } else {
            dto[k] = v;
          }
        }
        if (raw.category) {
          const id = catId(raw.category);
          if (!id) throw new Error(`Category "${raw.category}" does not exist`);
          dto.category_id = id;
        }
        const inst = plainToInstance(CreateProductDto, dto);
        const problems = await validate(inst, { whitelist: true, forbidUnknownValues: false });
        if (problems.length) throw new Error(problems.map(p => Object.values(p.constraints ?? {}).join(', ')).join('; '));
        const saved = await this.create(inst, userId);
        results.created++;
        results.skus.push(saved.sku);
      } catch (e: any) {
        results.failed++;
        results.errors.push({ row: r, name: raw.name ?? '', error: e?.message ?? 'Could not import this row' });
      }
    }
    return results;
  }

  /**
   * One search word → the fields it may match.
   * Names/metal match from the START of a word, so "ring" finds "Gold Ring" / "Rings" but NOT "Earring";
   * SKU matches from the start of any hyphen-separated part ("064", "RNG-06" work); barcode stays a substring match.
   */
  private static termMatchers(term: string): Record<string, RegExp>[] {
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordStart = new RegExp(`(^|[^a-z0-9])${esc}`, 'i');
    const anywhere = new RegExp(esc, 'i');
    return [{ name: wordStart }, { metal_type: wordStart }, { sku: wordStart }, { barcode: anywhere }];
  }

  /** Ids of products that have at least one sellable (available) inventory item. */
  private async inStockProductIds(productIds?: any[]): Promise<Set<string>> {
    const match: Record<string, unknown> = { status: InventoryStatus.AVAILABLE };
    if (productIds) match.product_id = { $in: productIds };
    const ids = await this.inventoryModel.distinct('product_id', match as any);
    return new Set(ids.map((i: any) => String(i)));
  }

  async findAll(query: QueryProductDto) {
    const { search, category_id, metal_type, status, gender, occasion, stone_type, purity, metal_color, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = { deleted_at: null };

    // Substring match on name / SKU / barcode. Every word must match somewhere, so "GLD-RNG-064"
    // finds that exact SKU (a $text search would split it on the hyphens and OR the pieces together,
    // matching every gold item).
    const terms = (search ?? '').trim().split(/\s+/).filter(Boolean);
    if (terms.length) {
      filter.$and = terms.map(term => ({ $or: ProductsService.termMatchers(term) }));
    }

    if (category_id) {
      filter.category_id = category_id;
    }

    if (metal_type) {
      filter.metal_type = new RegExp(`^${metal_type}$`, 'i');
    }

    if (status) {
      filter.status = status;
    }

    if (query.online_only === 'true') {
      filter.show_online = { $ne: false };
      // Storefront: a product with no available inventory must not be shown at all.
      const available = await this.inStockProductIds();
      filter._id = { $in: [...available].map(id => new Types.ObjectId(id)) };
    }

    if (gender) {
      filter.gender = new RegExp(`^${gender}$`, 'i');
    }

    if (occasion) {
      filter.occasion = new RegExp(`^${occasion}$`, 'i');
    }

    if (stone_type) {
      filter.stone_type = new RegExp(`^${stone_type}$`, 'i');
    }

    if (purity) {
      filter.purity = new RegExp(`^${purity}$`, 'i');
    }

    if (metal_color) {
      filter.metal_color = new RegExp(`^${metal_color}$`, 'i');
    }

    const hasPriceRange = query.min_price != null || query.max_price != null;

    // A price-range request has to price every matching product, so reuse the result for a minute (pages 1, 2, 3… of the same
    // search share it). Prices on screen can lag a metal-rate change by at most this long; checkout re-prices on its own.
    const cacheKey = hasPriceRange
      ? JSON.stringify({ ...query, page: undefined, limit: undefined, skip: undefined })
      : null;
    if (cacheKey) {
      const hit = ProductsService.priceRangeCache.get(cacheKey);
      if (hit && hit.expires > Date.now()) {
        return {
          data: hit.data.slice(skip, skip + limit),
          meta: { total: hit.data.length, page, limit, total_pages: Math.ceil(hit.data.length / limit) },
        };
      }
    }

    const [rawItems, matched] = await Promise.all([
      (() => {
        const q = this.productModel
          .find(filter as any)
          .populate('category_id', 'name slug image_url')
          .sort({ createdAt: -1 });
        // Price is computed live (metal rate etc.), so a price range can't be paged in the database.
        return (hasPriceRange ? q : q.skip(skip).limit(limit)).lean();
      })(),
      this.productModel.countDocuments(filter as any),
    ]);

    // Load settings once for all pricing calculations
    const settings = await this.settingsService.get();
    const metalRates: Record<string, number> = (settings as any).metal_rates ?? {};
    const purityRates = this.normalizePurityRates((settings as any).purity_rates);
    const stoneRates: Record<string, number> = (settings as any).stone_rates ?? {};

    const inStockIds = await this.inStockProductIds(rawItems.map((p: any) => p._id));
    let data = rawItems.map((p: any) => {
      const metalRate = this.resolveMetalRate({
        metalType: p.metal_type,
        purity: p.purity,
        sessionOverride: query.current_gold_rate,
        metalRates,
        purityRates,
      });
      const stoneRateMap = stoneRates;
      return {
        ...p,
        in_stock: inStockIds.has(String(p._id)),
        // Out of stock => not shown online. The stored admin choice is untouched, so it comes back when stock returns.
        show_online: p.show_online !== false && inStockIds.has(String(p._id)),
        pricing_breakdown: this.pricingService.calculate(
          this.buildPricingInput(p, metalRate, stoneRateMap),
        ),
      };
    });

    let total = matched;
    if (hasPriceRange) {
      const lo = query.min_price ?? 0;
      const hi = query.max_price ?? Number.POSITIVE_INFINITY;
      data = data.filter((p: any) => {
        const price = p.pricing_breakdown?.final_price ?? 0;
        return price >= lo && price <= hi;
      });
      total = data.length;
      if (cacheKey) {
        const cache = ProductsService.priceRangeCache;
        if (cache.size >= 40) cache.delete(cache.keys().next().value as string);
        cache.set(cacheKey, { expires: Date.now() + 60_000, data });
      }
      data = data.slice(skip, skip + limit);
    }

    return {
      data,
      meta: {
        total,
        page,
        limit,
        total_pages: Math.ceil(total / limit),
      },
    };
  }

  async findIdsByFilters(filters: { search?: string, category_id?: string, metal_type?: string, purity?: string }): Promise<Types.ObjectId[]> {
    const query: Record<string, unknown> = { deleted_at: null };
    const terms = (filters.search ?? '').trim().split(/\s+/).filter(Boolean);
    if (terms.length) {
      query.$and = terms.map(term => ({ $or: ProductsService.termMatchers(term) }));
    }
    if (filters.category_id) query.category_id = new Types.ObjectId(filters.category_id);
    if (filters.metal_type) query.metal_type = filters.metal_type;
    if (filters.purity) query.purity = filters.purity;

    const products = await this.productModel.find(query).select('_id').lean();
    return products.map(p => p._id as Types.ObjectId);
  }

  async findOne(id: string, currentMetalRate?: number): Promise<any> {
    this.validateObjectId(id);

    const product = await this.productModel
      .findOne({ _id: id, deleted_at: null })
      .populate('category_id', 'name slug image_url')
      .lean() as any;

    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    const settings = await this.settingsService.get();
    const metalRates: Record<string, number> = (settings as any).metal_rates ?? {};
    const purityRates = this.normalizePurityRates((settings as any).purity_rates);
    const stoneRates: Record<string, number> = (settings as any).stone_rates ?? {};
    const metalRate = this.resolveMetalRate({
      metalType: product.metal_type,
      purity: product.purity,
      sessionOverride: currentMetalRate,
      metalRates,
      purityRates,
    });

    const inStockIds = await this.inStockProductIds([product._id]);
    return {
      ...product,
      in_stock: inStockIds.has(String(product._id)),
      show_online: product.show_online !== false && inStockIds.has(String(product._id)),
      pricing_breakdown: this.pricingService.calculate(
        this.buildPricingInput(product, metalRate, stoneRates),
      ),
    };
  }

  /**
   * Returns the raw lean product document WITHOUT computing pricing_breakdown.
   * Used by InventoryService to get product fields for independent price computation,
   * avoiding double work and circular dependency issues.
   */
  async findOneRaw(id: string): Promise<any | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.productModel
      .findOne({ _id: id, deleted_at: null })
      .lean() as any;
  }

  async update(id: string, dto: UpdateProductDto, userId: string): Promise<ProductDocument> {
    this.validateObjectId(id);

    const existing = await this.productModel.findOne({ _id: id, deleted_at: null });
    if (!existing) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    if (dto.sku && dto.sku !== existing.sku) {
      await this.ensureUniqueConstraints(dto.sku, undefined, id);
    }

    if (dto.barcode && dto.barcode !== existing.barcode) {
      await this.ensureUniqueConstraints(undefined, dto.barcode, id);
    }

    Object.assign(existing, dto, { updated_by: new Types.ObjectId(userId) });
    const productId = existing._id.toString();
    const baseBarcode = this.ensureBarcodeHasProductId(existing.barcode, productId);
    await this.ensureUniqueConstraints(undefined, baseBarcode, productId);

    const barcodePayload = this.buildBarcodePayload(existing, baseBarcode);
    const barcodeUrl = await this.barcodeService.generateAndSave(
      barcodePayload,
      `${baseBarcode}-${productId}`,
    );

    existing.barcode = baseBarcode;
    existing.barcode_url = barcodeUrl;

    return existing.save();
  }

  async softDelete(id: string, userId: string): Promise<{ message: string }> {
    this.validateObjectId(id);

    const product = await this.productModel.findOne({ _id: id, deleted_at: null });
    if (!product) {
      throw new NotFoundException(`Product with id ${id} not found`);
    }

    product.deleted_at = new Date();
    product.updated_by = new Types.ObjectId(userId);
    await product.save();

    return { message: `Product ${id} soft-deleted successfully` };
  }

  /** Read-only preview of the SKU that `create()` would auto-assign right now — used by the admin UI as the admin picks category/metal. */
  async previewSku(categoryId?: string, metalType?: string): Promise<string> {
    return this.generateUniqueSku(categoryId, metalType);
  }

  private async generateUniqueSku(categoryId?: string, metalType?: string): Promise<string> {
    let categoryName: string | undefined;
    if (categoryId && Types.ObjectId.isValid(categoryId)) {
      const category = await this.categoryModel.findById(categoryId).select('name').lean();
      categoryName = category?.name;
    }

    const prefix = `${this.metalSkuAbbr(metalType)}-${this.categorySkuAbbr(categoryName)}`;
    let seq = await this.nextSkuSequence(prefix);

    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = `${prefix}-${String(seq).padStart(3, '0')}`;
      const exists = await this.productModel.exists({ sku: candidate });
      if (!exists) return candidate;
      seq += 1;
    }
    // Astronomically unlikely fallback — guarantees uniqueness without blocking creation.
    return `${prefix}-${Date.now()}`;
  }

  /** Looks at every SKU already using this prefix and returns the next free running number. */
  private async nextSkuSequence(prefix: string): Promise<number> {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`^${escaped}-(\\d+)$`);
    const docs = await this.productModel.find({ sku: regex }).select('sku').lean();

    let max = 0;
    for (const doc of docs) {
      const match = regex.exec((doc as any).sku);
      const n = match ? parseInt(match[1], 10) : 0;
      if (n > max) max = n;
    }
    return max + 1;
  }

  private metalSkuAbbr(metalType?: string): string {
    if (!metalType) return 'GEN';
    const key = metalType.trim().toLowerCase();
    if (METAL_SKU_ABBREVIATIONS[key]) return METAL_SKU_ABBREVIATIONS[key];
    const letters = metalType.toUpperCase().replace(/[^A-Z]/g, '');
    return (letters.slice(0, 3) || 'GEN').padEnd(3, 'X');
  }

  /** Derives a 3-letter code from a category name, e.g. "Ring" → RNG, "Necklace" → NCK. */
  private categorySkuAbbr(categoryName?: string): string {
    const clean = (categoryName || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (!clean) return 'GEN';
    const consonantsAfterFirst = clean.slice(1).replace(/[AEIOU]/g, '');
    const combined = (clean[0] + consonantsAfterFirst).slice(0, 3) || clean.slice(0, 3);
    return combined.padEnd(3, 'X');
  }

  private async ensureUniqueConstraints(
    sku?: string,
    barcode?: string,
    excludeId?: string,
  ): Promise<void> {
    if (sku) {
      const skuFilter: Record<string, unknown> = { sku: sku.toUpperCase(), deleted_at: null };
      if (excludeId) skuFilter._id = { $ne: new Types.ObjectId(excludeId) };
      const exists = await this.productModel.exists(skuFilter as any);
      if (exists) throw new ConflictException(`SKU '${sku}' already exists`);
    }

    if (barcode) {
      const bcFilter: Record<string, unknown> = { barcode, deleted_at: null };
      if (excludeId) bcFilter._id = { $ne: new Types.ObjectId(excludeId) };
      const exists = await this.productModel.exists(bcFilter as any);
      if (exists) throw new ConflictException(`Barcode '${barcode}' already exists`);
    }
  }

  private validateObjectId(id: string): void {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`'${id}' is not a valid id`);
    }
  }

  private buildBarcodePayload(product: Pick<Product, 'name' | 'sku' | 'metal_type' | 'purity'> & { _id: any }, barcode: string): string {
    return [
      `ID:${product._id.toString()}`,
      `SKU:${product.sku}`,
      `NAME:${product.name}`,
      `METAL:${product.metal_type}`,
      `PURITY:${product.purity}`,
      `CODE:${barcode}`,
    ].join('|');
  }

  private ensureBarcodeHasProductId(barcode: string | undefined, productId: string): string {
    const normalizedId = productId.toUpperCase();
    const seed = (barcode?.trim() || 'PRD').toUpperCase();
    if (seed.includes(normalizedId)) return seed;
    return `${seed}-${normalizedId}`;
  }

  private resolveMetalRate(params: {
    metalType: string;
    purity?: string;
    sessionOverride?: number;
    metalRates: Record<string, number>;
    purityRates: Record<string, Record<string, number>>;
  }): number {
    const { metalType, purity, sessionOverride, metalRates, purityRates } = params;
    
    // Priority 1: Session override (passed by caller, e.g. from live gold-rate widget)
    if (sessionOverride != null) return sessionOverride;
    
    // Priority 2: Metal-specific purity rate
    if (purity && purityRates[metalType] && Object.prototype.hasOwnProperty.call(purityRates[metalType], purity)) {
      const rate = Number(purityRates[metalType][purity]);
      if (rate > 0) return rate;
    }
    
    // Priority 3: Flat metal rate (fallback)
    return Number(metalRates[metalType]) || 0;
  }

  /**
   * Builds a PricingInput object from a product document and resolved settings.
   */
  private buildPricingInput(
    p: any,
    metalRate: number,
    stoneRates: Record<string, number>,
  ): PricingInput {
    // Multi-stone array takes priority over the legacy single stone_weight field
    const stonesArray: StoneInput[] = (p.stones ?? []).map((s: any) => ({
      stone_type: s.stone_type,
      weight: s.weight ?? 0,
      rate: stoneRates[s.stone_type] ?? 0,
      price_override: s.price_override ?? null,
    }));

    return {
      net_weight: p.net_weight ?? 0,
      wastage_percentage: p.wastage_percentage ?? 0,
      stones: stonesArray.length > 0 ? stonesArray : undefined,
      // Legacy fallback when no stones array
      stone_weight: stonesArray.length === 0 ? (p.stone_weight ?? 0) : undefined,
      stone_rate: stonesArray.length === 0 ? (stoneRates[p.stone_type] ?? 0) : undefined,
      metal_rate: metalRate,
      making_charge_type: p.making_charge_type ?? 'fixed',
      making_charge_rate: p.making_charge_rate ?? 0,
      making_charge_percentage: p.making_charge_percentage ?? 0,
      fixed_making_charge: p.fixed_making_charge ?? 0,
      tax_percentage: p.tax_percentage ?? 0,
      discount_percentage: p.discount_percentage ?? 0,
      price_override: p.price_override ?? null,
      extra_charges: Array.isArray(p.extra_charges)
        ? p.extra_charges.filter((e: any) => e?.reason && e?.charge > 0)
        : [],
    };
  }

  /**
   * Accepts both old flat purity rates ({ '22K': 6000 }) and
   * new nested purity rates ({ gold: { '22K': 6000 } }).
   */
  private normalizePurityRates(raw: unknown): Record<string, Record<string, number>> {
    if (!raw || typeof raw !== 'object') return {};

    const obj = raw as Record<string, unknown>;
    const nested: Record<string, Record<string, number>> = {};

    // New shape: { metal: { purity: rate } }
    for (const [key, value] of Object.entries(obj)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        nested[key] = {};
        for (const [purity, rate] of Object.entries(value as Record<string, unknown>)) {
          nested[key][purity] = Number(rate) || 0;
        }
      }
    }

    // Backward compatibility for old flat shape: { '18K': 5000, '22K': 6000 }
    const hasNested = Object.keys(nested).length > 0;
    if (!hasNested) {
      nested.gold = {};
      for (const [purity, rate] of Object.entries(obj)) {
        nested.gold[purity] = Number(rate) || 0;
      }
    }

    return nested;
  }
}

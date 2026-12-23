import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ModuleRef } from '@nestjs/core';
import { Model } from 'mongoose';
import { Settings, SettingsDocument } from './schemas/settings.schema';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { SettingsAudit, SettingsAuditDocument } from './schemas/settings-audit.schema';

export interface SettingsActor {
  userId?: string;
  name?: string;
  email?: string;
  role?: string;
  ip?: string;
  user_agent?: string;
}

const SINGLETON_KEY = 'global';

@Injectable()
export class SettingsService {
  constructor(
    @InjectModel(Settings.name) private readonly model: Model<SettingsDocument>,
    @InjectModel(SettingsAudit.name) private readonly auditModel: Model<SettingsAuditDocument>,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** Always returns the one-and-only settings document, creating it if absent. */
  async get(): Promise<SettingsDocument> {
    let doc = await this.model.findOne({ singleton_key: SINGLETON_KEY });
    if (!doc) {
      doc = await this.model.create({ singleton_key: SINGLETON_KEY });
    }
    return doc;
  }

  /**
   * Merges partial updates into the singleton and returns the updated doc.
   * After saving, triggers an async inventory price resync so all available
   * inventory items reflect the new rates immediately.
   */
  async update(dto: UpdateSettingsDto, actor?: SettingsActor): Promise<SettingsDocument> {
    const before: any = (await this.model.findOne({ singleton_key: SINGLETON_KEY }).lean()) ?? {};
    if (dto.location_enforcement_roles) {
      const clean: Record<string, boolean> = {};
      for (const r of ['manager', 'cashier', 'sales', 'custom']) {
        if (typeof dto.location_enforcement_roles[r] === 'boolean') clean[r] = dto.location_enforcement_roles[r];
      }
      dto.location_enforcement_roles = clean;
    }
    if (dto.social_links) {
      const clean: Record<string, string> = {};
      for (const k of ['instagram', 'facebook', 'linkedin', 'youtube']) {
        const v = String(dto.social_links[k] ?? '').trim();
        clean[k] = /^https?:\/\//i.test(v) ? v : '';
      }
      dto.social_links = clean;
    }
    if (dto.homepage_banners) {
      dto.homepage_banners = dto.homepage_banners
        .filter((b) => b && typeof b.url === 'string' && b.url.trim())
        .slice(0, 10)
        .map((b) => ({
          type: b.type === 'video' ? 'video' : 'image',
          url: b.url.trim(),
          link: typeof b.link === 'string' ? b.link.trim() : '',
          alt: typeof b.alt === 'string' ? b.alt.trim().slice(0, 150) : '',
          active: b.active !== false,
        }));
    }
    const doc = await this.model.findOneAndUpdate(
      { singleton_key: SINGLETON_KEY },
      { $set: dto },
      { new: true, upsert: true },
    );

    await this.recordAudit(before, doc, dto, actor);

    // The GSTIN is one number for every location — push it to all branches so tax invoices always agree.
    const gstin = typeof dto.company_gstin === 'string' ? dto.company_gstin.trim().toUpperCase() : '';
    if (gstin) {
      await this.model.db.collection('branches').updateMany({}, { $set: { gstin } });
    }

    // Fire-and-forget: sync inventory prices in the background.
    // We use ModuleRef to lazily resolve InventoryService, avoiding circular dependency.
    this.triggerInventorySync().catch((err) =>
      console.error('[SettingsService] Background inventory sync failed:', err?.message),
    );

    return doc!;
  }

  /** Saves who changed which setting (old → new). Never blocks or fails the save. */
  private async recordAudit(before: any, after: any, dto: UpdateSettingsDto, actor?: SettingsActor) {
    try {
      const afterObj = after?.toObject ? after.toObject() : after ?? {};
      const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
      const clip = (v: unknown) => {
        const j = JSON.stringify(v ?? null);
        return j.length > 4000 ? `[too large: ${j.length} chars]` : v ?? null;
      };
      const fields = Object.keys(dto as object);
      const changes = fields
        .filter((f) => !same(before[f], afterObj[f]))
        .map((f) => ({ field: f, old: clip(before[f]), new: clip(afterObj[f]) }));
      const rate_changes = this.diffRates(before, afterObj);
      await this.auditModel.create({
        at: new Date(),
        user: {
          id: actor?.userId ?? '',
          name: actor?.name ?? '',
          email: actor?.email ?? '',
          role: actor?.role ?? '',
        },
        ip: actor?.ip ?? '',
        user_agent: (actor?.user_agent ?? '').slice(0, 200),
        fields,
        rate_changes,
        changes,
      });
    } catch (err: any) {
      console.error('[SettingsService] audit write failed:', err?.message);
    }
  }

  /** Flattens metal_rates + purity_rates into one list of what actually moved (old → new, ₹ and %). */
  private diffRates(before: any, after: any) {
    const flat = (src: any) => {
      const out: Record<string, number> = {};
      const metal = src?.metal_rates && typeof src.metal_rates === 'object' ? src.metal_rates : {};
      for (const [m, v] of Object.entries(metal)) out[`${m}|base`] = Number(v) || 0;
      const pr = src?.purity_rates && typeof src.purity_rates === 'object' ? src.purity_rates : {};
      for (const [k, v] of Object.entries(pr)) {
        if (v && typeof v === 'object') {
          for (const [pur, r] of Object.entries(v as object)) out[`${k}|${pur}`] = Number(r) || 0;
        } else {
          out[`gold|${k}`] = Number(v) || 0; // legacy flat shape = gold
        }
      }
      return out;
    };
    const a = flat(before);
    const b = flat(after);
    const rows: Array<{ metal: string; purity: string; old: number | null; new: number | null; diff: number; pct: number | null }> = [];
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const o = a[key] ?? null;
      const n = b[key] ?? null;
      if (o === n) continue;
      const [metal, purity] = key.split('|');
      const diff = (n ?? 0) - (o ?? 0);
      rows.push({ metal, purity, old: o, new: n, diff, pct: o ? Math.round((diff / o) * 10000) / 100 : null });
    }
    return rows;
  }

  /** Who moved which gold/silver rate, by how much — newest first. */
  async listRateHistory(days = 30, limit = 200) {
    const since = new Date(Date.now() - Math.min(Math.max(days, 1), 365) * 86400000);
    return this.auditModel
      .find({ at: { $gte: since }, 'rate_changes.0': { $exists: true } })
      .sort({ at: -1 })
      .limit(Math.min(Math.max(limit, 1), 500))
      .select({ at: 1, user: 1, ip: 1, rate_changes: 1 })
      .lean();
  }

  /** Newest first. Admin screen / support use. */
  async listAudit(limit = 100, onlyChanged = true) {
    const q: any = onlyChanged ? { 'changes.0': { $exists: true } } : {};
    return this.auditModel.find(q).sort({ at: -1 }).limit(Math.min(Math.max(limit, 1), 500)).lean();
  }

  /** Resolves InventoryService lazily to avoid circular dependency at module load time. */
  private async triggerInventorySync(): Promise<void> {
    try {
      // Dynamic import to avoid circular dependency at compile time
      const { InventoryService } = await import('../inventory/inventory.service.js');
      const inventoryService = this.moduleRef.get(InventoryService, { strict: false });
      if (inventoryService) {
        const result = await inventoryService.syncAllAvailablePrices();
        console.log(
          `[SettingsService] Rate change → inventory sync complete. Updated: ${result.updated}, Skipped: ${result.skipped}`,
        );
      }
    } catch (err: any) {
      console.error('[SettingsService] Could not resolve InventoryService for sync:', err?.message);
    }
  }
}

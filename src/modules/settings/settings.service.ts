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
        changes,
      });
    } catch (err: any) {
      console.error('[SettingsService] audit write failed:', err?.message);
    }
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

import { Body, Controller, Get, Put, HttpCode, HttpStatus, Query, Req, UseGuards } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/schemas/user.schema';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  /**
   * GET /settings/public — no auth. A safe, minimal subset of settings for the
   * public storefront (frontend). Never add pricing/HR/security fields here —
   * only flags that are fine for anyone to read.
   */
  @Get('public')
  async getPublic() {
    const settings = await this.settingsService.get();
    return {
      dev_banner_enabled: settings.dev_banner_enabled,
      social_links: {
        instagram: settings.social_links?.instagram ?? '',
        facebook: settings.social_links?.facebook ?? '',
        linkedin: settings.social_links?.linkedin ?? '',
        youtube: settings.social_links?.youtube ?? '',
      },
      homepage_banners: (settings.homepage_banners ?? []).filter((b) => b?.url && b.active !== false),
      location_enforcement_enabled: settings.location_enforcement_enabled !== false,
      // effective on/off per login role (a role not set individually follows the master value)
      location_enforcement_roles: Object.fromEntries(
        ['manager', 'cashier', 'sales', 'custom'].map((r) => [
          r,
          typeof settings.location_enforcement_roles?.[r] === 'boolean'
            ? settings.location_enforcement_roles[r]
            : settings.location_enforcement_enabled !== false,
        ]),
      ),
    };
  }

  /**
   * GET /settings/rates — no auth. Today's gold and silver rate per gram for the website and apps ("daily price rate").
   * Deliberately limited to the published rates: no making charges, stone rates or other pricing settings.
   */
  @Get('rates')
  async getPublicRates() {
    const settings: any = await this.settingsService.get();
    const metal = settings.metal_rates ?? {};
    const gold = settings.purity_rates?.gold ?? {};
    const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    return {
      currency: 'INR',
      unit: 'gram',
      gold: {
        '24K': num(gold['24K']) ?? num(metal.gold),
        '22K': num(gold['22K']),
        '18K': num(gold['18K']),
      },
      silver: { per_gram: num(metal.silver) },
      updated_at: settings.updatedAt ?? null,
    };
  }

  /** Any authenticated role can read settings (cashier needs gold rate too) */
  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER)
  get() {
    return this.settingsService.get();
  }

  /** Only admin and manager can update settings */
  @Put()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @HttpCode(HttpStatus.OK)
  update(@Body() dto: UpdateSettingsDto, @Req() req: any) {
    const fwd = String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim();
    return this.settingsService.update(dto, {
      userId: req.user?.userId,
      name: req.user?.name,
      email: req.user?.email,
      role: req.user?.role,
      ip: fwd || req.ip,
      user_agent: String(req.headers?.['user-agent'] ?? ''),
    });
  }

  /** Gold/silver rate changes only: who, when, old → new, ₹ and % (admin only). */
  @Get('rate-history')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  rateHistory(@Query('days') days?: string, @Query('limit') limit?: string) {
    return this.settingsService.listRateHistory(Number(days) || 30, Number(limit) || 200);
  }

  /** Who changed which setting / rate, when, from which IP (admin only). */
  @Get('audit')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  audit(@Query('limit') limit?: string, @Query('all') all?: string) {
    return this.settingsService.listAudit(Number(limit) || 100, all !== 'true');
  }
}

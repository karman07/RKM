import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type SettingsDocument = Settings & Document;

/**
 * Singleton document — there is always exactly one Settings record.
 * We upsert it using a fixed singleton key.
 */
@Schema({ timestamps: true, collection: 'settings' })
export class Settings {
  /** Fixed identifier so we always read/write the same document */
  @Prop({ default: 'global', unique: true })
  singleton_key: string;

  /**
   * Metal rates — rate per gram in ₹ for each metal type.
   * Keys must match the lookup values for metal_type (e.g. 'gold', 'silver', 'platinum').
   */
  @Prop({
    type: Object,
    default: { gold: 0, silver: 0, platinum: 0 },
  })
  metal_rates: Record<string, number>;

  /**
   * Per-metal + per-purity rates in ₹/g.
   * Structure: { metal_type: { purity: rate } }
   * Example: { gold: { '18K': 5000, '22K': 6000, '24K': 7000 }, silver: { '925': 80, '950': 85, '999': 95 } }
   * Priority in pricing: metal-specific purity > universal purity (fallback) > metal rate
   */
  @Prop({
    type: Object,
    default: {
      gold: { '18K': 0, '22K': 0, '24K': 0 },
      silver: { '925': 0, '950': 0, '999': 0 },
      platinum: { '850': 0, '900': 0, '950': 0 },
    },
  })
  purity_rates: Record<string, Record<string, number>>;

  /**
   * Stone rates — price per gram/carat in ₹ for each stone type.
   * Keys must match the lookup values for stone_type.
   */
  @Prop({
    type: Object,
    default: { diamond: 0, ruby: 0, emerald: 0, sapphire: 0, pearl: 0, coral: 0 },
  })
  stone_rates: Record<string, number>;

  /** Default making charge type: 'per_gram' | 'fixed' | 'percentage' */
  @Prop({ type: String, default: 'per_gram' })
  making_charge_type: string;

  /** Rate per gram when making_charge_type = 'per_gram' */
  @Prop({ type: Number, min: 0, default: 0 })
  making_charge_rate: number;

  /** Rate (%) of metal value when making_charge_type = 'percentage' */
  @Prop({ type: Number, min: 0, default: 0 })
  making_charge_percentage: number;

  /** Fixed amount when making_charge_type = 'fixed' */
  @Prop({ type: Number, min: 0, default: 0 })
  fixed_making_charge: number;

  /** Optional human-readable note (e.g. "Updated 12 Apr 2026") */
  @Prop({ type: String, default: '' })
  note: string;

  /**
   * Percentage of stone value to refund when a customer returns an item.
   * Gold (metal) value is always refunded at 100%.
   * Admin can adjust this from Settings panel.
   * Default: 50 (50% of stone value is refunded)
   */
  @Prop({ type: Number, min: 0, max: 100, default: 50 })
  stone_refund_percentage: number;

  // ─── Work Schedule ──────────────────────────────────────────────────────────

  /** Shift start time in "HH:MM" 24-hr format (IST). E.g. "09:00" */
  @Prop({ type: String, default: '09:00' })
  shift_start_time: string;

  /** Shift end time in "HH:MM" 24-hr format (IST). E.g. "18:00" */
  @Prop({ type: String, default: '18:00' })
  shift_end_time: string;

  /** Minutes of grace after shift start before marking late. Default: 5 */
  @Prop({ type: Number, min: 0, max: 60, default: 5 })
  late_grace_minutes: number;

  /**
   * If a staff member signs in at or after this time (HH:MM IST), the day
   * is automatically marked as half-day instead of present.
   * E.g. "12:00" means signing in at noon or later → half-day.
   */
  @Prop({ type: String, default: '12:00' })
  half_day_threshold_time: string;

  // ─── Notifications ───────────────────────────────────────────────────────────

  /** Whether WhatsApp notifications are enabled for automated sale events */
  @Prop({ type: Boolean, default: true })
  whatsapp_notifications_enabled: boolean;

  /** When false, nobody has to be at their branch to sign in — the GPS/geofence check is skipped on every portal */
  @Prop({ type: Boolean, default: true })
  location_enforcement_enabled: boolean;

  /** Per-role override of the location check: { manager, cashier, sales, custom } → true/false. A role missing here follows location_enforcement_enabled. */
  @Prop({ type: Object, default: {} })
  location_enforcement_roles: Record<string, boolean>;

  /** Whether email notifications are enabled for automated sale events */
  @Prop({ type: Boolean, default: true })
  email_notifications_enabled: boolean;

  /** Whether SMS notifications (MSG91) are enabled for automated sale events */
  @Prop({ type: Boolean, default: true })
  sms_notifications_enabled: boolean;

  /** Toggle individual email triggers */
  @Prop({
    type: Object,
    default: { sale_completed: true, sale_returned: true, sale_reserved: false },
  })
  email_triggers: Record<string, boolean>;

  // ─── Company / HR Settings ───────────────────────────────────────────────────

  @Prop({ type: String, default: 'RKM Jewellers' })
  company_name: string;

  @Prop({ type: String, default: 'Excellence in Gold & Jewellery' })
  company_tagline: string;

  @Prop({ type: String, default: '' })
  company_address: string;

  @Prop({ type: String, default: '' })
  company_phone: string;

  @Prop({ type: String, default: '' })
  company_email: string;

  @Prop({ type: String, default: '' })
  company_gstin: string;

  // ── Public website content (managed from the admin panel) ─────────────────

  /** Social page links shown on the website footer and Contact Us page. Empty value = hidden. */
  @Prop({
    type: Object,
    default: {
      instagram: 'https://www.instagram.com/rkm_royal_jewels',
      facebook: '',
      linkedin: '',
      youtube: '',
    },
  })
  social_links: Record<string, string>;

  /** Homepage banner slides: [{ type: 'image' | 'video', url, link, alt, active }] */
  @Prop({ type: Array, default: [] })
  homepage_banners: Array<{ type: string; url: string; link?: string; alt?: string; active?: boolean }>;

  /** URL of the company logo stored in uploads */
  @Prop({ type: String, default: '' })
  company_logo_url: string;

  // ── Probation ────────────────────────────────────────────────────────────────

  /** Probation period in months */
  @Prop({ type: Number, default: 6 })
  hr_probation_months: number;

  /** Notice period during probation in days */
  @Prop({ type: Number, default: 7 })
  hr_probation_notice_days: number;

  /** Post-confirmation notice period in days */
  @Prop({ type: Number, default: 30 })
  hr_notice_period_days: number;

  // ── Salary structure percentages (must total 100) ─────────────────────────

  /** Basic salary as % of gross (default 50) */
  @Prop({ type: Number, default: 50 })
  hr_salary_basic_pct: number;

  /** HRA as % of gross (default 20) */
  @Prop({ type: Number, default: 20 })
  hr_salary_hra_pct: number;

  /** Transport / conveyance allowance as % of gross (default 10) */
  @Prop({ type: Number, default: 10 })
  hr_salary_transport_pct: number;

  /** Special / other allowance as % of gross — auto-computed remainder shown in PDF */
  @Prop({ type: Number, default: 20 })
  hr_salary_special_pct: number;

  // ── Other HR policy variables ─────────────────────────────────────────────

  /** Fine amount in INR for misconduct/damage */
  @Prop({ type: Number, default: 200000 })
  hr_fine_amount: number;

  /** Casual leave entitlement per calendar year */
  @Prop({ type: Number, default: 3 })
  hr_casual_leaves: number;

  /** Consecutive absent days before treated as abandonment */
  @Prop({ type: Number, default: 3 })
  hr_absent_days_abandonment: number;

  // ── Security ─────────────────────────────────────────────────────────────────

  /**
   * Session expiry in hours — applies to every portal role (admin, manager,
   * cashier, sales, custom). Controls both the actual JWT expiry issued at
   * login and the client-side session countdown shown in each app.
   * Default: 24 hours (1 day). Admin can change this from the Settings panel.
   */
  @Prop({ type: Number, min: 1, max: 168, default: 24 })
  staff_session_expiry_hours: number;

  /**
   * Idle timeout in minutes — a signed-in user with no activity for this long is
   * logged out on their next request. Applies to every portal role. 0 = disabled.
   * Default: 60 minutes.
   */
  @Prop({ type: Number, min: 0, max: 10080, default: 60 })
  staff_idle_timeout_minutes: number;

  /**
   * Sign-in window in hours after shift_start_time.
   * If a manager or cashier has not logged in within this window, admin
   * receives a push notification flagging the breach with branch location.
   * Default: 2 hours.
   */
  @Prop({ type: Number, min: 1, max: 12, default: 2 })
  sign_in_window_hours: number;

  // ── Sales Team Commission ──────────────────────────────────────────────────

  /**
   * Number of months after a customer is onboarded by a sales agent during
   * which purchases/investments from that customer earn the agent commission.
   * Default: 6 months. Admin can change this from the Settings panel.
   */
  @Prop({ type: Number, min: 0, max: 120, default: 6 })
  sales_commission_window_months: number;

  /** Commission rate (%) applied to approved sale/investment enquiries. */
  @Prop({ type: Number, min: 0, max: 100, default: 2 })
  sales_commission_rate_percentage: number;

  // ── Pre-Booking Cancellation Policy ──────────────────────────────────────────

  /**
   * Default deduction (% of the advance paid) suggested when admin/manager cancels a
   * pre-booking — i.e. the customer redeems their advance without buying an item.
   * Store policy is 5% by default; staff can still override this or waive it entirely
   * per cancellation, and admin can change the rate here at any time.
   */
  @Prop({ type: Number, min: 0, max: 100, default: 5 })
  prebooking_cancellation_deduction_pct: number;

  // ── Hold My Gold (investment plans) ───────────────────────────────────────────

  /** A gold-investment subscription whose effective monthly amount is at/above this becomes a
   * "Hold My Gold" plan — a tiered cash-style benefit applies at redemption instead of the
   * plan's flat cashBenefitPercent, and the making-charge-waiver option is unavailable.
   */
  @Prop({ type: Number, min: 0, default: 25000 })
  hold_my_gold_threshold: number;

  /**
   * Discount tiers by monthly-amount range, e.g. [{minAmount:25000,maxAmount:30000,discountPercent:2}, ...].
   * maxAmount: null means "and above". Ranges should not overlap.
   */
  @Prop({
    type: [{ minAmount: Number, maxAmount: Number, discountPercent: Number }],
    default: [],
  })
  hold_my_gold_tiers: { minAmount: number; maxAmount: number | null; discountPercent: number }[];

  // ── Storefront ────────────────────────────────────────────────────────────────

  /**
   * Shows the "development build" banner on the public storefront when true.
   * Admin-controlled from the Settings panel — independent of how/where the
   * frontend is actually deployed, so staging/dev deploys can be labeled
   * without relying on NODE_ENV alone.
   */
  @Prop({ type: Boolean, default: false })
  dev_banner_enabled: boolean;

  // ── Asset Label Designer ──────────────────────────────────────────────────────

  /**
   * The admin's saved barcode/asset label layout — stock size + every element's
   * position, size, visibility and style. Opaque to the backend (owned entirely by
   * the label designer UI); shared across every device/browser on this account so
   * a layout dialed in once is there for both single-piece and bulk printing from
   * then on, wherever the admin signs in.
   */
  @Prop({ type: Object, default: null })
  label_template: Record<string, any> | null;
}

export const SettingsSchema = SchemaFactory.createForClass(Settings);

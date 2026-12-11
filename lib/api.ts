export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';
const STATIC_URL = process.env.NEXT_PUBLIC_STATIC_URL ?? 'http://localhost:3000';

/** Resolve a static asset path (e.g. /static/barcodes/foo.png) to a full URL */
export function staticUrl(path: string): string {
  if (!path) return '';
  if (path.startsWith('http')) return path;
  return `${STATIC_URL}${path}`;
}

function getToken(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('admin_token') || '';
}

function authHeaders(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken()}`,
  };
}

function authHeadersMultipart(): HeadersInit {
  return { Authorization: `Bearer ${getToken()}` };
}

/** Pulls the real reason (e.g. "File too large", "File type '.heic' not allowed") out of a
 *  failed upload response instead of hiding it behind a generic message. */
async function extractUploadError(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    return body?.message || fallback;
  } catch {
    return fallback;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: authHeaders(),
    ...options,
  });
  if (res.status === 401) {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('admin_token');
      window.location.href = '/login';
    }
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error((err as { message?: string }).message || res.statusText);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface Branch {
  _id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  email?: string;
  manager?: User | string;
  is_active: boolean;
  city?: string;
  state?: string;
  pincode?: string;
  /** GSTIN for invoicing — shown on tax invoice header */
  gstin?: string;
  latitude?: number;
  longitude?: number;
  /** Allowed login radius from branch coordinates, in metres */
  geofence_radius?: number;
  createdAt: string;
  updatedAt: string;
}

// ─── Custom Roles ─────────────────────────────────────────────────────────────

export interface CustomRole {
  _id: string;
  name: string;
  slug: string;
  description?: string;
  sidebar_permissions: string[];
  is_active: boolean;
  createdAt: string;
}

export const getCustomRoles = () => request<CustomRole[]>('/custom-roles');
export const createCustomRole = (data: Partial<CustomRole>) =>
  request<CustomRole>('/custom-roles', { method: 'POST', body: JSON.stringify(data) });
export const updateCustomRole = (id: string, data: Partial<CustomRole>) =>
  request<CustomRole>(`/custom-roles/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deleteCustomRole = (id: string) =>
  request<{ deleted: boolean }>(`/custom-roles/${id}`, { method: 'DELETE' });

export interface LocationViolation {
  _id: string;
  user_id: User | string;
  user_name: string;
  user_email: string;
  user_role: string;
  branch_id?: Branch | string;
  branch_name?: string;
  attempted_lat: number;
  attempted_lng: number;
  branch_lat?: number;
  branch_lng?: number;
  distance_meters?: number;
  geofence_radius?: number;
  createdAt: string;
}

export const getLocationViolations = (limit = 100) =>
  request<LocationViolation[]>(`/location-violations?limit=${limit}`);

export interface User {
  _id: string;
  name: string;
  email: string;
  personal_email?: string;
  professional_email?: string;
  role: 'admin' | 'manager' | 'cashier' | 'custom' | 'worker';
  branch?: Branch | string;
  custom_role?: CustomRole | string | null;
  is_active: boolean;
  created_at: string;
  employee_id?: string;
  joining_date?: string;
  custom_field_values?: Record<string, any>;
  /** Soft-deleted (removed) users are excluded from the default list — see getUsers(status) */
  is_deleted?: boolean;
  deleted_at?: string;
  /** Set when the employee has left (removed or deactivated); cleared if they rejoin */
  last_working_day?: string | null;
  exit_reason?: string;
  employment_history?: {
    action: 'removed' | 'deactivated';
    left_on: string;
    last_working_day: string;
    reason?: string;
    rejoined_on?: string;
  }[];
}

// ─── Custom Fields (admin-defined, for employee profiles & customer records) ──

export type CustomFieldEntity = 'employee' | 'customer';

export interface CustomField {
  _id: string;
  entity: CustomFieldEntity;
  label: string;
  key: string;
  type: 'text' | 'number' | 'date' | 'file' | 'url' | 'textarea';
  required: boolean;
  placeholder?: string;
  description?: string;
  order: number;
}

export const getCustomFields = (entity?: CustomFieldEntity) =>
  request<CustomField[]>(`/custom-fields${entity ? `?entity=${entity}` : ''}`);
export const createCustomField = (data: Partial<CustomField>) =>
  request<CustomField>('/custom-fields', { method: 'POST', body: JSON.stringify(data) });
export const updateCustomField = (id: string, data: Partial<CustomField>) =>
  request<CustomField>(`/custom-fields/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deleteCustomField = (id: string) =>
  request<{ deleted: boolean }>(`/custom-fields/${id}`, { method: 'DELETE' });

export interface Attendance {
  _id: string;
  user_id: string | User;
  date: string;
  status: 'present' | 'absent' | 'half-day' | 'on-leave';
  check_in?: string;
  check_out?: string;
  check_in_lat?: number;
  check_in_lng?: number;
  notes?: string;
  marked_by?: string | User;
  is_late?: boolean;
  late_by_minutes?: number;
  is_early_checkout?: boolean;
  early_by_minutes?: number;
  /** System automatically checked out this user at shift end because they never signed out */
  auto_checked_out?: boolean;
}

export interface AttendanceStats {
  present: number;
  absent: number;
  halfDay: number;
  onLeave: number;
  totalWorkingDays: number;
  lateCount?: number;
  earlyCheckouts?: number;
}

export interface ShiftReport {
  shift_start_time: string;
  shift_end_time: string;
  late_grace_minutes: number;
  summary: { total: number; on_time: number; late: number; early_checkout: number };
  late_arrivals: Attendance[];
  early_departures: Attendance[];
  all_records: Attendance[];
}

export const getShiftReport = (date?: string) =>
  request<ShiftReport>(`/attendance/shift-report${date ? `?date=${date}` : ''}`);

type UserApiResponse = Omit<User, 'is_active' | 'created_at'> & {
  is_active?: boolean;
  isActive?: boolean;
  created_at?: string;
  createdAt?: string;
};

function normalizeUser(user: UserApiResponse): User {
  const { isActive, is_active, createdAt, created_at, ...rest } = user;
  return {
    ...rest,
    is_active: typeof is_active === 'boolean' ? is_active : Boolean(isActive),
    created_at: created_at || createdAt || '',
  };
}

export interface Category {
  _id: string;
  name: string;
  slug: string;
  description?: string;
  image_url?: string;
  is_active: boolean;
  created_at: string;
}

export interface Lookup {
  _id: string;
  lookup_type: string;
  label: string;
  value: string;
  description?: string;
  /** For purity lookups only: which metal (gold, silver, platinum) this purity belongs to */
  metal_type?: string;
  is_active: boolean;
  sort_order: number;
}

export interface PricingBreakdown {
  metal_price: number;
  making_charges: number;
  stone_price: number;
  stones_breakdown?: Array<{ stone_type: string; weight: number; rate: number; price: number; is_override: boolean }>;
  billable_metal_weight?: number;
  wastage_grams?: number;
  extra_charges_total?: number;
  extra_charges_breakdown?: Array<{ reason: string; charge: number }>;
  subtotal?: number;
  discount_amount?: number;
  taxable_amount?: number;
  tax_amount: number;
  final_price: number;
  is_override: boolean;
}

export interface StoneComponent {
  stone_type: string;
  weight: number;
  price_override?: number;
}

export interface Product {
  _id: string;
  name: string;
  sku: string;
  barcode?: string;
  barcode_url?: string;
  category_id: Category | string;
  description?: string;
  gender?: string;
  occasion?: string;
  status: string;
  in_stock?: boolean;
  show_online?: boolean;
  metal_type: string;
  purity: string;
  metal_color?: string;
  gross_weight: number;
  net_weight: number;
  stone_weight?: number;
  wastage_percentage?: number;
  has_stones: boolean;
  stone_type?: string;
  stone_price?: number;
  /** Multi-stone breakdown — takes priority over single stone_type for pricing */
  stones?: StoneComponent[];
  dimensions?: string;
  making_charge_type: string;
  making_charge_rate?: number;
  making_charge_percentage?: number;
  fixed_making_charge?: number;
  tax_percentage: number;
  /**
   * Dynamic per-product tax entries (SGST, CGST, IGST, etc.).
   * Each entry has a name and percentage. Total tax = sum of all percentages.
   * When non-empty, takes precedence over tax_percentage.
   */
  taxes?: { name: string; percentage: number }[];
  extra_charges?: { reason: string; charge: number }[];
  discount_percentage?: number;
  price_override?: number;
  /** Fixed cost price set by admin — auto-locked on inventory items */
  purchase_price: number;
  /** Max % discount a Manager is allowed to apply on this product’s inventory items */
  max_manager_discount: number;
  images: string[];
  deleted_at?: string;
  pricing_breakdown?: PricingBreakdown;
}

export interface InventoryItem {
  _id: string;
  product_id: Product | string;
  unique_item_code: string;
  barcode: string;
  barcode_url?: string;
  image_url?: string;
  source?: string;
  reason?: string;
  location: string;
  status: 'available' | 'sold' | 'reserved' | 'damaged' | 'returned' | 'returned_to_vendor' | 'melted';
  /** Actual weights of this piece in grams (from the inventory record, not the product template) */
  gross_weight?: number;
  net_weight?: number;
  stone_weight?: number;
  /** Auto-locked from Product.purchase_price at ingress — cannot be changed */
  purchase_price: number;
  selling_price: number;
  /** What the customer was actually billed (set when the sale is saved); falls back to selling_price on older sales */
  final_sale_price?: number | null;
  live_selling_price?: number;
  /** Admin provisioned discount on this item (0–100 %) */
  admin_discount: number;
  /** Manager applied discount on this item (0–100 %) */
  manager_discount: number;
  /** Max discount % a Manager can apply (copied from product) */
  max_manager_discount: number;
  /** Product dimensions snapshot at time of addition */
  dimensions_snapshot?: string;
  // ─── Branch Binding ────────────────────────────────────────────
  branch_id?: Branch | string | null;
  sold_at_branch_id?: Branch | string | null;
  sold_by_user_id?: User | string | null;
  sold_by_user_ids?: Array<User | string>;
  sold_by_manager_id?: User | string | null;
  sale_reference?: string;
  // ─── Damage Tracking ───────────────────────────────────────────
  damaged_by_user_id?: User | string | null;
  damaged_at?: string;
  damage_reason?: string;
  // ─── Customer Details ──────────────────────────────────────────
  sold_customer_name?: string;
  sold_customer_phone?: string;
  sold_customer_email?: string;
  old_gold_reference?: string;
  shipping_address?: string;
  shipping_city?: string;
  shipping_state?: string;
  shipping_pincode?: string;
  shipping_country?: string;
  sale_channel?: string;
  payment_mode?: string;
  is_emi?: boolean;
  emi_tenure_months?: number;
  emi_provider?: string;
  emi_down_payment?: number;
  gold_rate_at_purchase?: number;
  supplier_id?: string;
  // ─── Vendor Return Tracking ────────────────────────────────────
  vendor_return_order_id?: string | null;
  vendor_return_reason?: string;
  returned_to_vendor_at?: string | null;
  purchase_date?: string;
  invoice_number?: string;
  sold_at?: string;
  reserved_at?: string;
  returned_at?: string;
  // ─── Return / Refund Valuation fields ───────────────────────────────────────────────
  return_proposed_value?: number | null;
  return_manager_notes?: string;
  return_admin_approved_value?: number | null;
  return_admin_notes?: string;
  return_refund_status?: 'pending' | 'proposed' | 'approved' | 'rejected';
  return_approved_at?: string | null;
  payment_splits?: Array<{ mode: string; amount: number; reference?: string }>;
  // ─── Sale Request ─────────────────────────────────────────────────────────
  sale_request_status?: 'none' | 'pending' | 'approved' | 'rejected';
  sale_request_at?: string;
  sale_request_by?: User | string | null;
  sale_request_by_name?: string;
  sale_request_notes?: string;
  sale_request_data?: Record<string, any>;
  sale_request_reviewer?: User | string | null;
  sale_request_reviewed_at?: string;
  sale_request_rejection_reason?: string;
  certificate_url?: string;
  certificate_generated_at?: string | null;
  hallmark?: string;
  // Pre-Booking
  prebooking_customer_id?: string | null;
  prebooking_customer_name?: string;
  prebooking_customer_phone?: string;
  prebooking_advance_id?: string | null;
  prebooking_advance_amount?: number;
  prebooking_expected_date?: string | null;
  prebooking_notes?: string;
  prebooked_by_name?: string;
  prebooked_at?: string | null;
  createdAt: string;
}

export interface ContactPerson {
  salutation?: string;
  first_name: string;
  last_name?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  designation?: string;
  department?: string;
  is_primary_contact?: boolean;
}

export interface ShippingAddress {
  attention?: string;
  address?: string;
  street2?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
  phone?: string;
}

export const GST_TREATMENTS = [
  { value: 'registered_business',   label: 'Registered Business' },
  { value: 'unregistered_business', label: 'Unregistered Business' },
  { value: 'consumer',              label: 'Consumer' },
  { value: 'overseas',              label: 'Overseas' },
  { value: 'special_economic_zone', label: 'Special Economic Zone' },
  { value: 'deemed_export',         label: 'Deemed Export' },
] as const;

export interface Customer {
  _id: string;
  name: string;
  email?: string;
  /** OTP-verified mobile number — the customer's primary identity field */
  phone?: string;
  /** Secondary landline/office number — not OTP-verified */
  work_phone?: string;
  gender?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  profileImage?: string;
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  isActive: boolean;
  createdAt: string;
  aadharCard?: string;
  panCard?: string;
  accountNumber?: string;
  ifscCode?: string;
  bankName?: string;
  customFields?: { key: string; value: string }[];
  relationship_manager?: { _id: string; name: string; email?: string; mobile_number?: string; role?: string } | string | null;
  // Zoho-style business/contact fields
  customer_sub_type?: 'business' | 'individual';
  salutation?: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  website?: string;
  attention?: string;
  street2?: string;
  shipping_address?: ShippingAddress | null;
  contact_persons?: ContactPerson[];
  payment_terms?: string;
  credit_limit?: number;
  notes?: string;
  gst_treatment?: (typeof GST_TREATMENTS)[number]['value'] | null;
  gst_no?: string;
  place_of_supply?: string;
  source?: 'field' | 'walk_in' | null;
  source_employee?: string | { _id: string; name: string; role?: string } | null;
}

/** Zoho-style optional profile fields shared by createCustomer/updateCustomer */
export interface CustomerProfileFields {
  email?: string;
  gender?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  aadharCard?: string;
  panCard?: string;
  accountNumber?: string;
  ifscCode?: string;
  bankName?: string;
  customFields?: { key: string; value: string }[];
  work_phone?: string;
  customer_sub_type?: 'business' | 'individual';
  salutation?: string;
  first_name?: string;
  last_name?: string;
  company_name?: string;
  website?: string;
  attention?: string;
  street2?: string;
  shipping_address?: ShippingAddress | null;
  contact_persons?: ContactPerson[];
  payment_terms?: string;
  credit_limit?: number;
  notes?: string;
  gst_treatment?: (typeof GST_TREATMENTS)[number]['value'] | null;
  gst_no?: string;
  place_of_supply?: string;
  source?: 'field' | 'walk_in' | null;
  source_employee?: string | null;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    total_pages: number;
  };
}

/**
 * Walks every page of a paginated endpoint and returns the full result set.
 * Use this (instead of guessing a "big enough" limit) wherever a page needs
 * to filter/search/export the *entire* dataset rather than one page of it.
 */
export async function fetchAllPages<T>(
  fetchPage: (page: number, limit: number) => Promise<PaginatedResponse<T>>,
  pageSize = 200,
): Promise<T[]> {
  const first = await fetchPage(1, pageSize);
  const all = [...first.data];
  const total = first.meta?.total ?? all.length;
  let page = 2;
  while (all.length < total) {
    const next = await fetchPage(page, pageSize);
    if (!next.data.length) break;
    all.push(...next.data);
    page += 1;
  }
  return all;
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export const login = async (email: string, password: string, coords?: { latitude?: number; longitude?: number }) => {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, ...(coords ?? {}) }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const msg: string = typeof data.message === 'string'
      ? data.message
      : (Array.isArray(data.message) ? data.message[0] : null) ?? 'Invalid email or password.';
    throw new Error(msg);
  }
  return res.json() as Promise<{
    access_token: string;
    user: {
      id: string; email: string; name: string; role: string;
      branch_id?: string;
      custom_role?: { _id: string; name: string; slug: string; sidebar_permissions: string[] } | null;
    };
  }>;
};

export const getMe = async () => normalizeUser(await request<UserApiResponse>('/auth/profile'));

// ─── Users ────────────────────────────────────────────────────────────────────

/** status: 'active' (default, excludes removed users) | 'deleted' (only removed users) | 'all' */
export const getUsers = (role?: string, page: number = 1, limit: number = 20, status?: 'active' | 'deleted' | 'all') => {
  const path = role ? `/users/role/${role}` : '/users';
  const qs = `?page=${page}&limit=${limit}${status ? `&status=${status}` : ''}`;
  return request<PaginatedResponse<UserApiResponse>>(`${path}${qs}`).then((res) => ({
    data: res.data.map(normalizeUser),
    meta: res.meta,
  }));
};

export const getUserById = (id: string) =>
  request<UserApiResponse>(`/users/${id}`).then(normalizeUser);

export const createUser = (data: object) =>
  request<UserApiResponse>('/users', { method: 'POST', body: JSON.stringify(data) }).then(normalizeUser);

export const updateUser = (id: string, data: object) =>
  request<UserApiResponse>(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(data) }).then(normalizeUser);

export const deleteUser = (id: string, opts: { last_working_day?: string; exit_reason?: string; reassign_to?: string } = {}) =>
  request<void>(`/users/${id}`, {
    method: 'DELETE',
    headers: authHeaders(),
    body: JSON.stringify(opts),
  });

/** Reactivates a deactivated/removed employee account — the inverse of deleteUser. */
export const restoreUser = (id: string) =>
  request<UserApiResponse>(`/users/${id}/restore`, { method: 'PATCH' }).then(normalizeUser);

export const generateEmployeeId = (id: string) =>
  request<UserApiResponse>(`/users/${id}/generate-employee-id`, { method: 'POST' }).then(normalizeUser);

export type DocumentType = 'offer-letter' | 'appointment-letter' | 'welcome-letter';
export const generateUserDocument = (id: string, type: DocumentType) =>
  request<{ url: string }>(`/users/${id}/documents/${type}`, { method: 'POST' });

export const uploadCompanyLogo = async (file: File): Promise<{ url: string }> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/uploads/users`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) throw new Error('Logo upload failed');
  return res.json();
};

export const uploadBannerMedia = async (file: File): Promise<{ url: string }> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/uploads/banners`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) throw new Error('Banner upload failed');
  return res.json();
};

export const uploadUserAvatar = async (file: File): Promise<{ url: string }> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/uploads/users`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) throw new Error('Avatar upload failed');
  return res.json();
};


/** Fetch cashiers + sales-team members filtered by branch — used for the seller picker in sell modals */
export const getCashiersByBranch = (branchId?: string, limit = 100, includeAll = false) => {
  const extra = includeAll ? '&include_all=1' : '';
  const qs = branchId
    ? `?branch_id=${branchId}&page=1&limit=${limit}&include_sales=1${extra}`
    : `?page=1&limit=${limit}&include_sales=1${extra}`;
  return request<PaginatedResponse<UserApiResponse>>(`/users/cashiers${qs}`).then((res) => ({
    data: res.data.map(normalizeUser),
    meta: res.meta,
  }));
};

/** Fetch non-login workers (sweeper, cleaner, security, etc.) */
export const getWorkers = (branchId?: string, page = 1, limit = 50) => {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (branchId) qs.set('branch_id', branchId);
  return request<PaginatedResponse<UserApiResponse>>(`/users/workers?${qs}`).then((res) => ({
    data: res.data.map(normalizeUser),
    meta: res.meta,
  }));
};

export const createWorker = (data: object) =>
  request<UserApiResponse>('/users', { method: 'POST', body: JSON.stringify(data) }).then(normalizeUser);

export const markWorkerAttendance = (data: { user_id: string; date: string; status: string; notes?: string }) =>
  request<any>('/attendance/mark', { method: 'POST', body: JSON.stringify(data) });

// ─── Categories ───────────────────────────────────────────────────────────────

export const getCategories = (includeInactive = false) =>
  request<Category[]>(
    `/categories${includeInactive ? '?include_inactive=true' : ''}`
  );

export const createCategory = (data: object) =>
  request<Category>('/categories', {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const updateCategory = (id: string, data: object) =>
  request<Category>(`/categories/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteCategory = (id: string) =>
  request<void>(`/categories/${id}`, { method: 'DELETE' });

export const uploadCategoryImage = async (
  categoryId: string,
  file: File,
): Promise<{ image_url: string }> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/uploads/categories/${categoryId}/image`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) throw new Error(await extractUploadError(res, 'Image upload failed'));
  return res.json() as Promise<{ image_url: string }>;
};

// ─── Lookups ──────────────────────────────────────────────────────────────────

export const getLookups = () =>
  request<Record<string, Lookup[]>>('/lookups');

export const getLookupsByType = (type: string) =>
  request<Lookup[]>(`/lookups/type/${type}`);

export const createLookup = (data: object) =>
  request<Lookup>('/lookups', { method: 'POST', body: JSON.stringify(data) });

export const updateLookup = (id: string, data: object) =>
  request<Lookup>(`/lookups/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteLookup = (id: string) =>
  request<void>(`/lookups/${id}`, { method: 'DELETE' });

export const reseedLookups = () =>
  request<{ message: string }>('/lookups/reseed', { method: 'POST' });

// ─── Products ─────────────────────────────────────────────────────────────────

export const getProducts = (params?: Record<string, string>) => {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  return request<PaginatedResponse<Product>>(`/products${qs}`);
};

export const getProductById = (id: string, goldRate?: number) =>
  request<Product>(
    `/products/${id}${goldRate ? `?current_gold_rate=${goldRate}` : ''}`
  );

export const createProduct = (data: object) =>
  request<Product>('/products', { method: 'POST', body: JSON.stringify(data) });

export const updateProduct = (id: string, data: object) =>
  request<Product>(`/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });

export const deleteProduct = (id: string) =>
  request<void>(`/products/${id}`, { method: 'DELETE' });

export const regenerateProductBarcode = (id: string) =>
  request<Product>(`/products/${id}/regenerate-barcode`, { method: 'POST' });

/** Live preview of the SKU the backend will auto-assign for this category/metal combo. */
export const getSkuPreview = (categoryId?: string, metalType?: string) => {
  const params = new URLSearchParams();
  if (categoryId) params.set('category_id', categoryId);
  if (metalType) params.set('metal_type', metalType);
  const qs = params.toString();
  return request<{ sku: string }>(`/products/sku-preview${qs ? `?${qs}` : ''}`);
};

// ─── Uploads ──────────────────────────────────────────────────────────────────

export const uploadProductImages = async (
  productId: string,
  files: File[]
): Promise<{ images: string[] }> => {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  const res = await fetch(`${API_BASE}/uploads/products/${productId}/images`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) throw new Error(await extractUploadError(res, 'Upload failed'));
  return res.json() as Promise<{ images: string[] }>;
};

export const removeProductImage = (productId: string, url: string) =>
  request<void>(`/uploads/products/${productId}/images`, {
    method: 'DELETE',
    body: JSON.stringify({ url }),
  });

// ─── Inventory ────────────────────────────────────────────────────────────────

export const getInventory = (params?: Record<string, string>) => {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  return request<PaginatedResponse<InventoryItem>>(`/inventory${qs}`);
};

export const getInventoryByBarcode = (barcode: string) =>
  request<InventoryItem>(`/inventory/barcode/${barcode}`);

export interface InventoryStats {
  totalCount: number;
  totalValue: number;
  totalPurchaseValue: number;
  totalProfit: number;
  byStatus: Record<string, { count: number; value: number }>;
  byCategory: { name: string; count: number }[];
  salesTrend: { date: string; count: number; revenue?: number }[];
  damagedCount: number;
  damagedValue: number;
}

export const getInventoryStats = (branchId?: string) =>
  request<InventoryStats>(
    branchId ? `/inventory/stats?branch_id=${branchId}` : '/inventory/stats'
  );

export const getBranchAnalytics = (branchId: string) =>
  request<{
    branchId: string;
    stock: { byStatus: Record<string, { count: number; value: number }>; total: number; totalValue: number };
    salesToday: { count: number; revenue: number; profit: number };
    salesTrend7d: { _id: string; count: number; revenue: number }[];
    salesTrend30d: { _id: string; count: number; revenue: number }[];
    topProducts: { product_name: string; product_sku: string; count: number; revenue: number }[];
    cashierPerformance: { user_id: string; user_name: string; user_role: string; sales_count: number; total_revenue: number }[];
    damagedItems: InventoryItem[];
    lowStockWarnings: { product_id: string; product_name: string; count: number }[];
  }>(`/inventory/stats/branch/${branchId}`);

export const getAllBranchAnalytics = () =>
  request<{
    stockPerBranch: { branch_id: string; branch_name: string; branch_code?: string; count: number; value: number }[];
    salesTodayPerBranch: { branch_id: string; branch_name: string; count: number; revenue: number }[];
    salesTrendPerBranch: { date: string; branch_id: string; branch_name: string; count: number; revenue: number }[];
    topCashiers: { user_id: string; user_name: string; user_role: string; branch_name: string; sales_count: number; total_revenue: number }[];
    damagedPerBranch: { branch_id: string; branch_name: string; count: number; value: number }[];
  }>('/inventory/stats/all-branches');

export const getDamagedInventory = (params?: Record<string, string>) =>
  request<{ data: InventoryItem[]; meta: { total: number; page: number; limit: number; total_pages: number } }>(
    '/inventory/damaged' + (params ? '?' + new URLSearchParams(params).toString() : '')
  );

export const getStolenInventory = (params?: Record<string, string>) =>
  request<{ data: InventoryItem[]; meta: { total: number; page: number; limit: number; total_pages: number } }>(
    '/inventory/stolen' + (params ? '?' + new URLSearchParams(params).toString() : '')
  );

export const addInventoryItem = (data: {
  product_id: string;
  location: string;
  source: string;
  reason: string;
  count: number;
  selling_price?: number;
  admin_discount?: number;
  branch_id?: string;
  hallmark?: string;
}) =>
  request<{ inserted: number; items: InventoryItem[] }>('/inventory', {
    method: 'POST',
    body: JSON.stringify(data),
  });

/** Assign or remove a branch from one or more inventory items (admin only) */
export const assignInventoryBranch = (ids: string[], branch_id: string | null) =>
  request<{ updated: number; skipped: number }>('/inventory/assign-branch', {
    method: 'POST',
    body: JSON.stringify({ ids, branch_id }),
  });

/** Change the vendor/source label on one or more inventory items (admin only) */
export const assignInventorySource = (ids: string[], source: string) =>
  request<{ updated: number; skipped: number }>('/inventory/assign-source', {
    method: 'POST',
    body: JSON.stringify({ ids, source }),
  });


/** Update the active discount(s) on an inventory item */
export const updateInventoryDiscount = (id: string, discounts: { admin_discount?: number; manager_discount?: number; }) =>
  request<InventoryItem>(`/inventory/${id}/discount`, {
    method: 'PATCH',
    body: JSON.stringify(discounts),
  });

/** Reserves an available item for a customer and records an advance payment against it */
export const preBookItem = (id: string, payload: {
  customer_id: string;
  advance_amount: number;
  mode?: string;
  making_charges_waiver_pct?: number;
  lock_in_days?: number;
  expected_date?: string;
  notes?: string;
}) =>
  request<InventoryItem>(`/inventory/${id}/prebook`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

/** Releases a pre-booked item back to available stock. By default the customer's advance is left untouched
 *  as store credit; pass a deduction to forfeit part of it as a cancellation fee instead. */
export const cancelPreBooking = (id: string, payload?: { deduction_amount?: number; deduction_reason?: string }) =>
  request<InventoryItem>(`/inventory/${id}/prebook/cancel`, {
    method: 'PATCH',
    body: JSON.stringify(payload || {}),
  });

/** Collects the remaining balance on a pre-booked item and marks it sold — the advance on file is redeemed automatically. */
export const completePreBooking = (id: string, payload: {
  payment_splits?: Array<{ mode: string; amount: number; reference?: string }>;
  selling_price?: number;
  sold_by_user_id?: string;
  /** Everyone credited on the bill — sale is split equally. First = primary seller. */
  sold_by_user_ids?: string[];
  sold_at_branch_id?: string;
}) =>
  request<InventoryItem>(`/inventory/${id}/prebook/complete`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

/** Sets/updates the BIS Hallmark HUID on a specific inventory item */
export const updateInventoryHallmark = (id: string, hallmark: string) =>
  request<InventoryItem>(`/inventory/${id}/hallmark`, {
    method: 'PATCH',
    body: JSON.stringify({ hallmark }),
  });

export const deleteInventoryItem = (id: string, reason: string, notes?: string) =>
  request<{ deleted: boolean; item_id: string; reason: string }>(`/inventory/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ reason, notes }),
  });

export const bulkDeleteInventory = (ids: string[], reason: string, notes?: string) =>
  request<{ deletedCount: number; ids: string[] }>(`/inventory/bulk-delete`, {
    method: 'DELETE',
    body: JSON.stringify({ ids, reason, notes }),
  });

export const getDeletedInventory = (params?: Record<string, string>) =>
  request<{ data: InventoryItem[]; meta: { total: number; page: number; limit: number; total_pages: number } }>('/inventory/deleted' + (params ? '?' + new URLSearchParams(params).toString() : ''));

export const getReturnedInventory = (params?: Record<string, string>) =>
  request<{ data: InventoryItem[]; meta: { total: number; page: number; limit: number; total_pages: number } }>(
    '/inventory/returned' + (params ? '?' + new URLSearchParams(params).toString() : '')
  );

export const approveReturnValuation = (
  id: string,
  payload: { approved_value: number; notes?: string; action: 'approved' | 'rejected' }
) =>
  request<InventoryItem>(`/inventory/${id}/return-approval`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

export const getPendingSaleRequests = (params?: { page?: number; limit?: number; branch_id?: string }) => {
  const qs = params ? '?' + new URLSearchParams(
    Object.fromEntries(Object.entries(params).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]))
  ).toString() : '';
  return request<{ data: InventoryItem[]; meta: { total: number; page: number; limit: number; total_pages: number } }>(
    `/inventory/sale-requests${qs}`
  );
};

export interface InvestmentRedemptionOverrides {
  investment_redeemed?: number;
  investment_sub_id?: string;
  investment_redemption_type?: 'cash_benefit' | 'making_charge_waiver';
  investment_jewelry_subtotal?: number;
  investment_tax_percentage?: number;
  investment_jewelry_gold_weight_grams?: number;
  investment_making_charges_on_jewelry?: number;
  making_charges_discount?: number;
}

export const approveSaleRequest = (id: string, overrides?: InvestmentRedemptionOverrides & {
  selling_price?: number;
  manager_discount?: number;
  advance_redeemed?: number;
  advance_id?: string;
  advance_making_charges_discount?: number;
  payment_splits?: Array<{ mode: string; amount: number; reference?: string }>;
}) =>
  request<InventoryItem>(`/inventory/${id}/sale-request/approve`, {
    method: 'PATCH',
    body: JSON.stringify(overrides ?? {}),
  });

export const rejectSaleRequest = (id: string, reason: string) =>
  request<InventoryItem>(`/inventory/${id}/sale-request/reject`, {
    method: 'PATCH',
    body: JSON.stringify({ reason }),
  });

export const approveSaleRequestBatch = (batchId: string, overrides?: InvestmentRedemptionOverrides & {
  item_prices?: Array<{ id: string; selling_price: number }>;
  manager_discount?: number;
  advance_redeemed?: number;
  advance_id?: string;
  advance_making_charges_discount?: number;
  payment_splits?: Array<{ mode: string; amount: number; reference?: string }>;
}) =>
  request<InventoryItem[]>(`/inventory/sale-request-batch/${batchId}/approve`, {
    method: 'PATCH',
    body: JSON.stringify(overrides ?? {}),
  });

export const rejectSaleRequestBatch = (batchId: string, reason: string) =>
  request<InventoryItem[]>(`/inventory/sale-request-batch/${batchId}/reject`, {
    method: 'PATCH',
    body: JSON.stringify({ reason }),
  });

export interface GoldBalance {
  _id: string;
  customerName: string;
  customerPhone: string;
  status: string;
  amountAccumulated: number;
  interestAccumulated: number;
  amountRedeemed: number;
  principalRedeemed?: number;
  goldGramsAccumulated: number;
  interestStopped: boolean;
  availableBalance: number;
  plan: { name: string; monthlyAmount: number; cashBenefitPercent: number; makingChargeDiscountPercent?: number; durationMonths?: number | null; interestRate: number; minMonthlyAmount?: number };
  /** Customer's own chosen monthly amount, if they didn't use the plan's default */
  customMonthlyAmount?: number | null;
  /** Copied from plan.planType at enroll time — different redemption rules apply */
  planCategory?: 'standard' | 'hold_my_gold';
  /** Admin-granted, per subscription — only meaningful when planCategory is 'hold_my_gold' */
  makingChargeWaiverEnabled?: boolean;
  installmentsPaid: number;
}

export type RedemptionType = 'cash_benefit' | 'making_charge_waiver';

export interface RedemptionOptionQuote {
  redemptionType: RedemptionType;
  remainingAmount: number;
  gstAmount: number;
  finalPayableAmount: number;
  // Cash Benefit only
  investmentAmountUsed?: number;
  cashBenefitAmount?: number;
  // Making Charge Waiver only — discounts making charges on the gold grams matched between what
  // the customer has accumulated and the jewelry's own gold weight, by the plan's own % (see
  // makingChargeDiscountPercent on InvestmentPlan — 100 = full waiver on the eligible portion).
  goldAccumulated?: number;
  eligibleGoldGramsUsed?: number;
  jewelryGoldWeightGrams?: number;
  makingChargeDiscountPercent?: number;
  waivedMakingCharges?: number;
  remainingMakingCharges?: number;
}

export interface RedemptionPreview {
  cashBenefitOption: RedemptionOptionQuote;
  makingChargeWaiverOption: RedemptionOptionQuote | null;
}

export interface RedemptionPreviewInput {
  amount: number;
  jewelrySubtotal: number;
  taxPercentage: number;
  jewelryGoldWeightGrams?: number;
  makingChargesOnJewelry?: number;
}

export const getGoldBalance = (phone: string) =>
  request<GoldBalance[]>(`/gold-investment/balance?phone=${encodeURIComponent(phone)}`);

export const previewGoldRedemption = (id: string, data: RedemptionPreviewInput) =>
  request<RedemptionPreview>(`/gold-investment/subscriptions/${id}/redeem/preview`, { method: 'POST', body: JSON.stringify(data) });

export const redeemGoldSubscription = (id: string, data: RedemptionPreviewInput & { redemptionType: RedemptionType; saleReference?: string; note?: string; saleItemIds?: string[] }) =>
  request<GoldSubscription>(`/gold-investment/subscriptions/${id}/redeem`, { method: 'POST', body: JSON.stringify(data) });

export const updateInventoryStatus = (
  id: string,
  payload: {
    status: string;
    selling_price?: number;
    sold_customer_name?: string;
    sold_customer_phone?: string;
    sold_customer_email?: string;
    shipping_address?: string;
    shipping_city?: string;
    shipping_state?: string;
    shipping_pincode?: string;
    shipping_country?: string;
    sale_channel?: string;
    payment_mode?: string;
    sold_at_branch_id?: string;
    sold_by_user_id?: string;
    /** Everyone credited on the bill — sale is split equally. First = primary seller. */
    sold_by_user_ids?: string[];
    is_emi?: boolean;
    emi_tenure_months?: number;
    emi_provider?: string;
    emi_down_payment?: number;
    payment_splits?: Array<{ mode: string; amount: number; reference?: string }>;
  }
) =>
  request<InventoryItem>(`/inventory/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });

/** Sells multiple inventory items in one bill — all share a single auto-generated sale_reference. Admin/manager only. */
export const sellItemsBatch = (payload: {
  items: { id: string; selling_price?: number; manager_discount?: number }[];
  sale_reference?: string;
  sold_by_user_id?: string;
  /** Everyone credited on the bill — sale is split equally. First = primary seller. */
  sold_by_user_ids?: string[];
  sold_at_branch_id?: string;
  sold_customer_name: string;
  sold_customer_phone: string;
  sold_customer_email?: string;
  old_gold_reference?: string;
  shipping_address?: string;
  shipping_city?: string;
  shipping_state?: string;
  shipping_pincode?: string;
  shipping_country?: string;
  sale_channel: string;
  payment_mode: string;
  payment_splits: { mode: string; amount: number; reference?: string }[];
  investment_redeemed?: number;
  investment_sub_id?: string;
  investment_redemption_type?: 'cash_benefit' | 'making_charge_waiver';
  investment_jewelry_subtotal?: number;
  investment_tax_percentage?: number;
  investment_jewelry_gold_weight_grams?: number;
  investment_making_charges_on_jewelry?: number;
  making_charges_discount?: number;
  advance_redeemed?: number;
  advance_id?: string;
  advance_making_charges_discount?: number;
}) => request<InventoryItem[]>('/inventory/sell-batch', { method: 'POST', body: JSON.stringify(payload) });

/** Fills the RKM Certificate of Authenticity PDF template (unchanged artwork) with this sold item's data */
export const generateCertificate = (id: string) =>
  request<{ url: string }>(`/inventory/${id}/generate-certificate`, { method: 'POST' });

export const adjustStock = (payload: {
  product_id: string;
  change: number;
  reason: string;
  adjustment_type: string;
  details: string;
  sold_type?: string;
}) =>
  request<InventoryItem>('/inventory/adjust', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// ─── Purchase Orders & Suppliers ────────────────────────────────────────────

export interface Supplier {
  _id?: string;
  name: string;
  contact_person?: string;
  phone?: string;
  email?: string;
  address?: string;
  place?: string;
  gst_number?: string;
  is_active?: boolean;
  createdAt?: string;
}

export const getSuppliers = () => request<Supplier[]>('/suppliers');
export const getSupplier = (id: string) => request<Supplier>(`/suppliers/${id}`);
export const createSupplier = (payload: any) => request<Supplier>('/suppliers', { method: 'POST', body: JSON.stringify(payload) });
export const updateSupplier = (id: string, payload: any) => request<Supplier>(`/suppliers/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
export const deleteSupplier = (id: string) => request<void>(`/suppliers/${id}/delete`, { method: 'POST' });

export interface PoItem {
  images?: string[];
  product_id?: string | Product;
  name?: string;
  sku?: string;
  category_id?: string | Category;
  metal_type?: string;
  purity?: string;
  metal_color?: string;
  gender?: string;
  occasion?: string;
  dimensions?: string;
  gross_weight?: number;
  net_weight?: number;
  stone_weight?: number;
  wastage_percentage?: number;
  has_stones?: boolean;
  stone_type?: string;
  stone_price?: number;
  making_charge_type?: string;
  making_charge_rate?: number;
  making_charge_percentage?: number;
  fixed_making_charge?: number;
  tax_percentage?: number;
  purchase_price?: number;
  buy_price?: number;
  selling_price?: number;
  discount_percentage?: number;
  max_manager_discount?: number;
  count: number;
}

export interface PurchaseOrder {
  _id?: string;
  po_number: string;
  supplier_id?: string | Supplier;
  vendor_name?: string;
  invoice_number?: string;
  purchase_date: string;
  total_amount: number;
  status: 'draft' | 'published' | 'void';
  items: PoItem[];
  created_at?: string;
}

export const getPurchaseOrders = (page = 1, limit = 20) =>
  request<{ data: PurchaseOrder[]; meta: any }>(`/purchase-orders?page=${page}&limit=${limit}`);

export const getPurchaseOrder = (id: string) =>
  request<PurchaseOrder>(`/purchase-orders/${id}`);

export const createPurchaseOrder = (payload: any) =>
  request<PurchaseOrder>('/purchase-orders', { method: 'POST', body: JSON.stringify(payload) });

export const updatePurchaseOrder = (id: string, payload: any) =>
  request<PurchaseOrder>(`/purchase-orders/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const publishPurchaseOrder = (id: string) =>
  request<PurchaseOrder>(`/purchase-orders/${id}/publish`, { method: 'POST' });

export const generatePoInvoiceNumber = () =>
  request<{ invoice_number: string }>('/purchase-orders/generate-invoice-number');

// ─── Vendor Return Orders ───────────────────────────────────────────────────────

export interface VendorReturnItem {
  inventory_item_id: string | InventoryItem;
  name?: string;
  sku?: string;
  barcode?: string;
  unique_item_code?: string;
  images?: string[];
  purchase_price?: number;
  previous_status?: string;
  reason?: string;
}

export interface VendorReturnOrder {
  _id?: string;
  return_number: string;
  supplier_id: string | Supplier;
  vendor_name?: string;
  items: VendorReturnItem[];
  total_amount: number;
  status: 'draft' | 'raised' | 'cancelled';
  reason?: string;
  notes?: string;
  created_by?: string | User;
  raised_at?: string | null;
  cancelled_at?: string | null;
  createdAt?: string;
}

export const getVendorReturnOrders = (page = 1, limit = 20, params?: { status?: string; supplier_id?: string }) => {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit), ...(params || {}) }).toString();
  return request<{ data: VendorReturnOrder[]; meta: any }>(`/vendor-returns?${qs}`);
};

export const getVendorReturnOrder = (id: string) =>
  request<VendorReturnOrder>(`/vendor-returns/${id}`);

export const createVendorReturnOrder = (payload: {
  supplier_id: string;
  items: { inventory_item_id: string; reason?: string }[];
  reason?: string;
  notes?: string;
}) => request<VendorReturnOrder>('/vendor-returns', { method: 'POST', body: JSON.stringify(payload) });

export const updateVendorReturnOrder = (id: string, payload: any) =>
  request<VendorReturnOrder>(`/vendor-returns/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const raiseVendorReturnOrder = (id: string) =>
  request<VendorReturnOrder>(`/vendor-returns/${id}/raise`, { method: 'POST' });

export const cancelVendorReturnOrder = (id: string) =>
  request<VendorReturnOrder>(`/vendor-returns/${id}/cancel`, { method: 'POST' });

// ─── Gold Melting (melt stock back, build new ornaments from the recovered gold) ───

export type MeltBatchStatus = 'draft' | 'melting' | 'completed' | 'cancelled';

export interface MeltBatchItem {
  inventory_item_id: string;
  name?: string;
  sku?: string;
  unique_item_code?: string;
  metal_type?: string;
  purity?: string;
  images?: string[];
  gross_weight: number;
  net_weight: number;
  stone_weight: number;
  fine_weight: number;
  purchase_price: number;
}

export interface MeltAllocation {
  _id: string;
  inventory_item_id: string;
  name?: string;
  unique_item_code?: string;
  fine_weight_used: number;
  note?: string;
  allocated_at: string;
}

export interface MeltBatch {
  _id: string;
  batch_number: string;
  status: MeltBatchStatus;
  items: MeltBatchItem[];
  total_gross_weight: number;
  total_net_weight: number;
  total_stone_weight: number;
  expected_fine_weight: number;
  total_purchase_value: number;
  refiner_name: string;
  melting_charge: number;
  recovered_fine_weight: number;
  loss_weight: number;
  loss_percent: number;
  gold_rate_at_completion: number;
  allocations: MeltAllocation[];
  pool_used: number;
  pool_balance: number;
  reason: string;
  notes: string;
  melting_started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  createdAt?: string;
}

export interface MeltDashboard {
  generated_at: string;
  gold_rate: number;
  loss_threshold: number;
  status_counts: Record<MeltBatchStatus, number>;
  kpis: {
    pieces_melted: number;
    gross_weight_melted: number;
    fine_gold_sent: number;
    fine_gold_at_refiner: number;
    fine_gold_recovered: number;
    loss_weight: number;
    loss_percent: number;
    loss_value: number;
    pool_balance: number;
    pool_value: number;
    pool_used: number;
    reuse_percent: number;
    open_batches: number;
    melting_charges: number;
    ornaments_built: number;
  };
  trend: { month: string; melted: number; recovered: number; loss: number; reused: number; batches: number; loss_percent: number }[];
  refiners: { refiner: string; batches: number; expected: number; loss: number; loss_percent: number; charges: number }[];
  alerts: { _id: string; batch_number: string; refiner_name: string; expected_fine_weight: number; recovered_fine_weight: number; loss_weight: number; loss_percent: number; completed_at: string }[];
}

export const getMeltDashboard = (months = 6, lossThreshold = 1) =>
  request<MeltDashboard>(`/gold-melting/dashboard?months=${months}&loss_threshold=${lossThreshold}`);

export const getMeltBatches = (page = 1, limit = 20, params?: { status?: string; search?: string }) => {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit), ...(params?.status ? { status: params.status } : {}), ...(params?.search ? { search: params.search } : {}) }).toString();
  return request<{ data: MeltBatch[]; meta: any }>(`/gold-melting?${qs}`);
};

export const getMeltBatch = (id: string) => request<MeltBatch>(`/gold-melting/${id}`);

export const createMeltBatch = (payload: { item_ids: string[]; refiner_name?: string; melting_charge?: number; reason?: string; notes?: string }) =>
  request<MeltBatch>('/gold-melting', { method: 'POST', body: JSON.stringify(payload) });

export const startMeltBatch = (id: string) => request<MeltBatch>(`/gold-melting/${id}/start`, { method: 'POST' });

export const completeMeltBatch = (id: string, payload: { recovered_fine_weight: number; melting_charge?: number; notes?: string }) =>
  request<MeltBatch>(`/gold-melting/${id}/complete`, { method: 'POST', body: JSON.stringify(payload) });

export const cancelMeltBatch = (id: string) => request<MeltBatch>(`/gold-melting/${id}/cancel`, { method: 'POST' });

export const allocateMeltGold = (id: string, payload: { inventory_item_id: string; fine_weight_used: number; note?: string }) =>
  request<MeltBatch>(`/gold-melting/${id}/allocations`, { method: 'POST', body: JSON.stringify(payload) });

export const createStockFromMelt = (id: string, payload: {
  product_id: string; gross_weight: number; net_weight: number; stone_weight?: number;
  branch_id?: string; location?: 'store' | 'warehouse'; hallmark?: string; fine_weight_used?: number; note?: string;
}) => request<{ batch: MeltBatch; item: { _id: string; unique_item_code: string; barcode: string } }>(
  `/gold-melting/${id}/create-stock`, { method: 'POST', body: JSON.stringify(payload) });

export const removeMeltAllocation = (id: string, allocationId: string) =>
  request<MeltBatch>(`/gold-melting/${id}/allocations/${allocationId}`, { method: 'DELETE' });

// ─── Stock Issue Challans (sales-team outward gate pass) ─────────────────────

export interface StockIssueLine {
  inventory_item_id: string;
  name?: string; sku?: string; barcode?: string; unique_item_code?: string; hallmark?: string;
  metal_type?: string; purity?: string;
  gross_weight: number; net_weight: number; stone_weight: number; value: number;
  image?: string;
  outcome: 'out' | 'returned' | 'sold';
  outcome_at?: string | null; outcome_note?: string; outcome_by_name?: string;
}

export interface StockIssue {
  _id: string;
  issue_number: string;
  verification_code: string;
  branch_id: string;
  branch_name?: string; branch_code?: string;
  sales_user_id: string; sales_user_name?: string; sales_user_employee_id?: string;
  issued_by_name?: string; issued_by_role?: string;
  purpose: string; destination?: string; notes?: string;
  expected_return_date?: string | null;
  items: StockIssueLine[];
  total_items: number; total_gross_weight: number; total_net_weight: number; total_value: number;
  status: 'issued' | 'partially_closed' | 'closed' | 'cancelled';
  issued_at: string; closed_at?: string | null; cancelled_at?: string | null;
  signed_copy_url?: string; signed_copy_uploaded_at?: string | null; signed_copy_uploaded_by_name?: string;
  activity?: { action: string; by_name?: string; by_role?: string; detail?: string; at: string }[];
}

export const getStockIssues = (page = 1, limit = 20, params?: { status?: string; sales_user_id?: string; branch_id?: string }) => {
  const clean = Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v)) as Record<string, string>;
  const qs = new URLSearchParams({ page: String(page), limit: String(limit), ...clean }).toString();
  return request<PaginatedResponse<StockIssue>>(`/stock-issues?${qs}`);
};
export const getStockIssueSalesMembers = () => request<{ _id: string; name: string; employee_id?: string }[]>('/stock-issues/sales-members');
export const getStockIssue = (id: string) => request<StockIssue>(`/stock-issues/${id}`);
export const createStockIssue = (payload: {
  sales_user_id: string; branch_id?: string; inventory_item_ids: string[];
  purpose?: string; destination?: string; expected_return_date?: string; notes?: string;
}) => request<StockIssue>('/stock-issues', { method: 'POST', body: JSON.stringify(payload) });
export const checkInStockIssue = (id: string, items: { inventory_item_id: string; outcome: 'returned' | 'sold'; note?: string }[]) =>
  request<StockIssue>(`/stock-issues/${id}/check-in`, { method: 'POST', body: JSON.stringify({ items }) });
export const cancelStockIssue = (id: string) => request<StockIssue>(`/stock-issues/${id}/cancel`, { method: 'POST' });
export const verifyStockIssue = (code: string) => request<StockIssue>(`/stock-issues/verify/${encodeURIComponent(code)}`);

export async function uploadStockIssueSignedCopy(id: string, file: File): Promise<StockIssue> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/stock-issues/${id}/signed-copy`, { method: 'POST', headers: authHeadersMultipart(), body: form });
  if (!res.ok) throw new Error(await extractUploadError(res, 'Signed copy upload failed'));
  return res.json();
}

/** Downloads the server-rendered challan PDF. */
export async function downloadStockIssuePdf(id: string, filename: string): Promise<void> {
  const res = await fetch(`${API_BASE}/stock-issues/${id}/pdf`, { headers: authHeadersMultipart() });
  if (!res.ok) throw new Error('Failed to generate challan PDF');
  const url = window.URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  window.URL.revokeObjectURL(url);
}

// ─── Branches ─────────────────────────────────────────────────────────────────

export const getBranches = () => request<Branch[]>('/branches');
export const getBranch = (id: string) => request<Branch>(`/branches/${id}`);
export const createBranch = (data: object) => request<Branch>('/branches', { method: 'POST', body: JSON.stringify(data) });
export const updateBranch = (id: string, data: object) => request<Branch>(`/branches/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deleteBranch = (id: string) => request<void>(`/branches/${id}`, { method: 'DELETE' });

// ─── Settings ──────────────────────────────────────────────────────────────────

export interface AppSettings {
  _id?: string;
  singleton_key?: string;
  /**
   * Per-metal rates in ₹/g. Keys match the metal_type lookup values.
   * e.g. { gold: 6800, silver: 90, platinum: 3200 }
   */
  metal_rates: Record<string, number>;
  /**
   * Per-metal + per-purity rates in ₹/g. Nested structure.
   * e.g. { gold: { '18K': 5200, '22K': 6400, '24K': 7000 }, silver: { '925': 80, '950': 85, '999': 95 } }
   * Pricing priority: metal-specific purity > universal purity (fallback) > metal rate
   */
  purity_rates: Record<string, Record<string, number>>;
  /**
   * Per-stone rates in ₹ per gram or carat. Keys match the stone_type lookup values.
   * e.g. { diamond: 5000, ruby: 1200, emerald: 800 }
   */
  stone_rates: Record<string, number>;
  making_charge_type: string;
  making_charge_rate: number;
  making_charge_percentage: number;
  fixed_making_charge: number;
  note?: string;
  /**
   * Percentage of stone/diamond value to return to customer on refund.
   * Metal (gold/silver/platinum) value is always refunded at 100%.
   * Admin-configurable. Default: 50%.
   */
  stone_refund_percentage?: number;
  /** Shift start time "HH:MM" IST e.g. "09:00" */
  shift_start_time?: string;
  /** Shift end time "HH:MM" IST e.g. "18:00" */
  shift_end_time?: string;
  /** Grace period in minutes after shift start before marking late */
  late_grace_minutes?: number;
  /** Time (HH:MM IST) at or after which a sign-in is treated as half-day */
  half_day_threshold_time?: string;
  whatsapp_notifications_enabled?: boolean;
  email_notifications_enabled?: boolean;
  sms_notifications_enabled?: boolean;
  email_triggers?: Record<string, boolean>;
  // ─── Company / HR ───────────────────────────────────────────────────────────
  company_name?: string;
  company_tagline?: string;
  company_address?: string;
  company_phone?: string;
  company_email?: string;
  company_gstin?: string;
  company_logo_url?: string;
  social_links?: Record<string, string>;
  homepage_banners?: Array<{ type: 'image' | 'video'; url: string; link?: string; alt?: string; active?: boolean }>;
  hr_probation_months?: number;
  hr_probation_notice_days?: number;
  hr_notice_period_days?: number;
  hr_salary_basic_pct?: number;
  hr_salary_hra_pct?: number;
  hr_salary_transport_pct?: number;
  hr_salary_special_pct?: number;
  hr_fine_amount?: number;
  hr_casual_leaves?: number;
  hr_absent_days_abandonment?: number;
  /** Session expiry in hours for manager and cashier (default 2) */
  staff_session_expiry_hours?: number;
  staff_idle_timeout_minutes?: number;
  /** Hours after shift start within which staff must sign in before admin is alerted (default 2) */
  sign_in_window_hours?: number;
  /** Months after onboarding during which a customer's purchases/investments earn the sales agent commission (default 6) */
  sales_commission_window_months?: number;
  /** Commission rate (%) applied to approved sale/investment enquiries (default 2) */
  sales_commission_rate_percentage?: number;
  /** Default deduction (% of the advance) suggested when cancelling a pre-booking (default 0) */
  prebooking_cancellation_deduction_pct?: number;
  /** Default floor prefilled when adding a new Hold My Gold discount tier (default 25000) — informational only, does not gate anything on its own */
  hold_my_gold_threshold?: number;
  /** Discount tiers by invested-amount range, used for the cash-benefit % at redemption for Hold My Gold subscriptions */
  hold_my_gold_tiers?: { minAmount: number; maxAmount: number | null; discountPercent: number }[];
  /** Shows the "development build" banner on the public storefront (frontend) */
  dev_banner_enabled?: boolean;
  /** Master switch for the branch geofence (GPS) check at staff sign-in; undefined/true = on */
  location_enforcement_enabled?: boolean;
  /** Per-role override: { manager, cashier, sales, custom } → true = location required */
  location_enforcement_roles?: Record<string, boolean>;
  /** Saved asset label layout (stock size + elements) from the barcode label designer —
      opaque to everything except LabelDesignerModal, shared across every device on this account */
  label_template?: Record<string, any> | null;
  updatedAt?: string;
}

// ─── Security / Fingerprint ──────────────────────────────────────────────────

export interface LoginSession {
  _id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  user_role: string;
  fingerprint_hash: string;
  fingerprint_matched: boolean;
  is_new_device: boolean;
  device_info: Record<string, string>;
  ip_address: string;
  login_at: string;
  expires_at: string;
  createdAt: string;
}

export interface SecurityBreach {
  _id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  user_role: string;
  attempted_fingerprint: string;
  attempt_count: number;
  device_info: Record<string, string>;
  ip_address: string;
  is_reviewed: boolean;
  reviewed_at?: string;
  createdAt: string;
}

export interface SecurityPaginatedResponse<T> {
  data: T[];
  meta: { total: number; page: number; limit: number; total_pages: number };
}

export const getLoginSessions = (page = 1, limit = 50, role?: string) =>
  request<SecurityPaginatedResponse<LoginSession>>(
    `/auth/login-sessions?page=${page}&limit=${limit}${role ? `&role=${role}` : ''}`
  );

export const getSecurityBreaches = (page = 1, limit = 50, unreviewed_only = false) =>
  request<SecurityPaginatedResponse<SecurityBreach>>(
    `/auth/security-breaches?page=${page}&limit=${limit}&unreviewed_only=${unreviewed_only}`
  );

export const reviewBreach = (id: string) =>
  request<{ reviewed: boolean }>(`/auth/security-breaches/${id}/review`, { method: 'PATCH' });

export const getSettings = () => request<AppSettings>('/settings');

export const updateSettings = (data: Partial<AppSettings>) =>
  request<AppSettings>('/settings', {
    method: 'PUT',
    body: JSON.stringify(data),
  });

// ── SMS (MSG91) ──────────────────────────────────────────────────────────────

export interface SmsLog {
  _id: string;
  phone: string;
  message: string;
  status: 'sent' | 'failed';
  error?: string;
  trigger: 'manual_thank_you' | 'sale_completed' | 'sale_returned' | 'otp' | 'manual';
  sale_reference?: string;
  createdAt: string;
}

export interface SmsStats {
  sentCount: number;
  failedCount: number;
  recent: SmsLog[];
}

/** Whether MSG91 is configured on the backend */
export const getSmsStatus = () => request<{ enabled: boolean }>('/sms/status');

/** MSG91 account balance/credits remaining */
export const getSmsBalance = () => request<any>('/sms/balance');

export interface SmsLogRow extends Omit<SmsLog, 'status'> {
  status: 'sent' | 'delivered' | 'failed';
  provider_message_id?: string;
  template?: string;
  error_code?: string;
  delivered_at?: string;
  resent_at?: string;
}

export const getSmsLogs = (p: { status?: string; search?: string; page?: number; limit?: number; days?: number }) => {
  const qs = new URLSearchParams();
  if (p.status && p.status !== 'all') qs.set('status', p.status);
  if (p.search?.trim()) qs.set('search', p.search.trim());
  qs.set('page', String(p.page ?? 1)); qs.set('limit', String(p.limit ?? 25));
  if (p.days) qs.set('days', String(p.days));
  return request<{ data: SmsLogRow[]; meta: { total: number; page: number; limit: number; total_pages: number }; byStatus: Record<string, number> }>(`/sms/logs?${qs}`);
};

/** Re-send SMS: specific logs (ids) or every failed / unconfirmed one (mode). Each log can be re-sent once; OTPs never. */
export const resendSmsLogs = (body: { ids?: string[]; mode?: 'failed' | 'unconfirmed' }) =>
  request<{ sent: number; failed: number; skipped: number }>('/sms/logs/resend', { method: 'POST', body: JSON.stringify(body) });

/** Sent/failed counts + recent message log */
export const getSmsStats = () => request<SmsStats>('/sms/stats');

/**
 * Triggers a server-side resync of selling_price for ALL available inventory items
 * based on the current Settings rates. Call this after updating settings.
 */
export const syncAllInventoryPrices = () =>
  request<{ updated: number; skipped: number }>('/inventory/sync-prices', { method: 'POST' });

/**
 * Triggers a server-side resync of selling_price for all available inventory items
 * of a specific product. Call this after updating a product's pricing params.
 */
export const syncProductInventoryPrices = (productId: string) =>
  request<{ updated: number }>(`/inventory/sync-prices/product/${productId}`, { method: 'POST' });

// ─── Blogs ───────────────────────────────────────────────────────────────────

export interface Blog {
  _id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string;
  cover_image: string;
  author: string;
  tags: string[];
  categories: string[];
  is_published: boolean;
  published_at?: string;
  meta_title?: string;
  meta_description?: string;
  createdAt: string;
  updatedAt: string;
}

export const getBlogs = (params?: Record<string, string>) => {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  return request<PaginatedResponse<Blog>>(`/blogs${qs}`);
};

export const getBlogBySlug = (slug: string) =>
  request<Blog>(`/blogs/slug/${slug}`);

export const createBlog = (data: FormData) =>
  request<Blog>('/blogs', {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: data
  });

export const updateBlog = (id: string, data: FormData) =>
  request<Blog>(`/blogs/${id}`, {
    method: 'PATCH',
    headers: authHeadersMultipart(),
    body: data
  });

export const deleteBlog = (id: string) =>
  request<void>(`/blogs/${id}`, { method: 'DELETE' });

export const uploadBlogImage = async (file: File): Promise<{ url: string }> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/uploads/blogs`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) throw new Error('Blog image upload failed');
  return res.json() as Promise<{ url: string }>;
};
/** Upload an employee onboarding document (image or PDF, max 10 MB). */
export const uploadUserDoc = async (file: File): Promise<{ url: string; filename: string; original_name: string; size: number }> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/uploads/user-docs`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any).message || 'Document upload failed');
  }
  return res.json();
};

// ─── Attendance ────────────────────────────────────────────────────────────────

export const markAttendance = (data: {
  user_id: string;
  date: string;
  status: string;
  notes?: string;
  check_in?: string;
  check_out?: string;
}) => request<Attendance>('/attendance/mark', { method: 'POST', body: JSON.stringify(data) });

export const getUserAttendance = (userId: string, start?: string, end?: string) => {
  const qs = new URLSearchParams();
  if (start) qs.append('start', start);
  if (end) qs.append('end', end);
  return request<Attendance[]>(`/attendance/user/${userId}?${qs.toString()}`);
};

export const getDailyAttendance = (date?: string) => {
  const qs = date ? `?date=${date}` : '';
  return request<Attendance[]>(`/attendance/daily${qs}`);
};

export const getAttendanceStats = (userId: string, month: number, year: number) =>
  request<AttendanceStats>(`/attendance/stats/${userId}?month=${month}&year=${year}`);

export const getAllAttendanceStats = (month: number, year: number) =>
  request<any[]>(`/attendance/all-stats?month=${month}&year=${year}`);

export const getAttendanceSummary = (days: number = 30) =>
  request<any[]>(`/attendance/summary?days=${days}`);

export const checkIn = () => request<Attendance>('/attendance/check-in', { method: 'POST' });
export const checkOut = () => request<Attendance>('/attendance/check-out', { method: 'POST' });

export const triggerAutoCheckout = (date?: string) =>
  request<{ date: string; shift_end_time: string; auto_checked_out_count: number; records: Attendance[] }>(
    `/attendance/auto-checkout${date ? `?date=${date}` : ''}`,
    { method: 'POST' },
  );

// ─── Payroll ─────────────────────────────────────────────────────────────────

export interface PayrollCalendarDay {
  date: string;
  day: string;
  status: 'present' | 'absent' | 'half-day' | 'paid-time-off' | 'holiday' | 'weekend' | 'yet-to-check-in' | 'upcoming';
  note: string | null;
  check_in: string | null;
  check_out: string | null;
  is_late: boolean;
  deducted_amount: number;
}

export interface Incentive {
  _id: string;
  amount: number;
  reason: string;
  granted_by?: { _id: string; name: string } | string;
  createdAt?: string;
}

export interface PayrollCommission {
  _id: string;
  amount: number;
  description: string;
  customer_name?: string;
}

export interface PayrollSummary {
  user: User;
  base_salary: number;
  total_working_days: number;
  daily_rate: number;
  summary: { present: number; half_day: number; on_leave: number; holiday: number; absent: number; yet_to_check_in: number };
  deductions: number;
  incentives: number;
  incentive_list: Incentive[];
  commission: number;
  commission_list: PayrollCommission[];
  net_payable: number;
  calendar: PayrollCalendarDay[];
}

export const getPayrollSummary = (month: number, year: number) =>
  request<PayrollSummary[]>(`/payroll/summary?month=${month}&year=${year}`);

export const getMyPayroll = (month: number, year: number) =>
  request<PayrollSummary>(`/payroll/mine?month=${month}&year=${year}`);

export const addIncentive = (data: { user_id: string; month: number; year: number; amount: number; reason?: string }) =>
  request<Incentive>('/incentives', { method: 'POST', body: JSON.stringify(data) });

export const deleteIncentive = (id: string) =>
  request<{ deleted: boolean }>(`/incentives/${id}`, { method: 'DELETE' });

// ─── Sales target & slab incentives ──────────────────────────────────────────

export interface SalesIncentive {
  user_id: string; month: number; year: number;
  sales_count: number; sales_amount: number;
  monthly_target: number; base_rate_pct: number; target_rate_pct: number;
  target_reached: boolean; achieved_pct: number | null; applied_rate_pct: number;
  amount: number; has_plan: boolean;
  sales_incentive: number;
  gold_count: number; gold_amount: number;
  gold_monthly_target: number; gold_target_rate_pct: number;
  gold_target_reached: boolean; gold_achieved_pct: number | null; gold_applied_rate_pct: number;
  gold_incentive: number; total_incentive: number;
  name?: string; role?: string; branch?: string;
}
export interface IncentivePlan {
  _id: string; user_id: string | { _id: string; name: string; role: string };
  monthly_target: number; base_rate_pct: number; target_rate_pct: number;
  gold_monthly_target?: number; gold_target_rate_pct?: number; active: boolean;
}

export const getIncentiveReport = (month: number, year: number) =>
  request<SalesIncentive[]>(`/incentives/report?month=${month}&year=${year}`);

export const getIncentivePlans = () => request<IncentivePlan[]>('/incentives/plans');

export const saveIncentivePlan = (userId: string, data: { monthly_target: number; base_rate_pct: number; target_rate_pct: number; gold_monthly_target?: number; gold_target_rate_pct?: number; active?: boolean }) =>
  request<IncentivePlan>(`/incentives/plans/${userId}`, { method: 'POST', body: JSON.stringify(data) });

export const deleteIncentivePlan = (userId: string) =>
  request<{ deleted: boolean }>(`/incentives/plans/${userId}`, { method: 'DELETE' });

// ─── Customers ────────────────────────────────────────────────────────────────

export const getCustomers = (page: number = 1, limit: number = 20, search?: string, deleted = false) =>
  request<PaginatedResponse<Customer>>(`/customers?page=${page}&limit=${limit}${search?.trim() ? `&search=${encodeURIComponent(search.trim())}` : ''}${deleted ? '&deleted=true' : ''}`);
/** Admin-only — brings a soft-deleted customer back */
export const restoreCustomer = (id: string) =>
  request<{ restored: boolean; customer_id: string }>(`/customers/${id}/restore`, { method: 'POST' });
export const getCustomerById = (id: string) => request<Customer>(`/customers/${id}`);
export const searchCustomersByPhone = (phone: string) =>
  request<{ data: Customer[] }>(`/customers/search?phone=${encodeURIComponent(phone)}`);
/** Searches customers by partial name, phone, or email */
export const searchCustomers = (q: string) =>
  request<{ data: Customer[] }>(`/customers/search?q=${encodeURIComponent(q)}`);
export interface SourceEmployee { _id: string; name: string; role: string }
/** Staff who can be picked as "from whose contact" when a customer's source is Field */
export const getCustomerSourceEmployees = () => request<{ data: SourceEmployee[] }>('/customers/source-employees');
export const createCustomer = (data: CustomerProfileFields & { name: string; phone: string }) =>
  request<Customer>('/customers', { method: 'POST', body: JSON.stringify(data) });
export const updateCustomer = (id: string, data: CustomerProfileFields & { name?: string; relationship_manager?: string | null }) =>
  request<Customer>(`/customers/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
/** Admin-only — soft-deletes a customer record (hidden from listings, existing financial records unaffected) */
export const deleteCustomer = (id: string, reason?: string) =>
  request<{ deleted: boolean; customer_id: string }>(`/customers/${id}`, { method: 'DELETE', body: JSON.stringify({ reason }) });

// ─── WhatsApp API Helpers ─────────────────────────────────────────────────────

export type WaMessageStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
export type WaMessageDirection = 'outbound' | 'inbound';
export type WaMessageCategory = 'marketing' | 'utility' | 'authentication' | 'service';

export interface WaMessage {
  _id: string;
  customerId?: string;
  phoneNumber: string;
  message: string;
  status: WaMessageStatus;
  direction: WaMessageDirection;
  category: WaMessageCategory;
  templateName?: string;
  waMessageId?: string;
  triggerEvent?: string;
  errorMessage?: string;
  sentAt?: string;
  deliveredAt?: string;
  messageCost: number;
  createdAt: string;
}

export interface WaCostSummary {
  totalMessages: number;
  totalSent: number;
  totalFailed: number;
  totalDelivered: number;
  deliveryRate: number;
  totalCostUsd: number;
  byCategory: { category: string; count: number; costUsd: number; share: number }[];
}

export interface WaDailyCost { date: string; sent: number; failed: number; costUsd: number; }
export interface WaTemplateCost { templateName: string; count: number; costUsd: number; deliveryRate: number; }
export interface WaCustomerCost { customerId: string | null; phoneNumber: string; count: number; costUsd: number; }
export interface WaRateCard { currency: string; rates: Record<WaMessageCategory, number>; note: string; }

export const waSendToCustomer = (customerId: string, payload: {
  templateName: string; params?: string[]; category?: WaMessageCategory; triggerEvent?: string;
}) => request<{ queued: boolean; message: string }>(`/whatsapp/customer/${customerId}`, {
  method: 'POST', body: JSON.stringify(payload),
});

export const waSetOptIn = (customerId: string, optIn: boolean) =>
  request<{ customerId: string; whatsappOptIn: boolean }>(`/whatsapp/customer/${customerId}/opt-in`, {
    method: 'PATCH', body: JSON.stringify({ optIn }),
  });

export const waOptInAllCustomers = () =>
  request<{ updated: number }>('/whatsapp/customers/opt-in-all', { method: 'POST' });

export const waSendBulk = (payload: {
  customerIds: string[]; templateName: string; params?: string[]; productId?: string;
}) => request<{ queued: number; skipped: number }>('/whatsapp/bulk', {
  method: 'POST', body: JSON.stringify(payload),
});

export const waGetHistory = (customerId: string, page = 1, limit = 30) =>
  request<{ data: WaMessage[]; meta: { total: number; page: number; limit: number; total_pages: number } }>(
    `/whatsapp/history/${customerId}?page=${page}&limit=${limit}`
  );

// ─── Delivery log (Airtel IQ callbacks) ───────────────────────────────────────

export interface WaLogMessage extends Omit<WaMessage, 'customerId'> {
  customerId?: { _id: string; name?: string; phone?: string } | null;
  readAt?: string;
  errorCode?: number;
  statusUpdatedAt?: string;
  resentAt?: string;
  resendCount?: number;
}

export interface WaCallbackEvent {
  _id: string;
  waMessageId?: string;
  messageId?: string;
  status: string;
  stream?: string;
  sort?: string;
  from?: string;
  to?: string;
  errorCode?: number;
  errorTitle?: string;
  errorMessage?: string;
  errorDetails?: string;
  fbtraceId?: string;
  eventTime?: string;
  matched: boolean;
  raw?: unknown;
  createdAt: string;
}

export interface WaLogSummary {
  callbackUrl: string;
  tokenRequired: boolean;
  lastCallbackAt: string | null;
  lastCallbackStatus: string | null;
  callbacksLast24h: number;
  callbacksLast7dByStatus: Record<string, number>;
  unmatchedLast7d: number;
  messagesAwaitingConfirmation: number;
}

type WaPage = { total: number; page: number; limit: number; total_pages: number };

export const waGetLogSummary = () => request<WaLogSummary>('/whatsapp/logs/summary');

export const waGetLogMessages = (p: { status?: string; search?: string; page?: number; limit?: number; days?: number }) => {
  const qs = new URLSearchParams();
  if (p.status && p.status !== 'all') qs.set('status', p.status);
  if (p.search?.trim()) qs.set('search', p.search.trim());
  qs.set('page', String(p.page ?? 1));
  qs.set('limit', String(p.limit ?? 25));
  if (p.days) qs.set('days', String(p.days));
  return request<{ data: WaLogMessage[]; meta: WaPage & { days: number }; byStatus: Record<string, number> }>(`/whatsapp/logs/messages?${qs}`);
};

/** Re-send specific messages (ids) or everything Airtel never reported on / that failed (mode). Each message can be re-sent once. */
export const waResendMessages = (body: { ids?: string[]; mode?: 'no_callback' | 'failed'; olderThanMinutes?: number; limit?: number }) =>
  request<{ queued: number; skipped: number; message?: string }>('/whatsapp/logs/messages/resend', { method: 'POST', body: JSON.stringify(body) });

/** Re-send the sale WhatsApp + SMS for one invoice. */
export const resendSaleNotifications = (saleReference: string) =>
  request<{ sent: boolean; items: number }>(`/inventory/sale/${encodeURIComponent(saleReference)}/resend-notifications`, { method: 'POST' });

export const waGetLogCallbacks = (p: { status?: string; page?: number; limit?: number }) => {
  const qs = new URLSearchParams();
  if (p.status && p.status !== 'all') qs.set('status', p.status);
  qs.set('page', String(p.page ?? 1));
  qs.set('limit', String(p.limit ?? 25));
  return request<{ data: WaCallbackEvent[]; meta: WaPage }>(`/whatsapp/logs/callbacks?${qs}`);
};

export const waGetCostSummary = (startDate?: string, endDate?: string) => {
  const qs = new URLSearchParams();
  if (startDate) qs.append('startDate', startDate);
  if (endDate) qs.append('endDate', endDate);
  return request<WaCostSummary>(`/whatsapp/analytics/costs${qs.toString() ? '?' + qs.toString() : ''}`);
};

export const waGetDailyTrend = (days = 30) =>
  request<WaDailyCost[]>(`/whatsapp/analytics/costs/trend?days=${days}`);

export const waGetCostByTemplate = () =>
  request<WaTemplateCost[]>('/whatsapp/analytics/costs/by-template');

export const waGetTopCustomers = (limit = 10) =>
  request<WaCustomerCost[]>(`/whatsapp/analytics/costs/top-customers?limit=${limit}`);

export const waGetRateCard = () =>
  request<WaRateCard>('/whatsapp/analytics/rates');

// ─── WhatsApp Template API ────────────────────────────────────────────────────

export type WaTemplateStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'DISABLED' | 'PAUSED' | 'IN_APPEAL';
export type WaTemplateCategory = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';

export interface WaTemplateComponent {
  type: 'HEADER' | 'BODY' | 'FOOTER' | 'BUTTONS';
  format?: string;
  text?: string;
  buttons?: { type: string; text: string; url?: string; phone_number?: string }[];
}

export interface WaTemplate {
  _id: string;
  name: string;
  category: WaTemplateCategory;
  language: string;
  components: WaTemplateComponent[];
  status: WaTemplateStatus;
  metaTemplateId?: string;
  rejectionReason?: string;
  lastSyncedAt?: string;
  submittedAt?: string;
  submittedToMeta: boolean;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export const waListTemplates = (status?: WaTemplateStatus) => {
  const qs = status ? `?status=${status}` : '';
  return request<WaTemplate[]>(`/whatsapp/templates${qs}`);
};

export const waGetTemplate = (id: string) => request<WaTemplate>(`/whatsapp/templates/${id}`);

export const waCreateTemplate = (payload: {
  name: string;
  category: WaTemplateCategory;
  language?: string;
  components: WaTemplateComponent[];
  adminNotes?: string;
  submitToMeta?: boolean;
}) => request<WaTemplate>('/whatsapp/templates', { method: 'POST', body: JSON.stringify(payload) });

export const waUpdateTemplate = (id: string, payload: { adminNotes?: string; components?: WaTemplateComponent[] }) =>
  request<WaTemplate>(`/whatsapp/templates/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });

export const waSyncTemplate = (id: string) =>
  request<WaTemplate>(`/whatsapp/templates/${id}/sync`, { method: 'POST' });

export const waSubmitTemplate = (id: string) =>
  request<WaTemplate>(`/whatsapp/templates/${id}/submit`, { method: 'POST' });

export const waSyncAllTemplates = () =>
  request<{ synced: number }>('/whatsapp/templates/sync-all', { method: 'POST' });

export const waDeleteTemplate = (id: string) =>
  request<{ deleted: boolean }>(`/whatsapp/templates/${id}`, { method: 'DELETE' });

export const waTemplateStats = () =>
  request<{ status: string; count: number }[]>('/whatsapp/templates/stats');

// ─── WhatsApp Template Patch: variableMapping ─────────────────────────────────
// Re-export updated WaTemplate type (replace via module augmentation)
export interface WaTemplateButton {
  type: 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER' | 'COPY_CODE' | 'CATALOG';
  text: string;
  url?: string;
  phone_number?: string;
  example?: string;
}
export interface WaTemplateComponentV2 {
  type: 'HEADER' | 'BODY' | 'FOOTER' | 'BUTTONS';
  format?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'LOCATION';
  text?: string;
  mediaUrl?: string;
  filename?: string;
  buttons?: WaTemplateButton[];
}
export interface WaTemplateV2 {
  _id: string;
  name: string;
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
  language: string;
  components: WaTemplateComponentV2[];
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'DISABLED' | 'PAUSED' | 'IN_APPEAL';
  metaTemplateId?: string;
  rejectionReason?: string;
  lastSyncedAt?: string;
  submittedAt?: string;
  submittedToMeta: boolean;
  adminNotes?: string;
  variableMapping: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export const waListTemplatesV2 = (status?: string) => {
  const qs = status ? `?status=${status}` : '';
  return request<WaTemplateV2[]>(`/whatsapp/templates${qs}`);
};

export const waCreateTemplateV2 = (payload: {
  name: string;
  category: string;
  language?: string;
  components: WaTemplateComponentV2[];
  adminNotes?: string;
  submitToMeta?: boolean;
  variableMapping?: Record<string, string>;
  sampleBodyValues?: string[];
}) => request<WaTemplateV2>('/whatsapp/templates', { method: 'POST', body: JSON.stringify(payload) });

export interface Feedback {
  _id: string;
  channel?: 'in-store' | 'online';
  storeCode?: string;
  title?: string;
  gender?: string;
  name?: string;
  mobile?: string;
  email?: string;
  dob?: string;
  country?: string;
  state?: string;
  district?: string;
  address?: string;
  type: 'conversion' | 'non-conversion';
  overallExperience?: string;
  staffHelpfulness?: string;
  visitAgain?: string;
  recommend?: string;
  notPurchaseReason?: string;
  notPurchaseReasonOther?: string;
  categoryLookingFor?: string;
  categoryLookingForOther?: string;
  typeLookingFor?: string;
  typeLookingForOther?: string;
  priceBand?: string;
  weightBand?: string;
  createdAt: string;
}

export async function createFeedback(data: any | any[]) {
  const res = await fetch(`${API_BASE}/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message || 'Failed to submit feedback');
  }
  return res.json();
}

export async function getFeedbacks(params?: { page?: number; limit?: number }) {
  const q = new URLSearchParams();
  if (params?.page) q.set('page', String(params.page));
  if (params?.limit) q.set('limit', String(params.limit));
  return request<{ data: Feedback[]; meta: { total: number; page: number; limit: number; total_pages: number } }>(`/feedback?${q.toString()}`);
}

export async function deleteFeedback(id: string) {
  return request<void>(`/feedback/${id}`, { method: 'DELETE' });
}

// ─────────────────────────────────────────────────────────────────────────────
// Gold Investment Plans & Subscriptions
// ─────────────────────────────────────────────────────────────────────────────

export interface InvestmentPlan {
  _id: string;
  name: string;
  description?: string;
  /** 'hold_my_gold' plans are open-ended and staff-collected in-store — no Razorpay mandate at all */
  planType?: 'standard' | 'hold_my_gold';
  /** Default monthly amount — the customer can invest more (see minMonthlyAmount for the floor) */
  monthlyAmount: number;
  /** Absent/null for Hold My Gold plans (open-ended, no fixed maturity) */
  durationMonths?: number | null;
  interestRate: number;
  /** Cash benefit %, paid on top of the investment amount redeemed at purchase — Option 1 only */
  cashBenefitPercent: number;
  /** % off making charges on the eligible gold-weight portion at redemption — Option 2 only; defaults to 100 (full waiver) when unset */
  makingChargeDiscountPercent?: number;
  isActive: boolean;
  razorpayPlanId?: string;
  /** Floor for a customer's custom monthly amount on this plan — defaults to monthlyAmount when unset */
  minMonthlyAmount?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentLedgerEntry {
  month: number;
  amount: number;
  date: string;
  type: 'autopay' | 'cash' | 'whatsapp_link' | 'emi' | 'online';
  razorpayPaymentId?: string;
  staffId?: string;
  note?: string;
  goldRateAtPayment?: number;
  gramsCredited?: number;
}

export interface GoldSubscription {
  _id: string;
  plan: InvestmentPlan;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  razorpaySubscriptionId: string;
  razorpayCustomerId?: string;
  /** Customer's own chosen monthly amount, if they didn't use the plan's default */
  customMonthlyAmount?: number | null;
  /** True when any custom term below overrides the plan's defaults (set at in-store enrollment) */
  isCustomPlan?: boolean;
  /** Per-subscription override of plan.interestRate, set only at in-store enrollment */
  customInterestRate?: number | null;
  /** Per-subscription override of plan.durationMonths, set only at in-store enrollment */
  customDurationMonths?: number | null;
  /** Per-subscription override of plan.cashBenefitPercent, set only at in-store enrollment */
  customCashBenefitPercent?: number | null;
  /** Per-subscription override of plan.makingChargeDiscountPercent, set only at in-store enrollment */
  customMakingChargeDiscountPercent?: number | null;
  /** Copied from plan.planType at enroll time — different redemption rules apply */
  planCategory?: 'standard' | 'hold_my_gold';
  /** Admin-granted, per subscription — only meaningful when planCategory is 'hold_my_gold' */
  makingChargeWaiverEnabled?: boolean;
  status: 'active' | 'cancelled' | 'completed' | 'halted' | 'pending';
  amountAccumulated: number;
  interestAccumulated: number;
  startedAt?: string;
  endedAt?: string;
  maturesAt?: string;
  redeemed: boolean;
  redemptionDate?: string;
  amountRedeemed: number;
  goldGramsAccumulated: number;
  redemptionHistory: {
    amount: number;
    date: string;
    saleReference?: string;
    note?: string;
    staffId?: string;
    redemptionType?: RedemptionType;
    goldRateAtRedemption?: number;
    cashBenefitAmount?: number;
    eligibleGoldGramsUsed?: number;
    jewelryGoldWeightGrams?: number;
    makingChargeDiscountPercent?: number;
    waivedMakingCharges?: number;
    remainingMakingCharges?: number;
    gstAmount?: number;
    finalPayableAmount?: number;
  }[];
  paymentLedger: PaymentLedgerEntry[];
  installmentsPaid: number;
  adminNotes?: string;
  interestStopped: boolean;
  requiresManualPayment: boolean;
  whatsappRemindersCount: number;
  manualPaymentLink?: string;
  bonusInterest?: number;
  interestAdjustments?: {
    amount: number;
    date: string;
    note?: string;
    staffId?: string;
  }[];
  /** Set while autopay is paused because a cash payment already covered the current cycle */
  pausedForCashMonth?: number | null;
  /** When the scheduler will auto-resume autopay after a cash-covered pause */
  autopayResumeAt?: string | null;
  replacedBy?: string | null;
  previousSubscriptionId?: string | null;
  createdAt: string;
}

export interface GoldStats {
  total: number;
  active: number;
  cancelled: number;
  completed: number;
  halted: number;
  manualPending: number;
  totalAccumulated: number;
  totalInterest: number;
  holdMyGoldActiveCount?: number;
  holdMyGoldGoldGramsAccumulated?: number;
}

// Plans
export async function getInvestmentPlans(): Promise<InvestmentPlan[]> {
  return request<InvestmentPlan[]>('/gold-investment/plans');
}

export async function createInvestmentPlan(data: Partial<InvestmentPlan>): Promise<InvestmentPlan> {
  return request<InvestmentPlan>('/gold-investment/plans', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateInvestmentPlan(id: string, data: Partial<InvestmentPlan>): Promise<InvestmentPlan> {
  return request<InvestmentPlan>(`/gold-investment/plans/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

export async function deleteInvestmentPlan(id: string): Promise<void> {
  return request<void>(`/gold-investment/plans/${id}`, { method: 'DELETE' });
}

// Subscriptions
export async function getSubscriptions(params?: { status?: string; planId?: string; phone?: string; email?: string }): Promise<GoldSubscription[]> {
  const q = new URLSearchParams();
  if (params?.status) q.set('status', params.status);
  if (params?.planId) q.set('planId', params.planId);
  if (params?.phone) q.set('phone', params.phone);
  if (params?.email) q.set('email', params.email);
  return request<GoldSubscription[]>(`/gold-investment/subscriptions?${q.toString()}`);
}

export async function createSubscription(data: { planId: string; customerName: string; customerEmail?: string; customerPhone?: string; customMonthlyAmount?: number }): Promise<{ subscription: GoldSubscription; shortUrl: string }> {
  return request<{ subscription: GoldSubscription; shortUrl: string }>('/gold-investment/subscriptions', { method: 'POST', body: JSON.stringify(data) });
}

/** Enrolls a customer in-store — active immediately, no Razorpay mandate. Mark payments via markGoldCashPayment thereafter. */
export async function enrollSubscription(data: {
  planId: string; customerName: string; customerEmail?: string; customerPhone?: string;
  customMonthlyAmount?: number;
  /** Custom term overrides for this enrollment only — leave unset to use the plan's defaults */
  customInterestRate?: number; customDurationMonths?: number; customCashBenefitPercent?: number; customMakingChargeDiscountPercent?: number;
  /** Enrollment start date (YYYY-MM-DD) — may be in the past to add existing customers. Defaults to today. */
  startDate?: string;
}): Promise<GoldSubscription> {
  return request<GoldSubscription>('/gold-investment/subscriptions/enroll', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateSubscription(id: string, data: { adminNotes?: string; redeemed?: boolean; makingChargeWaiverEnabled?: boolean }): Promise<GoldSubscription> {
  return request<GoldSubscription>(`/gold-investment/subscriptions/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

export async function redeemSubscription(id: string, data: { amount: number; saleReference?: string; note?: string }): Promise<GoldSubscription> {
  return request<GoldSubscription>(`/gold-investment/subscriptions/${id}/redeem`, { method: 'POST', body: JSON.stringify(data) });
}

export async function markGoldCashPayment(id: string, data: { month: number; amount?: number; staffId?: string; note?: string; paymentDate?: string; goldRate?: number }): Promise<GoldSubscription> {
  return request<GoldSubscription>(`/gold-investment/subscriptions/${id}/mark-payment`, { method: 'POST', body: JSON.stringify(data) });
}

/** Closes/cancels an enrollment — stops autopay and interest; balance and history are kept. */
export async function closeGoldSubscription(id: string, reason?: string): Promise<GoldSubscription> {
  return request<GoldSubscription>(`/gold-investment/subscriptions/${id}/close`, { method: 'POST', body: JSON.stringify({ reason }) });
}

/** Restarts a cancelled/halted subscription — resumes the mandate directly if Razorpay allows it, otherwise issues a fresh one and messages the customer a new authorization link. */
export async function restartGoldSubscription(id: string): Promise<{ mode: 'resumed' | 'new_mandate'; subscription: GoldSubscription }> {
  return request<{ mode: 'resumed' | 'new_mandate'; subscription: GoldSubscription }>(`/gold-investment/subscriptions/${id}/restart`, { method: 'POST' });
}

/** Admin-only: manually credit bonus interest onto a subscription's balance */
export async function addInterestToSubscription(id: string, data: { amount: number; note?: string; staffId?: string }): Promise<GoldSubscription> {
  return request<GoldSubscription>(`/gold-investment/subscriptions/${id}/add-interest`, { method: 'POST', body: JSON.stringify(data) });
}

// Sales-submitted payments awaiting admin/manager approval
export interface PendingInvestmentPayment {
  subscriptionId: string;
  entryId: string;
  customerName: string;
  customerPhone?: string;
  planName?: string;
  month: number;
  /** Only set for Hold My Gold — the amount the rep actually collected, since there's no fixed installment */
  amount?: number;
  note?: string;
  submittedByName: string;
  submittedAt: string;
}

export async function getPendingInvestmentPayments(): Promise<PendingInvestmentPayment[]> {
  return request<PendingInvestmentPayment[]>('/gold-investment/subscriptions/pending-payments');
}

export async function reviewInvestmentPayment(
  subscriptionId: string,
  entryId: string,
  data: { action: 'approve' | 'reject'; rejectionReason?: string },
): Promise<GoldSubscription> {
  return request<GoldSubscription>(`/gold-investment/subscriptions/${subscriptionId}/pending-payments/${entryId}/review`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function sendGoldReminder(id: string): Promise<{ sent: boolean; message: string }> {
  return request<{ sent: boolean; message: string }>(`/gold-investment/subscriptions/${id}/send-reminder`, { method: 'POST' });
}

// Stats
export async function getGoldStats(): Promise<GoldStats> {
  return request<GoldStats>('/gold-investment/stats');
}

// ─── Item Attendance ────────────────────────────────────────────

export interface ItemAttendanceRecord {
  _id: string;
  item_id: any;
  branch_id: string;
  scanned_by: any;
  date: string;
  createdAt: string;
}

export interface ItemAttendanceDailyStats {
  date: string;
  total_active_items: number;
  present_count: number;
  missing_count: number;
  present_items: ItemAttendanceRecord[];
  missing_items: any[];
}

export const getItemAttendanceDailyStats = (branchId: string, dateStr?: string) =>
  request<ItemAttendanceDailyStats>(
    `/item-attendance/daily-stats?branch_id=${branchId}${dateStr ? `&date=${dateStr}` : ''}`
  );

export interface AttendanceTrendPoint {
  date: string;
  present: number;
  missing: number;
  total: number;
}

export const getAttendanceTrends = (branchId: string, days = 14) =>
  request<AttendanceTrendPoint[]>(
    `/item-attendance/trends?branch_id=${branchId}&days=${days}`
  );

// ─── HR: Leave Requests ───────────────────────────────────────────────────────

export interface LeaveRequest {
  _id: string;
  manager_id: any;
  branch_id: any;
  leave_type: 'sick' | 'casual' | 'earned' | 'other';
  from_date: string;
  to_date: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note?: string;
  reviewed_at?: string;
  reviewed_by?: any;
  createdAt: string;
}

export const getAllLeaves = (params?: { status?: string; branch_id?: string; limit?: number }) => {
  const qs = params ? '?' + new URLSearchParams(Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])
  )).toString() : '';
  return request<LeaveRequest[]>(`/hr/leaves${qs}`);
};

export const reviewLeave = (id: string, status: string, admin_note?: string) =>
  request<LeaveRequest>(`/hr/leaves/${id}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ status, admin_note }),
  });

export const getMyLeaves = () => request<LeaveRequest[]>('/hr/leaves/mine');

export const createLeaveRequest = (data: {
  leave_type: string;
  from_date: string;
  to_date: string;
  reason: string;
  branch_id?: string;
}) => request<LeaveRequest>('/hr/leaves', { method: 'POST', body: JSON.stringify(data) });

// ─── HR: Leave policy & balances ──────────────────────────────────────────────

export type LeaveTypeKey = 'sick' | 'casual' | 'earned' | 'other';
export type LeaveAllowances = Partial<Record<LeaveTypeKey, number | null>>;

export interface LeaveBalanceRow {
  type: LeaveTypeKey;
  /** null = unlimited / not tracked */
  allowed: number | null;
  taken: number;
  pending: number;
  remaining: number | null;
  overridden: boolean;
}
export interface LeaveBalance { year: number; policy_configured: boolean; balances: LeaveBalanceRow[] }
export interface LeavePolicy { year: number; configured: boolean; allowances: LeaveAllowances }
export interface StaffLeaveBalances {
  year: number;
  policy: LeavePolicy;
  rows: { user: { _id: string; name: string; email: string; role: string; branch?: string }; balances: LeaveBalanceRow[] }[];
}

export const getLeavePolicy = (year: number) => request<LeavePolicy>(`/hr/leave-policy?year=${year}`);
export const setLeavePolicy = (year: number, allowances: LeaveAllowances) =>
  request<LeavePolicy>('/hr/leave-policy', { method: 'PUT', body: JSON.stringify({ year, allowances }) });
export const copyLeavePolicy = (from_year: number, to_year: number) =>
  request<LeavePolicy>('/hr/leave-policy/copy', { method: 'POST', body: JSON.stringify({ from_year, to_year }) });
export const getMyLeaveBalance = (year: number) => request<LeaveBalance>(`/hr/leave-balance/mine?year=${year}`);
export const getAllLeaveBalances = (year: number) => request<StaffLeaveBalances>(`/hr/leave-balances?year=${year}`);
export const setLeaveEntitlement = (userId: string, year: number, allowances: LeaveAllowances) =>
  request<LeaveBalance>(`/hr/leave-balances/${userId}`, { method: 'PUT', body: JSON.stringify({ year, allowances }) });

// ─── HR: Reimbursements ────────────────────────────────────────────────────────

export interface ReimbursementRequest {
  _id: string;
  manager_id: any;
  branch_id: any;
  category: 'travel' | 'food' | 'supplies' | 'maintenance' | 'other';
  amount: number;
  description: string;
  receipt_url?: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note?: string;
  reviewed_at?: string;
  reviewed_by?: any;
  createdAt: string;
}

export const getAllReimbursements = (params?: { status?: string; branch_id?: string; limit?: number }) => {
  const qs = params ? '?' + new URLSearchParams(Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])
  )).toString() : '';
  return request<ReimbursementRequest[]>(`/hr/reimbursements${qs}`);
};

export const reviewReimbursement = (id: string, status: string, admin_note?: string) =>
  request<ReimbursementRequest>(`/hr/reimbursements/${id}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ status, admin_note }),
  });

export const getMyReimbursements = () => request<ReimbursementRequest[]>('/hr/reimbursements/mine');

export const createReimbursementRequest = (data: {
  category: string;
  amount: number;
  description: string;
  branch_id?: string;
  receipt_url: string;
}) => request<ReimbursementRequest>('/hr/reimbursements', { method: 'POST', body: JSON.stringify(data) });

/** Uploads a reimbursement receipt / bill (image or PDF, max 10 MB). Every claim must carry one. */
export const uploadReimbursementReceipt = async (file: File): Promise<{ url: string }> => {
  const formData = new FormData();
  formData.append('file', file);
  const token = getToken();
  const res = await fetch(`${API_BASE}/uploads/reimbursement-receipts`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || 'Failed to upload receipt');
  }
  return res.json();
};

// Fetch leaves for a specific user (admin view)
export const getUserLeaves = (userId: string) =>
  getAllLeaves({ limit: 100 }).then((leaves) =>
    leaves.filter((l) => {
      const id = typeof l.manager_id === 'object' ? l.manager_id?._id : l.manager_id;
      return id === userId;
    })
  );

// Admin creates a reimbursement on behalf of an employee
export const adminCreateReimbursement = (
  employeeId: string,
  data: { category: string; amount: number; description: string; branch_id?: string; auto_approve?: boolean; receipt_url: string },
) => request<ReimbursementRequest>(`/hr/reimbursements/for/${employeeId}`, {
  method: 'POST',
  body: JSON.stringify(data),
});

// Fetch reimbursements for a specific user (admin view)
export const getUserReimbursements = (userId: string) =>
  getAllReimbursements({ limit: 100 }).then((items) =>
    items.filter((r) => {
      const id = typeof r.manager_id === 'object' ? r.manager_id?._id : r.manager_id;
      return id === userId;
    })
  );

export const getHrSummary = () =>
  request<{ pendingLeaves: number; pendingReimbursements: number; totalApprovedReimbursementAmount: number }>('/hr/summary');

// ─── Sales Team ─────────────────────────────────────────────────────────────

export interface SaleEnquiry {
  _id: string;
  sales_agent_id: { _id: string; name: string; email: string } | string;
  customer_id: { _id: string; name: string; phone: string; email?: string } | string;
  type: 'item_sale' | 'investment' | 'pre_booking';
  description: string;
  amount: number;
  reference: string;
  mode?: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string;
  reviewed_by?: { _id: string; name: string } | string | null;
  reviewed_at?: string | null;
  commission_amount: number;
  createdAt: string;
}

export interface SalesCommissionSummary {
  sales_agent_id: string;
  name: string;
  email: string;
  pending_enquiries: number;
  approved_enquiries: number;
  commission_total: number;
}

export const getSalesEnquiries = (params?: { status?: string; sales_agent_id?: string }) => {
  const qs = params
    ? '?' + Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&')
    : '';
  return request<SaleEnquiry[]>(`/sales/enquiries${qs}`);
};

export const reviewSalesEnquiry = (id: string, status: 'approved' | 'rejected', admin_note?: string, payment?: {
  payment_mode?: string;
  payment_splits?: Array<{ mode: string; amount: number; reference?: string }>;
  investment_redeemed?: number;
  investment_sub_id?: string;
  advance_redeemed?: number;
  advance_id?: string;
}) =>
  request<SaleEnquiry>(`/sales/enquiries/${id}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ status, admin_note, ...payment }),
  });

export const getSalesCommissionSummary = () =>
  request<SalesCommissionSummary[]>('/sales/commissions/summary');

export const getSalesReps = () => getUsers('sales', 1, 500);

// ─── Attendance by Branch (for admin analytics) ────────────────────────────────

export const getAttendanceByBranch = (branchId: string, dateStr?: string) =>
  request<Attendance[]>(
    `/attendance/daily?date=${dateStr || new Date().toISOString().split('T')[0]}`
  ).then((records) =>
    records.filter(a => {
      const u = typeof a.user_id === 'object' ? a.user_id as any : null;
      if (!u) return false;
      const uBranch = typeof u.branch === 'object' ? u.branch?._id : u.branch;
      return uBranch === branchId;
    })
  );

// ─── Notifications (Admin) ────────────────────────────────────────────────────

export interface SentNotification {
  _id: string;
  title: string;
  body: string;
  type: string;
  target: string;
  recipients: number;
  delivered: number;
  branch_id?: string | null;
  createdAt: string;
}

export interface PushTokenRecord {
  _id: string;
  user_id: { _id: string; name: string; email: string; role: string } | string;
  token: string;
  role: string;
  branch_id: { _id: string; name: string; code: string } | null;
  createdAt: string;
}

export const getNotificationHistory = (limit = 100) =>
  request<SentNotification[]>(`/notifications/sent?limit=${limit}`);

export const getRegisteredTokens = () =>
  request<PushTokenRecord[]>('/notifications/tokens');

export const sendTestNotification = (userId: string, title: string, body: string, type = 'test') =>
  request<{ success: boolean }>('/notifications/send-test', {
    method: 'POST',
    body: JSON.stringify({ userId, title, body, type }),
  });

export const broadcastToManagers = (title: string, body: string, type = 'test') =>
  request<{ success: boolean }>('/notifications/broadcast-managers', {
    method: 'POST',
    body: JSON.stringify({ title, body, type }),
  });

// ─── Email ────────────────────────────────────────────────────────────────────

export interface EmailLog {
  _id: string;
  to: string;
  to_name: string;
  subject: string;
  html: string;
  status: 'sent' | 'failed' | 'pending';
  error?: string;
  mailgun_id?: string;
  trigger: 'sale_completed' | 'sale_returned' | 'sale_reserved' | 'manual';
  sale_reference?: string;
  item_id?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailStats { sent: number; failed: number; pending: number; total: number; }
export interface EmailStatus { configured: boolean; from_name: string; from_email: string; }

export const getEmailLogs = (page = 1, limit = 30, trigger?: string, status?: string) => {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (trigger) qs.set('trigger', trigger);
  if (status) qs.set('status', status);
  return request<{ data: EmailLog[]; total: number; page: number; total_pages: number }>(`/email/logs?${qs}`);
};

export const getEmailStats = () => request<EmailStats>('/email/stats');

export const getEmailStatus = () => request<EmailStatus>('/email/status');

export const sendEmail = (data: { to: string; to_name: string; subject: string; body: string }) =>
  request<{ success: boolean; id?: string; error?: string }>('/email/send', {
    method: 'POST',
    body: JSON.stringify(data),
  });

export const sendTestEmail = (to: string) =>
  request<{ success: boolean; id?: string; error?: string }>('/email/test', {
    method: 'POST',
    body: JSON.stringify({ to }),
  });

// ─── Email Templates ──────────────────────────────────────────────────────────

export interface EmailTemplate {
  _id: string;
  name: string;
  type: 'sale_completed' | 'sale_returned' | 'sale_reserved' | 'feedback' | 'custom';
  subject: string;
  html_body: string;
  variables: string[];
  is_active: boolean;
  description: string;
  template_config: Record<string, any> | null;
  createdAt: string;
  updatedAt: string;
}

export const listEmailTemplates = (type?: string) => {
  const qs = type ? `?type=${type}` : '';
  return request<EmailTemplate[]>(`/email/templates${qs}`);
};
export const getEmailTemplate = (id: string) => request<EmailTemplate>(`/email/templates/${id}`);
export const createEmailTemplate = (data: Partial<EmailTemplate>) =>
  request<EmailTemplate>('/email/templates', { method: 'POST', body: JSON.stringify(data) });
export const updateEmailTemplate = (id: string, data: Partial<EmailTemplate>) =>
  request<EmailTemplate>(`/email/templates/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deleteEmailTemplate = (id: string) =>
  request<{ deleted: boolean }>(`/email/templates/${id}`, { method: 'DELETE' });
export const activateEmailTemplate = (id: string) =>
  request<EmailTemplate>(`/email/templates/${id}/activate`, { method: 'POST' });

// ─── Holidays ─────────────────────────────────────────────────────────────────

export interface Holiday {
  _id: string;
  name: string;
  /** "MM-DD" for yearly recurring, "YYYY-MM-DD" for one-time */
  date: string;
  is_yearly: boolean;
  description?: string;
  color?: string;
  createdAt: string;
}

export const getHolidays = (year?: number) =>
  request<Holiday[]>(`/holidays${year ? `?year=${year}` : ''}`);

export const createHoliday = (data: Omit<Holiday, '_id' | 'createdAt'>) =>
  request<Holiday>('/holidays', { method: 'POST', body: JSON.stringify(data) });

export const deleteHoliday = (id: string) =>
  request<{ deleted: boolean }>(`/holidays/${id}`, { method: 'DELETE' });

// ─── Old Gold ──────────────────────────────────────────────────────────────────

export type OGStatus =
  | 'draft' | 'submitted' | 'approved' | 'rejected'
  | 'melting_authorized' | 'settled' | 'reversed';

export type OGClientRequirement =
  | 'cash_payout' | 'exchange' | 'partial_exchange' | 'store_credit' | '';

export interface OGStone {
  stone_type: string;
  description: string;
  count: number;
  weight: number;
  weight_unit: string;
  quality: string;
  estimated_value: number;
  override_value: number | null;
}

export interface OGLineItem {
  /** Photos of the item as received — at least one is required */
  images?: string[];
  description: string;
  weight_grams: number;
  purity: string;
  estimated_value: number;
  override_value: number | null;
  stones: OGStone[];
  stones_value: number;
}

export interface OldGoldTransaction {
  _id: string;
  transaction_number: string;
  customer_id: string | { _id: string; name: string; phone?: string };
  branch_id: string | { _id: string; name: string };
  items: OGLineItem[];
  total_weight_grams: number;
  total_value: number;
  status: OGStatus;
  notes: string;
  rejection_reason: string;
  melting_notes: string;
  settlement_amount: number | null;
  settlement_method: string;
  /** What the customer wants in return */
  client_requirement: OGClientRequirement;
  client_requirement_notes: string;
  exchange_metal_preference: string;
  exchange_purity_preference: string;
  exchange_budget: number | null;
  exchange_item_description: string;
  created_by: string | { _id: string; name: string; role: string };
  submitted_by?: string | { _id: string; name: string } | null;
  approved_by?: string | { _id: string; name: string } | null;
  rejected_by?: string | { _id: string; name: string } | null;
  melt_authorized_by?: string | { _id: string; name: string } | null;
  settled_by?: string | { _id: string; name: string } | null;
  reversed_by?: string | { _id: string; name: string } | null;
  submitted_at?: string | null;
  approved_at?: string | null;
  rejected_at?: string | null;
  melt_authorized_at?: string | null;
  settled_at?: string | null;
  reversed_at?: string | null;
  /** URL of the last system-generated buy-back declaration form PDF */
  form_url?: string;
  form_generated_at?: string | null;
  /** URL of the admin-uploaded scan of the physically signed form */
  signed_form_url?: string;
  signed_form_uploaded_by?: string | { _id: string; name: string } | null;
  signed_form_uploaded_at?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const getOldGoldTransactions = () =>
  request<OldGoldTransaction[]>('/old-gold');

export const getOldGoldTransaction = (id: string) =>
  request<OldGoldTransaction>(`/old-gold/${id}`);

export const createOldGoldTransaction = (data: {
  customer_id: string;
  branch_id?: string;
  items: Array<Omit<OGLineItem, 'override_value'> & { stones?: Array<Omit<OGStone, 'override_value'>> }>;
  notes?: string;
  client_requirement?: OGClientRequirement;
  client_requirement_notes?: string;
  exchange_metal_preference?: string;
  exchange_purity_preference?: string;
  exchange_budget?: number;
  exchange_item_description?: string;
}) => request<OldGoldTransaction>('/old-gold', { method: 'POST', body: JSON.stringify(data) });

export const editOldGoldTransaction = (id: string, data: { items?: OGLineItem[]; notes?: string }) =>
  request<OldGoldTransaction>(`/old-gold/${id}`, { method: 'PATCH', body: JSON.stringify(data) });

export const submitOldGoldTransaction = (id: string) =>
  request<OldGoldTransaction>(`/old-gold/${id}/submit`, { method: 'POST' });

export const approveOldGoldTransaction = (id: string) =>
  request<OldGoldTransaction>(`/old-gold/${id}/approve`, { method: 'POST' });

export const rejectOldGoldTransaction = (id: string, reason: string) =>
  request<OldGoldTransaction>(`/old-gold/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });

export const authorizeMeltOldGold = (id: string, notes?: string) =>
  request<OldGoldTransaction>(`/old-gold/${id}/authorize-melt`, { method: 'POST', body: JSON.stringify({ notes }) });

export const settleOldGoldTransaction = (id: string, data: { settlement_amount: number; settlement_method: string }) =>
  request<OldGoldTransaction>(`/old-gold/${id}/settle`, { method: 'POST', body: JSON.stringify(data) });

export const reverseOldGoldTransaction = (id: string) =>
  request<OldGoldTransaction>(`/old-gold/${id}/reverse`, { method: 'POST' });

/** Generates (or regenerates) the printable Old Gold Sale Declaration Form for a transaction. */
export const generateOldGoldForm = (id: string) =>
  request<{ url: string }>(`/old-gold/${id}/generate-form`, { method: 'POST' });

/** Uploads a scan of the physically signed buy-back form (image or PDF, max 10 MB). */
export const uploadOldGoldSignedForm = async (id: string, file: File): Promise<OldGoldTransaction> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/old-gold/${id}/signed-form`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any).message || 'Signed form upload failed');
  }
  return res.json();
};

// ── Gold Loan ────────────────────────────────────────────────────────────────

export type GLStatus = 'draft' | 'submitted' | 'rejected' | 'active' | 'closed';
export type GLComputedStatus = GLStatus | 'overdue';

export interface GLStone {
  stone_type: string;
  description: string;
  count: number;
  weight: number;
  weight_unit: string;
  quality: string;
  estimated_value: number;
}

export interface GLItem {
  /** Photos of the pledged item — at least one is required */
  images?: string[];
  description: string;
  weight_grams: number;
  purity: string;
  gold_rate_per_gram: number;
  estimated_value: number;
  stones: GLStone[];
  stones_value: number;
}

export interface GLEmiEntry {
  month: number;
  due_date: string;
  expected_amount: number;
  status: 'paid' | 'missed';
  paid_date: string | null;
  paid_amount: number | null;
  mode: string;
  marked_by: string | { _id: string; name: string; role: string };
  marked_at: string;
  note: string;
}

export interface GoldLoan {
  _id: string;
  loan_number: string;
  customer_id: string | { _id: string; name: string; phone?: string };
  customer_name: string;
  customer_phone: string;
  branch_id: string | { _id: string; name: string };
  items: GLItem[];
  total_weight_grams: number;
  total_pledged_value: number;
  loan_amount: number;
  interest_rate_monthly: number;
  tenure_months: number;
  status: GLStatus;
  computed_status: GLComputedStatus;
  emiLedger: GLEmiEntry[];
  notes: string;
  rejection_reason: string;
  created_by: string | { _id: string; name: string; role: string };
  submitted_by?: string | { _id: string; name: string } | null;
  approved_by?: string | { _id: string; name: string } | null;
  rejected_by?: string | { _id: string; name: string } | null;
  closed_by?: string | { _id: string; name: string } | null;
  submitted_at?: string | null;
  approved_at?: string | null;
  rejected_at?: string | null;
  disbursed_at?: string | null;
  closed_at?: string | null;
  principal_repaid_amount: number | null;
  final_interest_amount: number | null;
  closure_notes: string;
  form_url?: string;
  form_generated_at?: string | null;
  signed_form_url?: string;
  signed_form_uploaded_by?: string | { _id: string; name: string } | null;
  signed_form_uploaded_at?: string | null;
  closure_certificate_url?: string;
  closure_certificate_generated_at?: string | null;
  signed_closure_certificate_url?: string;
  signed_closure_certificate_uploaded_by?: string | { _id: string; name: string } | null;
  signed_closure_certificate_uploaded_at?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const getGoldLoans = () => request<GoldLoan[]>('/gold-loan');

export const getGoldLoan = (id: string) => request<GoldLoan>(`/gold-loan/${id}`);

export const getGoldLoansByCustomer = (customerId: string) =>
  request<GoldLoan[]>(`/gold-loan/customer/${customerId}`);

type GLDraftItemInput = Pick<GLItem, 'description' | 'weight_grams' | 'purity'> & {
  images?: string[];
  estimated_value?: number;
  stones?: Array<Pick<GLStone, 'stone_type' | 'description' | 'count' | 'weight' | 'weight_unit' | 'quality'> & { estimated_value?: number }>;
};

export const createGoldLoan = (data: {
  customer_id: string;
  branch_id?: string;
  items: GLDraftItemInput[];
  loan_amount: number;
  interest_rate_monthly: number;
  tenure_months: number;
  notes?: string;
}) => request<GoldLoan>('/gold-loan', { method: 'POST', body: JSON.stringify(data) });

export const editGoldLoan = (id: string, data: Partial<{
  items: GLDraftItemInput[];
  loan_amount: number;
  interest_rate_monthly: number;
  tenure_months: number;
  notes: string;
}>) => request<GoldLoan>(`/gold-loan/${id}`, { method: 'PATCH', body: JSON.stringify(data) });

export const submitGoldLoan = (id: string) =>
  request<GoldLoan>(`/gold-loan/${id}/submit`, { method: 'POST' });

export const approveGoldLoan = (id: string) =>
  request<GoldLoan>(`/gold-loan/${id}/approve`, { method: 'POST' });

export const rejectGoldLoan = (id: string, reason: string) =>
  request<GoldLoan>(`/gold-loan/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });

export const markGoldLoanEmi = (id: string, data: {
  month: number;
  status: 'paid' | 'missed';
  paid_amount?: number;
  mode?: string;
  note?: string;
}) => request<GoldLoan>(`/gold-loan/${id}/mark-emi`, { method: 'POST', body: JSON.stringify(data) });

export const closeGoldLoan = (id: string, data: {
  principal_repaid_amount: number;
  final_interest_amount?: number;
  closure_notes?: string;
}) => request<GoldLoan>(`/gold-loan/${id}/close`, { method: 'POST', body: JSON.stringify(data) });

/** Generates (or regenerates) the printable Gold Loan Pledge Agreement for a loan. */
export const generateGoldLoanForm = (id: string) =>
  request<{ url: string }>(`/gold-loan/${id}/generate-form`, { method: 'POST' });

/** Uploads a scan of the physically signed pledge agreement (image or PDF, max 10 MB). */
export const uploadGoldLoanSignedForm = async (id: string, file: File): Promise<GoldLoan> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/gold-loan/${id}/signed-form`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any).message || 'Signed form upload failed');
  }
  return res.json();
};

/** Downloads the full loan catalog as an Excel workbook. */
export const exportGoldLoanCatalog = () =>
  downloadReportFile('/gold-loan/export/catalog', {}, 'gold-loan-catalog.xlsx');

/** Generates (or regenerates) the printable Loan Closure Certificate — only for closed loans. */
export const generateGoldLoanClosureCertificate = (id: string) =>
  request<{ url: string }>(`/gold-loan/${id}/generate-closure-certificate`, { method: 'POST' });

/** Uploads a scan of the physically signed closure certificate (image or PDF, max 10 MB). */
export const uploadGoldLoanSignedClosureCertificate = async (id: string, file: File): Promise<GoldLoan> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/gold-loan/${id}/signed-closure-certificate`, {
    method: 'POST',
    headers: authHeadersMultipart(),
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any).message || 'Signed closure certificate upload failed');
  }
  return res.json();
};

// ── Customer Advances ────────────────────────────────────────────────────────

export interface CustomerAdvance {
  _id: string;
  customer: string | { _id: string; name?: string; phone?: string; address?: string; city?: string; state?: string; pincode?: string; country?: string };
  customerName: string;
  customerPhone: string;
  branch_id?: string | { _id: string; name: string; code?: string; address?: string; city?: string; state?: string; pincode?: string; phone?: string; gstin?: string } | null;
  amount: number;
  amountRedeemed: number;
  amountForfeited: number;
  availableBalance: number;
  making_charges_waiver_pct: number;
  mode: string;
  payment_splits?: { mode: string; amount: number; reference?: string }[];
  note: string;
  status: 'active' | 'closed' | 'reversed';
  reversal_reason?: string;
  reversed_at?: string | null;
  lock_in_days: number;
  lock_in_expires_at: string | null;
  locked: boolean;
  createdBy?: string | { _id: string; name: string; role?: string } | null;
  createdAt: string;
  redemptionHistory: {
    amount: number;
    making_charges_discount: number;
    date: string;
    saleReference?: string;
    note?: string;
  }[];
  forfeitureHistory: {
    amount: number;
    reason?: string;
    date: string;
    reference?: string;
  }[];
}

export interface StaffAdvancesResult {
  data: CustomerAdvance[];
  totals: { count: number; received: number; redeemed: number; forfeited: number; outstanding: number; month_count: number; month_received: number; active_count: number };
}

/** Every advance one staff member recorded, with totals (employee drawer). Managers only get their own branch's advances. */
export const getAdvancesByStaff = (userId: string) =>
  request<StaffAdvancesResult>(`/customers/advances/by-staff/${userId}`);

/** Lists all advances recorded for a customer (360 page ledger) */
export const getCustomerAdvances = (customerId: string) =>
  request<CustomerAdvance[]>(`/customers/${customerId}/advances`);

/** Records a new advance payment taken from a customer */
export const createCustomerAdvance = (customerId: string, data: {
  amount: number;
  making_charges_waiver_pct?: number;
  mode?: string;
  payment_splits?: { mode: string; amount: number; reference?: string }[];
  note?: string;
  branch_id?: string;
  lock_in_days?: number;
}) => request<CustomerAdvance>(`/customers/${customerId}/advances`, { method: 'POST', body: JSON.stringify(data) });

/** Looks up active advance balances for a customer by phone — used at time of sale */
export const getAdvanceBalance = (phone: string) =>
  request<CustomerAdvance[]>(`/customers/advances/balance?phone=${encodeURIComponent(phone)}`);

/** Admin only: cancels an advance receipt that has not been redeemed/deducted. Kept for audit, excluded from totals. */
export const reverseCustomerAdvance = (id: string, reason: string) =>
  request<CustomerAdvance>(`/customers/advances/${id}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) });

/** Redeems (applies) an amount from an advance — omitting saleReference (no linked sale) automatically incurs a 5% penalty, enforced server-side */
export const redeemCustomerAdvance = (id: string, data: {
  amount: number;
  making_charges_discount?: number;
  saleReference?: string;
  note?: string;
}) => request<CustomerAdvance>(`/customers/advances/${id}/redeem`, { method: 'POST', body: JSON.stringify(data) });

export interface AdvanceAnalytics {
  totalReceived: number;
  count: number;
  byMode: { _id: string; total: number; count: number }[];
  recent: CustomerAdvance[];
}

/** Aggregate advance-deposit stats for the Payments analytics page */
/** Searches every advance ever recorded (all time) by customer name/phone, note, mode or amount */
export const searchAdvances = (q: string, page = 1, limit = 20, from?: string, to?: string, staffId?: string) =>
  request<{ data: CustomerAdvance[]; meta: { total: number; page: number; limit: number; total_pages: number } }>(
    `/customers/advances/search?q=${encodeURIComponent(q)}&page=${page}&limit=${limit}${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}${staffId ? `&staff_id=${staffId}` : ''}`);

export interface StaffAdvanceSummaryRow {
  user_id: string; name: string; role?: string; employee_id?: string; is_active: boolean;
  count: number; received: number; redeemed: number; forfeited: number; outstanding: number;
  month_count: number; month_received: number; last_at: string;
}

/** Who received how much in advances, per staff member */
export const getStaffAdvanceSummary = () =>
  request<StaffAdvanceSummaryRow[]>('/customers/advances/staff-summary');

export const getAdvanceAnalytics = (days = 30) =>
  request<AdvanceAnalytics>(`/customers/advances/analytics?days=${days}`);

// ── Miscellaneous Payments (income not tied to a sale — repair charges, service fees, etc.) ──

export interface MiscPayment {
  _id: string;
  amount: number;
  reason: string;
  mode: string;
  branch_id?: string | { _id: string; name: string; code?: string } | null;
  recorded_by: string | { _id: string; name: string };
  notes?: string;
  createdAt: string;
}

export const createMiscPayment = (data: {
  amount: number;
  reason: string;
  mode?: string;
  branch_id?: string;
  notes?: string;
}) => request<MiscPayment>('/misc-payments', { method: 'POST', body: JSON.stringify(data) });

export const getMiscPayments = (page = 1, limit = 20) =>
  request<{ data: MiscPayment[]; total: number; page: number; pages: number }>(`/misc-payments?page=${page}&limit=${limit}`);

export const deleteMiscPayment = (id: string) =>
  request<{ message: string }>(`/misc-payments/${id}`, { method: 'DELETE' });

// ── Reports ──────────────────────────────────────────────────────────────────

export interface DateRangeParams {
  from?: string;
  to?: string;
}

function toQuery(params: object): string {
  const q = new URLSearchParams();
  Object.entries(params as Record<string, string | undefined>).forEach(([k, v]) => { if (v) q.set(k, v); });
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const getReportOverview = (p: DateRangeParams = {}) =>
  request<any>(`/reports/overview${toQuery(p)}`);

export const getReportProfitLoss = (p: DateRangeParams = {}) =>
  request<any>(`/reports/profit-loss${toQuery(p)}`);

export const getReportCashFlow = (p: DateRangeParams & { groupBy?: 'day' | 'week' | 'month' } = {}) =>
  request<any>(`/reports/cash-flow${toQuery(p)}`);

export const getReportBalanceSheet = (asOf?: string) =>
  request<any>(`/reports/balance-sheet${toQuery({ asOf })}`);

export const getReportSales = (p: DateRangeParams & { groupBy?: 'item' | 'customer' | 'salesperson' | 'branch' } = {}) =>
  request<any>(`/reports/sales${toQuery(p)}`);

export const getReportOldGold = (p: DateRangeParams = {}) =>
  request<any>(`/reports/old-gold${toQuery(p)}`);

export const getReportGoldInvestment = (p: DateRangeParams = {}) =>
  request<any>(`/reports/gold-investment${toQuery(p)}`);

export const getReportPurchases = (p: DateRangeParams & { groupBy?: 'vendor' | 'status' } = {}) =>
  request<any>(`/reports/purchases${toQuery(p)}`);

export const getReportPurchaseRegister = (p: DateRangeParams = {}) =>
  request<any>(`/reports/purchase-register${toQuery(p)}`);

export const getReportVendorItems = (p: DateRangeParams & { supplierId: string }) =>
  request<any>(`/reports/vendor-items${toQuery(p)}`);

export const getReportInventoryValuation = () =>
  request<any>('/reports/inventory-valuation');

/** Every piece currently in stock, one row per item, sorted by branch. */
export const getReportInventoryByBranchItems = () =>
  request<{ totalCount: number; rows: any[] }>('/reports/inventory-by-branch-items');

export const getReportReceivables = () =>
  request<any>('/reports/receivables');

export const getReportReconciliation = (p: DateRangeParams = {}) =>
  request<any>(`/reports/reconcile${toQuery(p)}`);

export const getReportJournal = (p: DateRangeParams = {}) =>
  request<any>(`/reports/journal${toQuery(p)}`);

export const getReportTrialBalance = (p: DateRangeParams = {}) =>
  request<any>(`/reports/trial-balance${toQuery(p)}`);

export const getReportGst = (p: DateRangeParams = {}) =>
  request<any>(`/reports/gst${toQuery(p)}`);

export const getReportSalesRegister = (p: DateRangeParams = {}) =>
  request<any>(`/reports/sales-register${toQuery(p)}`);

export const getReportRefunds = (p: DateRangeParams = {}) =>
  request<any>(`/reports/refunds${toQuery(p)}`);

/** Fetches a server-rendered PDF or Excel file and triggers a browser download. */
export async function downloadReportFile(path: string, params: Record<string, string | undefined>, filename: string): Promise<void> {
  const res = await fetch(`${API_BASE}${path}${toQuery(params)}`, {
    headers: authHeadersMultipart(),
  });
  if (!res.ok) throw new Error('Failed to generate file');
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

// ── Analytics AI ──────────────────────────────────────────────────────────────

/** The accounts assistant runs inside the RKM backend (Claude API) — same host and login as every other call. */
async function aiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}`, ...((options.headers as Record<string, string>) ?? {}) },
  });
  if (!res.ok) {
    const err: any = await res.json().catch(() => ({}));
    throw new Error(Array.isArray(err.message) ? err.message.join(', ') : err.message || err.detail || `AI request failed: ${res.status}`);
  }
  return res.json();
}

export interface AnalyticsSession {
  _id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages?: Array<{ role: 'user' | 'assistant'; content: string; ts: string; charts?: ChartConfig[] }>;
}

export interface ChartDataPoint {
  label: string;
  value: number;
  value2?: number;
  prefix?: string;
  color?: string;
}

export interface ChartConfig {
  type: 'bar' | 'line' | 'donut' | 'stat';
  title: string;
  data: ChartDataPoint[];
  x_label?: string;
  y_label?: string;
  unit?: string;
}

export interface AnalyticsChatResponse {
  session_id: string;
  answer: string;
  title: string;
  charts: ChartConfig[];
}

export const analyticsChat = (message: string, session_id?: string) =>
  aiRequest<AnalyticsChatResponse>('/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ message, session_id }),
  });

export const listAnalyticsSessions = (limit = 30) =>
  aiRequest<AnalyticsSession[]>(`/ai/sessions?limit=${limit}`);

export const getAnalyticsSession = (id: string) =>
  aiRequest<AnalyticsSession>(`/ai/sessions/${id}`);

export const deleteAnalyticsSession = (id: string) =>
  aiRequest<{ deleted: boolean }>(`/ai/sessions/${id}`, { method: 'DELETE' });

/** Uploads photos of an old-gold / gold-loan item; returns their server paths. */
export const uploadItemImages = async (files: File[]): Promise<string[]> => {
  const formData = new FormData();
  files.forEach(f => formData.append('files', f));
  const res = await fetch(`${API_BASE}/uploads/item-images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${getToken()}` },
    body: formData,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || 'Failed to upload photos');
  }
  return (await res.json()).urls;
};

// ─── Claude API key (Analytics AI) ───────────────────────────────────────────

export interface AiKeyStatus {
  configured: boolean;
  source: 'database' | 'env' | 'none';
  last4: string;
  updated_at: string | null;
  updated_by: string;
}
export const getAiKeyStatus = () => aiRequest<AiKeyStatus>('/ai/key');
export const saveAiKey = (api_key: string) =>
  aiRequest<AiKeyStatus>('/ai/key', { method: 'PUT', body: JSON.stringify({ api_key }) });
export const removeAiKey = () => aiRequest<AiKeyStatus>('/ai/key', { method: 'DELETE' });

// ─── Gemini key for the website chat assistant ───────────────────────────────

export interface ChatbotKeyStatus {
  configured: boolean;
  last4: string;
  updated_at: string | null;
  updated_by: string;
}
export const getChatbotKeyStatus = () => aiRequest<ChatbotKeyStatus>('/ai/chatbot-key');
export const saveChatbotKey = (api_key: string) =>
  aiRequest<ChatbotKeyStatus>('/ai/chatbot-key', { method: 'PUT', body: JSON.stringify({ api_key }) });
export const removeChatbotKey = () => aiRequest<ChatbotKeyStatus>('/ai/chatbot-key', { method: 'DELETE' });

export const changeOwnPassword = (currentPassword: string, newPassword: string) =>
  request<{ success: boolean }>('/users/me/password', {
    method: 'PATCH',
    body: JSON.stringify({ currentPassword, newPassword }),
  });

export interface EditBillPayload {
  reason: string;
  customer?: { name?: string; phone?: string; email?: string };
  sold_at?: string;
  items?: { id: string; final_sale_price?: number; manager_discount?: number }[];
  payment_splits?: { mode: string; amount: number; reference?: string }[];
  /** Re-assign the bill to another manager. */
  sold_by_manager_id?: string;
  /** Replace everyone credited as seller. */
  sold_by_user_ids?: string[];
  /** Email the corrected invoice and send the WhatsApp update to the customer. */
  notify_customer?: boolean;
}

/** Admin / manager: correct an existing bill. The invoice number never changes; every edit is audit-logged. */
export const editBill = (saleReference: string, body: EditBillPayload) =>
  request<{ sale_reference: string; items: any[]; notifications: { email: string; whatsapp: string } | null }>(`/inventory/bill/${encodeURIComponent(saleReference)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

export interface BillEditLog {
  _id: string;
  sale_reference: string;
  edited_at: string;
  edited_by_name: string;
  edited_by_role: string;
  reason: string;
  before: any;
  after: any;
}

/** Audit trail of every edit made to a bill, newest first. */
export const getBillEditHistory = (saleReference: string) =>
  request<BillEditLog[]>(`/inventory/bill/${encodeURIComponent(saleReference)}/edit-history`);


// ── Bulk product import / bulk images ────────────────────────────────────────
export interface BulkImportResult {
  created: number;
  failed: number;
  skus: string[];
  errors: { row: number; name: string; error: string }[];
}
export interface BulkImagesResult {
  matched: { sku: string; added: number }[];
  unmatched: string[];
  total_files: number;
}

export const downloadProductImportTemplate = async (): Promise<void> => {
  const res = await fetch(`${API_BASE}/products/import-template`, { headers: authHeadersMultipart() });
  if (!res.ok) throw new Error('Could not download the template');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = 'product-import-template.xlsx';
  a.click();
  URL.revokeObjectURL(url);
};

export const bulkImportProducts = async (file: File): Promise<BulkImportResult> => {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/products/bulk-import`, { method: 'POST', headers: authHeadersMultipart(), body: form });
  if (!res.ok) throw new Error(await extractUploadError(res, 'Import failed'));
  return res.json();
};

export const bulkUploadProductImages = async (files: File[]): Promise<BulkImagesResult> => {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  const res = await fetch(`${API_BASE}/uploads/products-bulk/images`, { method: 'POST', headers: authHeadersMultipart(), body: form });
  if (!res.ok) throw new Error(await extractUploadError(res, 'Image upload failed'));
  return res.json();
};

/** Downloads every employee detail on file as an Excel workbook (admin only). */
export const downloadEmployeesExcel = async (status: 'active' | 'deleted' | 'all' = 'active'): Promise<void> => {
  const res = await fetch(`${API_BASE}/users/export/excel?status=${status}`, { headers: authHeadersMultipart() });
  if (!res.ok) throw new Error('Could not download the employee sheet');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `employees-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
};

/** Downloads everything on file for ONE employee (profile, attendance, leaves, payroll, incentives, reimbursements, sales…) — one sheet per topic. Admin only. */
export const downloadEmployeeFullExcel = async (userId: string, label = 'employee'): Promise<void> => {
  const res = await fetch(`${API_BASE}/payroll/${encodeURIComponent(userId)}/export/excel`, { headers: authHeadersMultipart() });
  if (!res.ok) throw new Error('Could not download this employee\'s data');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `employee-${label.replace(/[^a-zA-Z0-9_-]+/g, '_')}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
};

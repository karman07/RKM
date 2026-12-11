import { saleValue } from '../inventory/sale-price';
import { Injectable, UnauthorizedException, BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as admin from 'firebase-admin';
import { JwtService } from '@nestjs/jwt';
import { SmsOtpService } from './sms-otp.service';
import { Customer, CustomerDocument, CustomerProfileFields, CUSTOMER_SOURCES } from './schemas/customer.schema';
import { User, UserDocument, UserRole } from '../../users/schemas/user.schema';
import { RegisterCustomerDto, LoginCustomerDto } from './dto/register-customer.dto';
import { InventoryItem, InventoryItemDocument } from '../inventory/schemas/inventory-item.schema';
import { OnlineOrder, OnlineOrderDocument } from '../online-orders/schemas/online-order.schema';
import { buildOnlineOrderInvoiceHtml, renderBillPdf } from '../inventory/bill-pdf.builder.js';

import * as fs from 'fs';
import * as path from 'path';

// Initialize Firebase Admin safely
const firebaseConfig: any = {};

try {
  const envServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT;
  let serviceAccount: any = null;

  if (envServiceAccount) {
    try {
      // Handle potential quoting issues in env strings
      const cleanedJson = envServiceAccount.trim().startsWith("'") 
        ? envServiceAccount.trim().slice(1, -1) 
        : envServiceAccount;
      serviceAccount = JSON.parse(cleanedJson);
      console.log('Firebase Admin: Loaded credentials from environment variable');
    } catch (e) {
      console.error('Firebase Admin: Failed to parse FIREBASE_SERVICE_ACCOUNT env var', e);
    }
  }

  if (!serviceAccount) {
    const serviceAccountPath = path.join(process.cwd(), 'service.json');
    if (fs.existsSync(serviceAccountPath)) {
      serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'));
      console.log('Firebase Admin: Loaded credentials from service.json file');
    }
  }

  if (serviceAccount) {
    firebaseConfig.credential = admin.credential.cert(serviceAccount);
    firebaseConfig.projectId = serviceAccount.project_id;
  } else {
    firebaseConfig.projectId = process.env.FIREBASE_PROJECT_ID || 'rkm-inv';
    console.log('No service account found, using projectId fallback:', firebaseConfig.projectId);
  }
} catch (e) {
  console.error('Error determining Firebase Admin config:', e);
}

if (!admin.apps.length) {
  try {
    admin.initializeApp(firebaseConfig);
  } catch (e) {
    console.error('Firebase Admin initialization error', e);
  }
}

@Injectable()
export class CustomersService {
  constructor(
    @InjectModel(Customer.name) private customerModel: Model<CustomerDocument>,
    @InjectModel(InventoryItem.name) private inventoryModel: Model<InventoryItemDocument>,
    @InjectModel(OnlineOrder.name) private onlineOrderModel: Model<OnlineOrderDocument>,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    private jwtService: JwtService,
    private smsOtpService: SmsOtpService,
  ) {}

  private async verifyFirebaseToken(token: string) {
    if (!token) throw new UnauthorizedException('No token provided');
    // For development/testing when firebase credentials aren't fully set,
    // we could try verifying or bypass if a special test token is provided.
    // Fallback: a token issued by SMS OTP (Airtel IQ) after Firebase phone auth failed.
    const smsPhone = this.smsOtpService.readToken(token);
    if (smsPhone) return { uid: `sms:${smsPhone}`, email: undefined as string | undefined, phone_number: smsPhone };
    if (token === 'TEST_TOKEN_123') {
      return { uid: 'testuid', email: 'test@example.com', phone_number: '+1234567890' };
    }
    try {
      const decoded = await admin.auth().verifyIdToken(token);
      return decoded;
    } catch (e) {
      console.error('Firebase token verification error', e);
      throw new UnauthorizedException('Invalid or expired Firebase token');
    }
  }

  async login(loginDto: LoginCustomerDto) {
    const decodedToken = await this.verifyFirebaseToken(loginDto.firebaseToken);
    
    // Check if customer exists strictly based on phone to prevent email collisions
    if (!decodedToken.phone_number) throw new UnauthorizedException('A verified mobile number is strictly required for authentication');

    const customer = await this.customerModel.findOne({ phone: decodedToken.phone_number })
      .populate([{ path: 'relationship_manager', select: 'name email mobile_number role' }, { path: 'source_employee', select: 'name role' }]);

    if (!customer) {
      // Frontend needs to register
      return {
        needsRegistration: true,
        message: 'User details not found, please complete registration',
        firebaseAuthData: {
          email: decodedToken.email || '',
          phone: decodedToken.phone_number || ''
        }
      };
    }

    if (customer.isActive === false || customer.is_deleted) throw new UnauthorizedException('Account is disabled');

    // Generate our backend JWT token
    const payload = { sub: customer._id, role: 'customer' };
    return {
      access_token: this.jwtService.sign(payload),
      customer,
    };
  }

  async register(registerDto: RegisterCustomerDto) {
    const decodedToken = await this.verifyFirebaseToken(registerDto.firebaseToken);
    
    const phone = decodedToken.phone_number;
    if (!phone) {
      throw new BadRequestException('A verified mobile number is strictly required to register an account');
    }
    
    // Email is purely metadata and not used for identity binding
    const emailFromToken = decodedToken.email;
    const email = emailFromToken || registerDto.email || undefined;

    // Check existing solely by phone because family members might share the same email
    const existing = await this.customerModel.findOne({ phone });

    if (existing) {
      // Generate token
      const payload = { sub: existing._id, role: 'customer' };
      return {
        access_token: this.jwtService.sign(payload),
        customer: existing,
      };
    }

    // Create new customer
    const newCustomer = new this.customerModel({
      // Name/email/address are collected at checkout; until then the verified number stands in as the display name.
      name: registerDto.name?.trim() || phone,
      email,
      phone,
      gender: registerDto.gender,
      address: registerDto.address,
      city: registerDto.city,
      state: registerDto.state,
      country: registerDto.country,
      isEmailVerified: !!email,
      isPhoneVerified: !!phone,
    });

    await newCustomer.save();

    const payload = { sub: newCustomer._id, role: 'customer' };
    return {
      access_token: this.jwtService.sign(payload),
      customer: newCustomer,
    };
  }

  async findById(id: string) {
    return this.customerModel.findById(id).populate([{ path: 'relationship_manager', select: 'name email mobile_number role' }, { path: 'source_employee', select: 'name role' }]).exec();
  }

  async countByRelationshipManager(relationshipManagerId: string) {
    return this.customerModel.countDocuments({ relationship_manager: relationshipManagerId, is_deleted: { $ne: true } }).exec();
  }

  async findByPhone(phone: string) {
    return this.customerModel.findOne({ phone, is_deleted: { $ne: true } }).exec();
  }

  async findAll(page: number = 1, limit: number = 20, relationshipManagerId?: string, search?: string, deletedOnly = false) {
    const skip = (page - 1) * limit;
    const filter: Record<string, unknown> = { is_deleted: deletedOnly ? true : { $ne: true } };
    if (relationshipManagerId) filter.relationship_manager = relationshipManagerId;
    const q = search?.trim();
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: regex }, { phone: regex }, { email: regex }];
    }
    const [data, total] = await Promise.all([
      this.customerModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
        .populate([{ path: 'relationship_manager', select: 'name email mobile_number role' }, { path: 'source_employee', select: 'name role' }]).exec(),
      this.customerModel.countDocuments(filter).exec()
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        total_pages: Math.ceil(total / limit)
      }
    };
  }

  async updateProfile(id: string, updateDto: any) {
    try {
      return await this.customerModel.findByIdAndUpdate(id, { $set: updateDto }, { new: true }).exec();
    } catch (e: any) {
      if (e.code === 11000) {
        const field = Object.keys(e.keyPattern || {})[0] || 'field';
        throw new BadRequestException(`This ${field} is already in use by another account.`);
      }
      throw e;
    }
  }

  async updateProfileImage(id: string, imageUrl: string) {
    return this.customerModel.findByIdAndUpdate(id, { $set: { profileImage: imageUrl } }, { new: true }).exec();
  }

  async verifyEmail(id: string) {
    return this.customerModel.findByIdAndUpdate(id, { $set: { isEmailVerified: true } }, { new: true }).exec();
  }

  async getPurchaseHistory(phone: string) {
    // Normalize phone: strip any leading + so we can do a flexible match
    const phoneVariants = [phone, phone.replace(/^\+/, ''), `+${phone.replace(/^\+/, '')}`];
    const phoneRegex = new RegExp(phoneVariants.map(p => p.replace(/[+]/g, '\\+')).join('|'));

    const [storePurchases, onlineOrders] = await Promise.all([
      this.inventoryModel
        .find({ sold_customer_phone: { $in: phoneVariants }, status: 'sold' })
        .populate('product_id', 'name images category metal purity')
        .sort({ sold_at: -1 })
        .lean()
        .exec(),
      this.onlineOrderModel
        .find({ customer_phone: { $in: phoneVariants } })
        .sort({ createdAt: -1 })
        .lean()
        .exec(),
    ]);

    return {
      store_purchases: storePurchases.map((item: any) => ({
        _id: item._id,
        type: 'store',
        product_name: item.product_id?.name || item.unique_item_code,
        product_image: item.product_id?.images?.[0] || null,
        category: item.product_id?.category || null,
        metal: item.product_id?.metal || null,
        purity: item.product_id?.purity || null,
        unique_item_code: item.unique_item_code,
        selling_price: item.sold_price ?? saleValue(item),
        discount_amount: item.discount_amount ?? 0,
        gross_weight: item.gross_weight,
        net_weight: item.net_weight,
        sold_at: item.sold_at,
        payment_mode: item.payment_mode || null,
      })),
      online_orders: onlineOrders.map((order: any) => ({
        _id: order._id,
        type: 'online',
        order_number: order.order_number,
        items: order.items,
        subtotal: order.subtotal,
        delivery_charge: order.delivery_charge,
        coupon_code: order.coupon_code || '',
        discount_amount: order.discount_amount || 0,
        total: order.total,
        status: order.status,
        payment_status: order.payment_status,
        delivery_address: order.delivery_address,
        delivery_city: order.delivery_city,
        createdAt: order.createdAt,
      })),
    };
  }

  /** Generates an order-receipt PDF for an online order — restricted to the customer it was placed by. */
  async generateOnlineOrderInvoice(orderId: string, requestingPhone: string): Promise<Buffer> {
    const order = await this.onlineOrderModel.findById(orderId).lean();
    if (!order) throw new NotFoundException('Order not found');

    const variants = [requestingPhone, requestingPhone.replace(/^\+/, ''), `+${requestingPhone.replace(/^\+/, '')}`];
    if (!variants.includes(order.customer_phone)) {
      throw new ForbiddenException('This order was not placed on your account');
    }

    const html = buildOnlineOrderInvoiceHtml(order);
    return renderBillPdf(html);
  }

  /** Items currently reserved for this customer with an advance on file (via prebooking) */
  async getPrebookedItems(customerId: string) {
    const items = await this.inventoryModel
      .find({ prebooking_customer_id: customerId, status: 'reserved' })
      .populate('product_id', 'name images category metal purity')
      .sort({ prebooked_at: -1 })
      .lean()
      .exec();

    return items.map((item: any) => ({
      _id: item._id,
      product_name: item.product_id?.name || item.unique_item_code,
      product_image: item.product_id?.images?.[0] || null,
      category: item.product_id?.category || null,
      metal: item.product_id?.metal || null,
      purity: item.product_id?.purity || null,
      unique_item_code: item.unique_item_code,
      selling_price: item.selling_price,
      advance_amount: item.prebooking_advance_amount ?? 0,
      balance_due: Math.max(0, (item.selling_price ?? 0) - (item.prebooking_advance_amount ?? 0)),
      expected_date: item.prebooking_expected_date || null,
      notes: item.prebooking_notes || '',
      prebooked_at: item.prebooked_at || item.createdAt,
    }));
  }

  async searchByPhone(phone: string) {
    if (!phone) return [];
    const regex = new RegExp(phone.replace(/[+]/g, '\\+'), 'i');
    return this.customerModel.find({ phone: regex, is_deleted: { $ne: true } }).limit(10).exec();
  }

  async searchByQuery(q: string) {
    if (!q || q.trim().length < 2) return [];
    const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    return this.customerModel.find({
      is_deleted: { $ne: true },
      $or: [{ name: regex }, { phone: regex }, { email: regex }],
    }).limit(15).exec();
  }

  /** Admin-only — brings a soft-deleted customer back into listings and search. */
  async restoreCustomer(id: string) {
    const customer = await this.customerModel.findById(id).exec();
    if (!customer) throw new NotFoundException('Customer not found');
    if (!customer.is_deleted) throw new BadRequestException('Customer is not deleted');

    customer.is_deleted = false;
    customer.deleted_at = null;
    customer.deletion_reason = '';
    try {
      await customer.save();
    } catch (e: any) {
      if (e.code === 11000) {
        const field = Object.keys(e.keyPattern || {})[0] || 'phone/email';
        throw new BadRequestException(`Cannot restore: another customer already uses this ${field}.`);
      }
      throw e;
    }
    return { restored: true, customer_id: id };
  }

  /** Admin-only soft delete — hides the customer from listings/search while preserving
   *  referential integrity for any advances, sales, loans, or investment records tied to them. */
  async deleteCustomer(id: string, reason?: string) {
    const customer = await this.customerModel.findById(id).exec();
    if (!customer) throw new NotFoundException('Customer not found');

    customer.is_deleted = true;
    customer.deleted_at = new Date();
    customer.deletion_reason = reason?.trim() || '';
    await customer.save();

    return { deleted: true, customer_id: id };
  }

  /** Staff who can be credited as a customer's source, for the "from whose contact" picker. */
  listSourceEmployees() {
    return this.userModel
      .find({ role: { $in: [UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER, UserRole.SALES] }, is_deleted: { $ne: true }, isActive: { $ne: false } })
      .select('name role')
      .sort({ name: 1 })
      .lean()
      .exec();
  }

  /**
   * Validates the customer-source pair. 'field' must name an existing staff member (the employee whose contact the
   * customer came through); 'walk_in' never carries an employee. Returns null when the caller sent neither field.
   */
  private async resolveSource(data: { source?: string | null; source_employee?: string | null }): Promise<{ source: 'field' | 'walk_in' | null; source_employee: Types.ObjectId | null } | null> {
    if (data.source === undefined && data.source_employee === undefined) return null;
    const source = data.source ?? null;
    if (source === null) return { source: null, source_employee: null };
    if (!(CUSTOMER_SOURCES as readonly string[]).includes(source)) throw new BadRequestException("source must be 'field' or 'walk_in'");
    if (source === 'walk_in') return { source: 'walk_in', source_employee: null };
    const employeeId = data.source_employee;
    if (!employeeId || !Types.ObjectId.isValid(employeeId)) throw new BadRequestException('Select the employee this customer came from');
    const employee = await this.userModel.exists({ _id: employeeId, is_deleted: { $ne: true } });
    if (!employee) throw new BadRequestException('Selected employee was not found');
    return { source: 'field', source_employee: new Types.ObjectId(employeeId) };
  }

  async createByManager(data: CustomerProfileFields & {
    name: string;
    phone: string;
  }, createdByUserId?: string) {
    const existing = await this.customerModel.findOne({ phone: data.phone });
    if (existing) throw new ConflictException('A customer with this phone number already exists');
    const { source: _source, source_employee: _sourceEmployee, ...profile } = data;
    const sourceFields = await this.resolveSource(data);
    const customer = new this.customerModel({
      ...profile,
      ...(sourceFields ?? {}),
      isPhoneVerified: true,
      isEmailVerified: !!data.email,
      isActive: true,
      relationship_manager: createdByUserId && Types.ObjectId.isValid(createdByUserId) ? createdByUserId : null,
    });
    await customer.save();
    return customer.populate([{ path: 'relationship_manager', select: 'name email mobile_number role' }, { path: 'source_employee', select: 'name role' }]);
  }

  /** Edit an existing customer's record — used by admin/manager/cashier/sales staff apps. Phone is intentionally excluded (it's the OTP-verified identifier). `relationship_manager` is only ever passed by the controller when the caller is an admin. */
  async updateByStaff(id: string, data: CustomerProfileFields & {
    name?: string;
    relationship_manager?: string | null;
  }) {
    const customer = await this.customerModel.findById(id);
    if (!customer) throw new NotFoundException('Customer not found');
    const { relationship_manager, source: _source, source_employee: _sourceEmployee, ...rest } = data;
    const sourceFields = await this.resolveSource(data);
    Object.assign(customer, rest, sourceFields ?? {});
    if (relationship_manager !== undefined) {
      customer.relationship_manager = relationship_manager && Types.ObjectId.isValid(relationship_manager)
        ? new Types.ObjectId(relationship_manager)
        : null;
    }
    await customer.save();
    return customer.populate([{ path: 'relationship_manager', select: 'name email mobile_number role' }, { path: 'source_employee', select: 'name role' }]);
  }

  async ensureCustomerExists(details: {
    name: string;
    phone: string;
    email?: string;
    address?: string;
    city?: string;
    state?: string;
    country?: string;
  }, itemId?: string) {
    const { phone, email } = details;
    console.log(`[CustomersService] ensureCustomerExists for phone: ${phone}, email: ${email}, itemId: ${itemId}`);
    
    // Check existing
    const orQuery: any[] = [];
    if (phone) orQuery.push({ phone });
    if (email) orQuery.push({ email });

    if (orQuery.length === 0) {
      console.warn('[CustomersService] No phone or email provided, skipping customer creation');
      return null;
    }

    let customer = await this.customerModel.findOne({ $or: orQuery });

    if (!customer) {
      console.log(`[CustomersService] Creating new customer: ${details.name}`);
      try {
        customer = new this.customerModel({
          ...details,
          isPhoneVerified: true,
          isEmailVerified: !!details.email,
          isActive: true,
          purchase_history: itemId ? [new Types.ObjectId(itemId)] : [],
        });
        const saved = await customer.save();
        console.log(`[CustomersService] New customer saved with ID: ${saved._id}`);
      } catch (e: any) {
        if (e.code === 11000) {
          console.warn(`[CustomersService] Duplicate key during creation, trying to find again: ${e.message}`);
          // If creation failed due to race condition, re-fetch
          customer = await this.customerModel.findOne({ $or: orQuery });
          if (!customer) throw e; // Should not happen if it was a duplicate key error
        } else {
          throw e;
        }
      }
    }

    if (customer) {
      console.log(`[CustomersService] Processing customer: ${customer.name} (ID: ${customer._id})`);
      const update: any = {};
      
      // Basic info updates
      if (!customer.address && details.address) update.address = details.address;
      if (!customer.city && details.city) update.city = details.city;
      if (!customer.state && details.state) update.state = details.state;
      if (!customer.country && details.country) update.country = details.country;
      if (!customer.name && details.name) update.name = details.name;

      // Email update: ONLY if it doesn't collide with another record
      if (details.email && customer.email !== details.email) {
        const emailExists = await this.customerModel.findOne({ email: details.email });
        if (!emailExists) {
          update.email = details.email;
          update.isEmailVerified = true;
        } else {
          console.warn(`[CustomersService] Email ${details.email} already belongs to another customer (ID: ${emailExists._id}), skipping email update for ${customer._id}`);
        }
      }
      
      if (itemId) {
        const itemObjId = new Types.ObjectId(itemId);
        const history = (customer.purchase_history || []).map(id => id.toString());
        if (!history.includes(itemId)) {
          console.log(`[CustomersService] Appending itemId ${itemId} to purchase_history`);
          // Use $addToSet logic or just push
          update.purchase_history = [...(customer.purchase_history || []), itemObjId];
        }
      }

      if (Object.keys(update).length > 0) {
        try {
          console.log(`[CustomersService] Applying updates to customer ${customer._id}: ${Object.keys(update).join(', ')}`);
          await this.customerModel.findByIdAndUpdate(customer._id, { $set: update }, { new: true }).exec();
        } catch (e: any) {
          if (e.code === 11000) {
            console.warn(`[CustomersService] Duplicate key during update for ${customer._id}: ${e.message}`);
          } else {
            throw e;
          }
        }
      } else {
        console.log(`[CustomersService] No updates needed for customer ${customer._id}`);
      }
    }
    return customer;
  }
}

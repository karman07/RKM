import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import * as ExcelJS from 'exceljs';
import { User, UserDocument } from '../../users/schemas/user.schema';
import { Attendance, AttendanceDocument } from '../attendance/schemas/attendance.schema';
import { LeaveRequest, LeaveRequestDocument } from '../hr/schemas/leave-request.schema';
import { Reimbursement, ReimbursementDocument } from '../hr/schemas/reimbursement.schema';
import { Incentive, IncentiveDocument } from '../incentives/schemas/incentive.schema';
import { LocationViolation, LocationViolationDocument } from '../location-violations/schemas/location-violation.schema';
import { InventoryItem, InventoryItemDocument } from '../inventory/schemas/inventory-item.schema';
import { StockIssue, StockIssueDocument } from '../stock-issues/schemas/stock-issue.schema';
import { SaleEnquiry, SaleEnquiryDocument } from '../sales/schemas/sale-enquiry.schema';
import { HrService } from '../hr/hr.service';
import { PayrollService } from './payroll.service';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { CustomFieldEntity } from '../custom-fields/schemas/custom-field.schema';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MAX_PAYROLL_MONTHS = 24;

type Col = { header: string; width?: number; fmt?: string };

/**
 * One workbook with everything on file for a single employee, one topic per sheet.
 * Read-only: only `find`s with lean() and a per-collection row cap, so it is safe to run on the live server.
 */
@Injectable()
export class EmployeeExportService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Attendance.name) private attendanceModel: Model<AttendanceDocument>,
    @InjectModel(LeaveRequest.name) private leaveModel: Model<LeaveRequestDocument>,
    @InjectModel(Reimbursement.name) private reimbModel: Model<ReimbursementDocument>,
    @InjectModel(Incentive.name) private incentiveModel: Model<IncentiveDocument>,
    @InjectModel(LocationViolation.name) private violationModel: Model<LocationViolationDocument>,
    @InjectModel(InventoryItem.name) private itemModel: Model<InventoryItemDocument>,
    @InjectModel(StockIssue.name) private issueModel: Model<StockIssueDocument>,
    @InjectModel(SaleEnquiry.name) private enquiryModel: Model<SaleEnquiryDocument>,
    private hrService: HrService,
    private payrollService: PayrollService,
    private customFieldsService: CustomFieldsService,
  ) {}

  private sheet(wb: ExcelJS.Workbook, name: string, cols: Col[], rows: any[][]) {
    const ws = wb.addWorksheet(name);
    ws.columns = cols.map(c => ({ header: c.header, width: c.width ?? 16 }));
    for (const r of rows) {
      const row = ws.addRow(r.map(v => (v === undefined || v === null || v === '' ? null : v)));
      cols.forEach((c, i) => { if (c.fmt) row.getCell(i + 1).numFmt = c.fmt; });
    }
    const head = ws.getRow(1);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7A1C2A' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    return ws;
  }

  async build(userId: string): Promise<{ buffer: Buffer; name: string }> {
    if (!Types.ObjectId.isValid(userId)) throw new NotFoundException('Employee not found');
    const uid = new Types.ObjectId(userId);
    const user: any = await this.userModel
      .findById(uid).select('-password').populate('branch', 'name').populate('custom_role', 'name').lean().exec();
    if (!user) throw new NotFoundException('Employee not found');

    const CAP = 5000;
    const [attendance, leaves, reimbs, incentives, violations, items, issues, enquiries, fieldDefs] = await Promise.all([
      this.attendanceModel.find({ user_id: uid }).sort({ date: -1 }).limit(CAP).lean().exec(),
      this.leaveModel.find({ manager_id: uid }).sort({ from_date: -1 }).limit(CAP).lean().exec(),
      this.reimbModel.find({ manager_id: uid }).sort({ createdAt: -1 }).limit(CAP).lean().exec(),
      this.incentiveModel.find({ user_id: uid }).sort({ year: -1, month: -1 }).limit(CAP).lean().exec(),
      this.violationModel.find({ user_id: uid }).sort({ createdAt: -1 }).limit(CAP).lean().exec(),
      this.itemModel
        .find({ $or: [{ sold_by_user_id: uid }, { sold_by_user_ids: uid }] })
        .select('unique_item_code barcode product_id sale_reference sold_at sold_customer_name selling_price final_sale_price sold_by_user_ids')
        .populate('product_id', 'name').sort({ sold_at: -1 }).limit(CAP).lean().exec(),
      this.issueModel.find({ sales_user_id: uid }).sort({ issued_at: -1 }).limit(CAP).lean().exec(),
      this.enquiryModel.find({ sales_agent_id: uid }).populate('customer_id', 'name').sort({ createdAt: -1 }).limit(CAP).lean().exec(),
      this.customFieldsService.findAll(CustomFieldEntity.EMPLOYEE).catch(() => [] as any[]),
    ]);

    const d = (v: any) => (v ? new Date(v) : null);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'RKM Admin';

    // 1 ── Profile (field / value)
    const status = user.is_deleted ? 'Removed' : user.isActive === false ? 'Inactive' : 'Active';
    const profile: [string, any][] = [
      ['Employee ID', user.employee_id], ['Name', user.name], ['Status', status],
      ['Role', user.role === 'custom' ? user.custom_role?.name ?? 'custom' : user.role],
      ['Job Title', user.job_title], ['Branch', user.branch?.name], ['Reporting Manager', user.reporting_manager_name],
      ['Date of Joining', d(user.joining_date)], ['Last Working Day', d(user.last_working_day)], ['Exit Reason', user.exit_reason],
      ['Login Email', user.email], ['Personal Email', user.personal_email], ['Professional Email', user.professional_email],
      ['Mobile Number', user.mobile_number], ['Family Contact Number', user.family_contact_number],
      ['PAN Card', user.pan_card], ['Aadhar Card', user.aadhar_card],
      ['Bank Name', user.bank_name], ['Account Number', user.account_number], ['IFSC Code', user.ifsc_code],
      ['Salary Type', user.salary_type], ['Base Salary', user.base_salary], ['Basic', user.salary_basic], ['HRA', user.salary_hra],
      ['Transport', user.salary_transport], ['Special', user.salary_special],
      ['Last Active', d(user.last_active_at)], ['Record Created', d(user.createdAt)],
      ...(fieldDefs as any[]).map((f): [string, any] => {
        const v = user.custom_field_values?.[f.key];
        return [String(f.label), v !== null && typeof v === 'object' ? JSON.stringify(v) : v];
      }),
    ];
    const pws = this.sheet(wb, 'Profile', [{ header: 'Field', width: 26 }, { header: 'Value', width: 44 }], profile.map(([k, v]) => [k, v]));
    pws.eachRow((row, i) => { if (i > 1 && row.getCell(2).value instanceof Date) row.getCell(2).numFmt = 'dd-mmm-yyyy'; });

    // 2 ── Employment history (left / rejoined)
    this.sheet(wb, 'Employment History',
      [{ header: 'Action' }, { header: 'Left On', fmt: 'dd-mmm-yyyy' }, { header: 'Last Working Day', fmt: 'dd-mmm-yyyy' }, { header: 'Reason', width: 30 }, { header: 'Rejoined On', fmt: 'dd-mmm-yyyy' }],
      (user.employment_history ?? []).map((h: any) => [h.action, d(h.left_on), d(h.last_working_day), h.reason, d(h.rejoined_on)]));

    // 3 ── Attendance (every day on record)
    this.sheet(wb, 'Attendance',
      [{ header: 'Date', fmt: 'dd-mmm-yyyy' }, { header: 'Status' }, { header: 'Check In', width: 20, fmt: 'dd-mmm-yyyy hh:mm' }, { header: 'Check Out', width: 20, fmt: 'dd-mmm-yyyy hh:mm' },
        { header: 'Late?' }, { header: 'Late By (min)' }, { header: 'Early Checkout?' }, { header: 'Early By (min)' }, { header: 'Auto Checked-out?' }, { header: 'Notes', width: 30 }],
      (attendance as any[]).map(a => [d(a.date), a.status, d(a.check_in), d(a.check_out), a.is_late ? 'Yes' : 'No', a.late_by_minutes, a.is_early_checkout ? 'Yes' : 'No', a.early_by_minutes, a.auto_checked_out ? 'Yes' : 'No', a.notes]));

    // 4 ── Leave requests
    this.sheet(wb, 'Leaves',
      [{ header: 'Type' }, { header: 'From', fmt: 'dd-mmm-yyyy' }, { header: 'To', fmt: 'dd-mmm-yyyy' }, { header: 'Days' }, { header: 'Status' }, { header: 'Reason', width: 36 }, { header: 'Admin Note', width: 30 }, { header: 'Reviewed At', width: 18, fmt: 'dd-mmm-yyyy' }, { header: 'Applied On', fmt: 'dd-mmm-yyyy' }],
      (leaves as any[]).map(l => [l.leave_type, d(l.from_date), d(l.to_date), Math.round((+new Date(l.to_date) - +new Date(l.from_date)) / 86400000) + 1, l.status, l.reason, l.admin_note, d(l.reviewed_at), d(l.createdAt)]));

    // 5 ── Leave balance, this year and last
    const yr = new Date().getFullYear();
    const balRows: any[][] = [];
    for (const y of [yr, yr - 1]) {
      const bal: any = await this.hrService.getBalance(userId, y).catch(() => null);
      for (const b of bal?.balances ?? []) balRows.push([y, b.type, b.allowed ?? 'Unlimited', b.taken, b.pending, b.remaining ?? 'Unlimited', b.overridden ? 'Yes' : 'No']);
    }
    this.sheet(wb, 'Leave Balance',
      [{ header: 'Year' }, { header: 'Type' }, { header: 'Allowed' }, { header: 'Taken' }, { header: 'Pending' }, { header: 'Remaining' }, { header: 'Personal Override?' }], balRows);

    // 6 ── Month-wise payroll (same calculation as the payslip), oldest → newest
    const start = new Date(Math.max(
      +new Date(user.joining_date || attendance[attendance.length - 1]?.date || Date.now()),
      +new Date(new Date().getFullYear(), new Date().getMonth() - (MAX_PAYROLL_MONTHS - 1), 1),
    ));
    const payRows: any[][] = [];
    const now = new Date();
    for (let y = start.getFullYear(), m = start.getMonth(); y < now.getFullYear() || (y === now.getFullYear() && m <= now.getMonth()); m === 11 ? (y++, m = 0) : m++) {
      try {
        const p: any = await this.payrollService.getMyPayroll(userId, m, y);
        payRows.push([`${MONTHS[m]} ${y}`, p.base_salary, p.total_working_days, p.summary.present, p.summary.half_day, p.summary.on_leave, p.summary.holiday, p.summary.absent, p.deductions, p.incentives, p.commission, p.net_payable]);
      } catch { /* month could not be computed — skip it rather than fail the whole export */ }
    }
    this.sheet(wb, 'Payroll (Monthly)',
      [{ header: 'Month' }, { header: 'Base Salary', fmt: '#,##0' }, { header: 'Working Days' }, { header: 'Present' }, { header: 'Half Day' }, { header: 'On Leave' }, { header: 'Holiday' }, { header: 'Absent' }, { header: 'Deductions', fmt: '#,##0.00' }, { header: 'Incentives', fmt: '#,##0.00' }, { header: 'Commission', fmt: '#,##0.00' }, { header: 'Net Payable', fmt: '#,##0.00' }],
      payRows);

    // 7 ── Incentives granted manually
    this.sheet(wb, 'Incentives',
      [{ header: 'Month' }, { header: 'Year' }, { header: 'Amount', fmt: '#,##0' }, { header: 'Reason', width: 40 }, { header: 'Granted On', fmt: 'dd-mmm-yyyy' }],
      (incentives as any[]).map(i => [MONTHS[i.month] ?? i.month, i.year, i.amount, i.reason, d(i.createdAt)]));

    // 8 ── Reimbursements
    this.sheet(wb, 'Reimbursements',
      [{ header: 'Date', fmt: 'dd-mmm-yyyy' }, { header: 'Category' }, { header: 'Amount', fmt: '#,##0' }, { header: 'Description', width: 40 }, { header: 'Status' }, { header: 'Admin Note', width: 30 }, { header: 'Reviewed At', width: 18, fmt: 'dd-mmm-yyyy' }, { header: 'Receipt', width: 30 }],
      (reimbs as any[]).map(r => [d(r.createdAt), r.category, r.amount, r.description, r.status, r.admin_note, d(r.reviewed_at), r.receipt_url]));

    // 9 ── Sales credited to this person
    this.sheet(wb, 'Sales',
      [{ header: 'Sold On', fmt: 'dd-mmm-yyyy' }, { header: 'Sale Ref', width: 22 }, { header: 'Item Code', width: 18 }, { header: 'Product', width: 28 }, { header: 'Customer', width: 24 }, { header: 'List Price', fmt: '#,##0' }, { header: 'Final Price', fmt: '#,##0' }, { header: 'Shared With', width: 12 }],
      (items as any[]).map(i => [d(i.sold_at), i.sale_reference, i.unique_item_code, i.product_id?.name, i.sold_customer_name, i.selling_price, i.final_sale_price, (i.sold_by_user_ids?.length ?? 0) > 1 ? `${i.sold_by_user_ids.length} people` : '']));

    // 10 ── Sales enquiries & commission
    this.sheet(wb, 'Commission',
      [{ header: 'Date', fmt: 'dd-mmm-yyyy' }, { header: 'Type' }, { header: 'Customer', width: 24 }, { header: 'Description', width: 36 }, { header: 'Amount', fmt: '#,##0' }, { header: 'Status' }, { header: 'Commission', fmt: '#,##0.00' }, { header: 'Commission Status' }, { header: 'Reviewed At', width: 18, fmt: 'dd-mmm-yyyy' }],
      (enquiries as any[]).map(e => [d(e.createdAt), e.type, e.customer_id?.name, e.description, e.amount, e.status, e.commission_amount, e.commission_status, d(e.reviewed_at)]));

    // 11 ── Stock issued (challans)
    this.sheet(wb, 'Stock Issued',
      [{ header: 'Challan No', width: 24 }, { header: 'Issued At', width: 18, fmt: 'dd-mmm-yyyy' }, { header: 'Purpose' }, { header: 'Destination', width: 24 }, { header: 'Items' }, { header: 'Net Weight (g)', fmt: '0.000' }, { header: 'Value', fmt: '#,##0' }, { header: 'Status' }, { header: 'Closed At', width: 18, fmt: 'dd-mmm-yyyy' }],
      (issues as any[]).map(s => [s.issue_number, d(s.issued_at), s.purpose, s.destination, s.total_items, s.total_net_weight, s.total_value, s.status, d(s.closed_at)]));

    // 12 ── Geofence violations
    this.sheet(wb, 'Location Violations',
      [{ header: 'When', width: 20, fmt: 'dd-mmm-yyyy hh:mm' }, { header: 'Branch', width: 20 }, { header: 'Distance (m)' }, { header: 'Allowed Radius (m)' }, { header: 'Attempted Lat' }, { header: 'Attempted Lng' }],
      (violations as any[]).map(v => [d(v.createdAt), v.branch_name, v.distance_meters != null ? Math.round(v.distance_meters) : null, v.geofence_radius, v.attempted_lat, v.attempted_lng]));

    return {
      buffer: Buffer.from(await wb.xlsx.writeBuffer()),
      name: String(user.employee_id || user.name || 'employee').replace(/[^a-zA-Z0-9_-]+/g, '_'),
    };
  }
}

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PayrollService } from './payroll.service';
import { PayrollController } from './payroll.controller';
import { User, UserSchema } from '../../users/schemas/user.schema';
import { Attendance, AttendanceSchema } from '../attendance/schemas/attendance.schema';
import { LeaveRequest, LeaveRequestSchema } from '../hr/schemas/leave-request.schema';
import { Holiday, HolidaySchema } from '../holidays/schemas/holiday.schema';
import { Reimbursement, ReimbursementSchema } from '../hr/schemas/reimbursement.schema';
import { SettingsModule } from '../settings/settings.module';
import { IncentiveModule } from '../incentives/incentive.module';
import { SalesModule } from '../sales/sales.module';
import { HrModule } from '../hr/hr.module';
import { CustomFieldsModule } from '../custom-fields/custom-fields.module';
import { EmployeeExportService } from './employee-export.service';
import { Incentive, IncentiveSchema } from '../incentives/schemas/incentive.schema';
import { LocationViolation, LocationViolationSchema } from '../location-violations/schemas/location-violation.schema';
import { InventoryItem, InventoryItemSchema } from '../inventory/schemas/inventory-item.schema';
import { StockIssue, StockIssueSchema } from '../stock-issues/schemas/stock-issue.schema';
import { SaleEnquiry, SaleEnquirySchema } from '../sales/schemas/sale-enquiry.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: Attendance.name, schema: AttendanceSchema },
      { name: LeaveRequest.name, schema: LeaveRequestSchema },
      { name: Holiday.name, schema: HolidaySchema },
      { name: Reimbursement.name, schema: ReimbursementSchema },
      { name: Incentive.name, schema: IncentiveSchema },
      { name: LocationViolation.name, schema: LocationViolationSchema },
      { name: InventoryItem.name, schema: InventoryItemSchema },
      { name: StockIssue.name, schema: StockIssueSchema },
      { name: SaleEnquiry.name, schema: SaleEnquirySchema },
    ]),
    SettingsModule,
    IncentiveModule,
    SalesModule,
    HrModule,
    CustomFieldsModule,
  ],
  controllers: [PayrollController],
  providers: [PayrollService, EmployeeExportService],
})
export class PayrollModule {}

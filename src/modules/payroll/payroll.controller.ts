import { Body, Controller, Get, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { PayrollService } from './payroll.service';
import { EmployeeExportService } from './employee-export.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/schemas/user.schema';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('payroll')
export class PayrollController {
  constructor(
    private readonly payrollService: PayrollService,
    private readonly employeeExport: EmployeeExportService,
  ) {}

  /** GET /payroll/:userId/export/excel — one workbook, a sheet per topic, everything on file for one employee. */
  @Get(':userId/export/excel')
  @Roles(UserRole.ADMIN)
  async exportEmployee(@Param('userId') userId: string, @Res() res: Response) {
    const { buffer, name } = await this.employeeExport.build(userId);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="employee-${name}.xlsx"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Get('summary')
  @Roles(UserRole.ADMIN)
  getAllPayroll(@Query('month') month: string, @Query('year') year: string) {
    const now = new Date();
    return this.payrollService.getAllPayroll(
      month !== undefined ? Number(month) : now.getMonth(),
      year  !== undefined ? Number(year)  : now.getFullYear(),
    );
  }

  @Get('mine')
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER, UserRole.SALES, UserRole.CUSTOM)
  getMyPayroll(@Req() req: any, @Query('month') month: string, @Query('year') year: string) {
    const userId = req.user?.userId || req.user?.sub || req.user?._id;
    const now = new Date();
    return this.payrollService.getMyPayroll(
      userId,
      month !== undefined ? Number(month) : now.getMonth(),
      year  !== undefined ? Number(year)  : now.getFullYear(),
    );
  }

  /**
   * POST /payroll/mine/payslip
   * Body: { month?, year? } — any staff member (incl. custom roles) downloads their OWN payslip.
   * Declared before ':userId/payslip' so 'mine' is never treated as a user id.
   */
  @Post('mine/payslip')
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.CASHIER, UserRole.SALES, UserRole.CUSTOM)
  async generateMyPayslip(
    @Req() req: any,
    @Body() body: { month?: number; year?: number },
    @Res() res: Response,
  ) {
    const userId = req.user?.userId || req.user?.sub || req.user?._id;
    const now = new Date();
    const m = body?.month ?? now.getMonth();
    const y = body?.year ?? now.getFullYear();
    const MONTHS = ['January','February','March','April','May','June',
                    'July','August','September','October','November','December'];
    const pdf = await this.payrollService.generatePayslipPdf(userId, m, y, {}, []);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="payslip-${MONTHS[m]}-${y}.pdf"`,
      'Content-Length': pdf.length,
    });
    res.end(pdf);
  }

  /**
   * POST /payroll/:userId/payslip
   * Body: { month, year, overrides?, extra_deductions? }
   * overrides: partial employee details the admin filled in before printing
   * extra_deductions: [{ label, amount }] — admin-added custom deductions
   */
  @Post(':userId/payslip')
  @Roles(UserRole.ADMIN)
  async generatePayslip(
    @Param('userId') userId: string,
    @Body() body: {
      month?: number;
      year?: number;
      overrides?: {
        pan_card?: string;
        account_number?: string;
        bank_name?: string;
        uan?: string;
        pf_account?: string;
        esi_number?: string;
        pran?: string;
        tax_regime?: string;
      };
      extra_deductions?: { label: string; amount: number }[];
    },
    @Res() res: Response,
  ) {
    const now = new Date();
    const m   = body.month  ?? now.getMonth();
    const y   = body.year   ?? now.getFullYear();
    const MONTHS = ['January','February','March','April','May','June',
                    'July','August','September','October','November','December'];
    const pdf = await this.payrollService.generatePayslipPdf(
      userId, m, y, body.overrides ?? {}, body.extra_deductions ?? [],
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="payslip-${MONTHS[m]}-${y}.pdf"`,
      'Content-Length': pdf.length,
    });
    res.end(pdf);
  }
}

import { RemoveUserDto } from './dto/remove-user.dto';
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  Request,
  ForbiddenException,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { UsersService } from './users.service';
import { DocumentsService } from './documents.service';
import type { DocumentType } from './documents.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from './schemas/user.schema';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly documentsService: DocumentsService,
  ) {}

  // ─── Admin: Create any user ────────────────────────────────────────────────
  @Post()
  @Roles(UserRole.ADMIN)
  create(@Body() dto: CreateUserDto) {
    return this.usersService.create(dto);
  }

  // ─── Admin: Get all users ───────────────────────────────────────────────────
  /** Excel download of every employee detail on file (admin only). Must stay above ':id'. */
  @Get('export/excel')
  @Roles(UserRole.ADMIN)
  async exportExcel(@Query('status') status: string | undefined, @Res() res: Response) {
    const buffer = await this.usersService.exportEmployeesExcel(status);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="employees-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    });
    res.send(buffer);
  }

  @Get()
  @Roles(UserRole.ADMIN)
  findAll(@Query('page') page?: number, @Query('limit') limit?: number, @Query('status') status?: string) {
    return this.usersService.findAll(Number(page) || 1, Number(limit) || 20, status);
  }

  // ─── Admin: Get users by role ───────────────────────────────────────────────
  @Get('role/:role')
  @Roles(UserRole.ADMIN)
  findByRole(
    @Param('role') role: UserRole,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('status') status?: string,
  ) {
    return this.usersService.findByRole(role, Number(page) || 1, Number(limit) || 20, undefined, status);
  }

  // ─── Admin & Manager: Get cashiers only ────────────────────────────────────
  @Get('cashiers')
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  getCashiers(
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('branch_id') branchId?: string,
    @Query('include_sales') includeSales?: string,
    @Query('include_all') includeAll?: string,
  ) {
    // include_sales=1 → the seller picker also lists sales-team members, not just cashiers
    // include_all=1 → every login-capable staff role (cashier, sales, manager, admin, custom) for multi-staff sale credit
    const on = (v?: string) => v === '1' || v === 'true';
    const roles = on(includeAll)
      ? [UserRole.CASHIER, UserRole.SALES, UserRole.MANAGER, UserRole.ADMIN, UserRole.CUSTOM]
      : on(includeSales) ? [UserRole.CASHIER, UserRole.SALES] : UserRole.CASHIER;
    return this.usersService.findByRole(roles, Number(page) || 1, Number(limit) || 20, branchId);
  }

  // ─── Admin & Manager: Get non-login workers (sweeper, cleaner, etc.) ────────
  @Get('workers')
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  getWorkers(
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('branch_id') branchId?: string,
    @Request() req?: any,
  ) {
    // Manager can only see workers in their own branch
    const branch = req.user.role === UserRole.MANAGER ? (req.user.branch || branchId) : branchId;
    return this.usersService.findWorkers(branch, Number(page) || 1, Number(limit) || 50);
  }

  // ─── Admin & Manager: Get specific user ────────────────────────────────────
  @Get(':id')
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  findOne(@Param('id') id: string, @Request() req) {
    if (req.user.role === UserRole.MANAGER) {
      return this.usersService.findById(id).then((user) => {
        const allowed = [UserRole.CASHIER, UserRole.WORKER];
        if (user._id.toString() !== req.user.userId && !allowed.includes(user.role)) {
          throw new ForbiddenException('Managers can only view themselves, cashiers, or workers');
        }
        return user;
      });
    }
    return this.usersService.findById(id);
  }

  // ─── Any authenticated staff member: fill in their own admin-defined custom field values ───
  @Patch('me/custom-fields')
  updateOwnCustomFields(@Body() body: { values: Record<string, any> }, @Request() req) {
    return this.usersService.updateCustomFieldValues(req.user.userId, body.values);
  }

  // ─── Any authenticated staff member: change their own password (current password required) ───
  @Patch('me/password')
  changeOwnPassword(@Body() dto: ChangePasswordDto, @Request() req) {
    return this.usersService.changeOwnPassword(req.user.userId, dto.currentPassword, dto.newPassword);
  }

  // ─── Admin: Update any user; Manager: Update cashiers + workers ────────────
  @Patch(':id')
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @Request() req,
  ) {
    if (req.user.role === UserRole.MANAGER) {
      const target = await this.usersService.findById(id);
      const allowed = [UserRole.CASHIER, UserRole.WORKER];
      if (!allowed.includes(target.role) && target._id.toString() !== req.user.userId) {
        throw new ForbiddenException('Managers can only update themselves, cashiers, or workers');
      }
    }
    return this.usersService.update(id, dto);
  }

  // ─── Admin: Generate HR document (offer/appointment/welcome letter) ──────────
  @Post(':id/documents/:type')
  @Roles(UserRole.ADMIN)
  generateDocument(
    @Param('id') id: string,
    @Param('type') type: DocumentType,
  ) {
    return this.documentsService.generate(id, type);
  }

  // ─── Admin: Generate employee ID for an existing user that lacks one ─────────
  @Post(':id/generate-employee-id')
  @Roles(UserRole.ADMIN)
  async generateEmployeeId(@Param('id') id: string) {
    return this.usersService.generateEmployeeIdForUser(id);
  }

  // ─── Admin: Delete any user; Manager: Delete cashiers + workers ────────────
  @Delete(':id')
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  async remove(@Param('id') id: string, @Request() req, @Body() dto: RemoveUserDto) {
    if (req.user.role === UserRole.MANAGER) {
      const target = await this.usersService.findById(id);
      const allowed = [UserRole.CASHIER, UserRole.WORKER];
      if (!allowed.includes(target.role)) {
        throw new ForbiddenException('Managers can only delete cashiers or workers');
      }
    }
    return this.usersService.remove(id, dto);
  }

  // ─── Admin: Restore any user; Manager: Restore cashiers + workers ─────────
  @Patch(':id/restore')
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  async restore(@Param('id') id: string, @Request() req) {
    if (req.user.role === UserRole.MANAGER) {
      const target = await this.usersService.findById(id);
      const allowed = [UserRole.CASHIER, UserRole.WORKER];
      if (!allowed.includes(target.role)) {
        throw new ForbiddenException('Managers can only restore cashiers or workers');
      }
    }
    return this.usersService.restore(id);
  }
}

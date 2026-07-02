import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  employeeCreateSchema,
  employeeStatusChangeSchema,
  employeeUpdateSchema,
  type EmployeeView,
  type PaginatedResult,
} from '@ums/shared';
import { parsePagination, toPaginated } from '../common/crud.helpers';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { EmployeeService } from './employee.service';
import type { EmployeeDocument } from './schemas/employee.schema';

function toView(e: EmployeeDocument): EmployeeView {
  return {
    id: String(e._id),
    personId: e.personId,
    employeeNo: e.employeeNo,
    departmentId: e.departmentId,
    designation: e.designation,
    employmentType: e.employmentType,
    status: e.status,
    createdAt: e.createdAt.toISOString(),
  };
}

@Controller('employees')
export class EmployeeController {
  constructor(private readonly employees: EmployeeService) {}

  @Get()
  @RequirePermissions('employee.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<EmployeeView>> {
    const query = parsePagination(q);
    const departmentId = typeof q.departmentId === 'string' ? q.departmentId : undefined;
    return toPaginated(await this.employees.list(query, user, departmentId), query, toView);
  }

  @Get(':id')
  @RequirePermissions('employee.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<EmployeeView> {
    return toView(await this.employees.get(id, user));
  }

  @Post()
  @RequirePermissions('employee.manage')
  async create(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<EmployeeView> {
    return toView(await this.employees.create(employeeCreateSchema.parse(body), user));
  }

  @Patch(':id')
  @RequirePermissions('employee.manage')
  async update(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<EmployeeView> {
    return toView(await this.employees.update(id, employeeUpdateSchema.parse(body), user));
  }

  @Patch(':id/status')
  @RequirePermissions('employee.manage')
  async changeStatus(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<EmployeeView> {
    const { status, reason } = employeeStatusChangeSchema.parse(body);
    return toView(await this.employees.changeStatus(id, status, reason, user));
  }

  @Delete(':id')
  @RequirePermissions('employee.manage')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.employees.remove(id, user);
    return { success: true };
  }
}

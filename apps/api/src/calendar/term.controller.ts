import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  termCreateSchema,
  termStatusChangeSchema,
  termUpdateSchema,
  type PaginatedResult,
  type TermView,
} from '@ums/shared';
import { parsePagination, toPaginated } from '../common/crud.helpers';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { TermService } from './term.service';
import type { TermDocument } from './schemas/term.schema';

function toView(t: TermDocument): TermView {
  return {
    id: String(t._id),
    name: t.name,
    year: t.year,
    type: t.type,
    status: t.status,
    startDate: t.startDate.toISOString(),
    endDate: t.endDate.toISOString(),
    registrationStart: t.registrationStart.toISOString(),
    registrationEnd: t.registrationEnd.toISOString(),
    addDropStart: t.addDropStart.toISOString(),
    addDropEnd: t.addDropEnd.toISOString(),
    createdAt: t.createdAt.toISOString(),
  };
}

@Controller('terms')
export class TermController {
  constructor(private readonly terms: TermService) {}

  @Get()
  @RequirePermissions('term.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<TermView>> {
    const query = parsePagination(q);
    return toPaginated(await this.terms.list(query, user), query, toView);
  }

  @Get(':id')
  @RequirePermissions('term.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<TermView> {
    return toView(await this.terms.get(id, user));
  }

  @Post()
  @RequirePermissions('term.manage')
  async create(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<TermView> {
    return toView(await this.terms.create(termCreateSchema.parse(body), user));
  }

  @Patch(':id')
  @RequirePermissions('term.manage')
  async update(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<TermView> {
    return toView(await this.terms.update(id, termUpdateSchema.parse(body), user));
  }

  @Patch(':id/status')
  @RequirePermissions('term.manage')
  async changeStatus(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<TermView> {
    const { status } = termStatusChangeSchema.parse(body);
    return toView(await this.terms.changeStatus(id, status, user));
  }

  @Delete(':id')
  @RequirePermissions('term.manage')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.terms.remove(id, user);
    return { success: true };
  }
}

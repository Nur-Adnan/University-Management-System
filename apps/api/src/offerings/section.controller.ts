import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  sectionCreateSchema,
  sectionUpdateSchema,
  type PaginatedResult,
  type SectionView,
} from '@ums/shared';
import { parsePagination, toPaginated } from '../common/crud.helpers';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { SectionService } from './section.service';
import type { SectionDocument } from './schemas/section.schema';

function toView(s: SectionDocument): SectionView {
  return {
    id: String(s._id),
    courseId: s.courseId,
    termId: s.termId,
    sectionCode: s.sectionCode,
    facultyIds: s.facultyIds,
    capacity: s.capacity,
    seatsTaken: s.seatsTaken,
    seatsAvailable: Math.max(0, s.capacity - s.seatsTaken),
    room: s.room,
    scheduleSlots: s.scheduleSlots.map((slot) => ({
      day: slot.day,
      start: slot.start,
      end: slot.end,
    })),
    createdAt: s.createdAt.toISOString(),
  };
}

@Controller('sections')
export class SectionController {
  constructor(private readonly sections: SectionService) {}

  @Get()
  @RequirePermissions('section.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<SectionView>> {
    const query = parsePagination(q);
    const filters = {
      termId: typeof q.termId === 'string' ? q.termId : undefined,
      courseId: typeof q.courseId === 'string' ? q.courseId : undefined,
    };
    return toPaginated(await this.sections.list(query, user, filters), query, toView);
  }

  @Get(':id')
  @RequirePermissions('section.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<SectionView> {
    return toView(await this.sections.get(id, user));
  }

  @Post()
  @RequirePermissions('section.manage')
  async create(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<SectionView> {
    return toView(await this.sections.create(sectionCreateSchema.parse(body), user));
  }

  @Patch(':id')
  @RequirePermissions('section.manage')
  async update(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<SectionView> {
    return toView(await this.sections.update(id, sectionUpdateSchema.parse(body), user));
  }

  @Delete(':id')
  @RequirePermissions('section.manage')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.sections.remove(id, user);
    return { success: true };
  }
}

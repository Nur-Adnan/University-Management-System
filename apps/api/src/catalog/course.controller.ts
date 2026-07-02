import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  courseCreateSchema,
  courseUpdateSchema,
  type CourseView,
  type PaginatedResult,
} from '@ums/shared';
import { parsePagination, toPaginated } from '../common/crud.helpers';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { CourseService } from './course.service';
import type { CourseDocument } from './schemas/course.schema';

function toView(c: CourseDocument): CourseView {
  return {
    id: String(c._id),
    code: c.code,
    title: c.title,
    credits: c.credits,
    departmentId: c.departmentId,
    description: c.description,
    isLab: c.isLab,
    prerequisites: c.prerequisites,
    createdAt: c.createdAt.toISOString(),
  };
}

@Controller('courses')
export class CourseController {
  constructor(private readonly courses: CourseService) {}

  @Get()
  @RequirePermissions('course.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<CourseView>> {
    const query = parsePagination(q);
    const departmentId = typeof q.departmentId === 'string' ? q.departmentId : undefined;
    return toPaginated(await this.courses.list(query, user, departmentId), query, toView);
  }

  @Get(':id')
  @RequirePermissions('course.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<CourseView> {
    return toView(await this.courses.get(id, user));
  }

  @Post()
  @RequirePermissions('course.write')
  async create(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<CourseView> {
    return toView(await this.courses.create(courseCreateSchema.parse(body), user));
  }

  @Patch(':id')
  @RequirePermissions('course.write')
  async update(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<CourseView> {
    return toView(await this.courses.update(id, courseUpdateSchema.parse(body), user));
  }

  @Delete(':id')
  @RequirePermissions('course.write')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.courses.remove(id, user);
    return { success: true };
  }
}

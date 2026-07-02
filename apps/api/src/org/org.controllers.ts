import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  curriculumCreateSchema,
  departmentCreateSchema,
  departmentUpdateSchema,
  facultyCreateSchema,
  facultyUpdateSchema,
  programCreateSchema,
  programUpdateSchema,
  type CurriculumView,
  type DepartmentView,
  type FacultyView,
  type PaginatedResult,
  type ProgramView,
} from '@ums/shared';
import { parsePagination, toPaginated } from '../common/crud.helpers';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import {
  CurriculumService,
  DepartmentService,
  FacultyService,
  ProgramService,
} from './org.services';
import type {
  CurriculumDocument,
  DepartmentDocument,
  FacultyDocument,
  ProgramDocument,
} from './org.schemas';

const facultyView = (f: FacultyDocument): FacultyView => ({
  id: String(f._id),
  name: f.name,
  code: f.code,
  createdAt: f.createdAt.toISOString(),
});

const departmentView = (d: DepartmentDocument): DepartmentView => ({
  id: String(d._id),
  facultyId: d.facultyId,
  name: d.name,
  code: d.code,
  createdAt: d.createdAt.toISOString(),
});

const programView = (p: ProgramDocument): ProgramView => ({
  id: String(p._id),
  departmentId: p.departmentId,
  name: p.name,
  code: p.code,
  degreeType: p.degreeType,
  totalCredits: p.totalCredits,
  createdAt: p.createdAt.toISOString(),
});

const curriculumView = (c: CurriculumDocument): CurriculumView => ({
  id: String(c._id),
  programId: c.programId,
  version: c.version,
  status: c.status,
  requirements: c.requirements.map((r) => ({
    courseCode: r.courseCode,
    title: r.title,
    credits: r.credits,
    kind: r.kind,
  })),
  totalCredits: c.totalCredits,
  createdAt: c.createdAt.toISOString(),
});

@Controller('faculties')
export class FacultyController {
  constructor(private readonly svc: FacultyService) {}

  @Get()
  @RequirePermissions('faculty.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<FacultyView>> {
    const query = parsePagination(q);
    return toPaginated(await this.svc.list(query, user), query, facultyView);
  }

  @Get(':id')
  @RequirePermissions('faculty.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<FacultyView> {
    return facultyView(await this.svc.get(id, user));
  }

  @Post()
  @RequirePermissions('faculty.manage')
  async create(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<FacultyView> {
    return facultyView(await this.svc.create(facultyCreateSchema.parse(body), user));
  }

  @Patch(':id')
  @RequirePermissions('faculty.manage')
  async update(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<FacultyView> {
    return facultyView(await this.svc.update(id, facultyUpdateSchema.parse(body), user));
  }

  @Delete(':id')
  @RequirePermissions('faculty.manage')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.svc.remove(id, user);
    return { success: true };
  }
}

@Controller('departments')
export class DepartmentController {
  constructor(private readonly svc: DepartmentService) {}

  @Get()
  @RequirePermissions('department.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<DepartmentView>> {
    const query = parsePagination(q);
    const facultyId = typeof q.facultyId === 'string' ? q.facultyId : undefined;
    return toPaginated(await this.svc.list(query, user, facultyId), query, departmentView);
  }

  @Get(':id')
  @RequirePermissions('department.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<DepartmentView> {
    return departmentView(await this.svc.get(id, user));
  }

  @Post()
  @RequirePermissions('department.manage')
  async create(
    @CurrentUser() user: RequestContext,
    @Body() body: unknown,
  ): Promise<DepartmentView> {
    return departmentView(await this.svc.create(departmentCreateSchema.parse(body), user));
  }

  @Patch(':id')
  @RequirePermissions('department.manage')
  async update(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<DepartmentView> {
    return departmentView(await this.svc.update(id, departmentUpdateSchema.parse(body), user));
  }

  @Delete(':id')
  @RequirePermissions('department.manage')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.svc.remove(id, user);
    return { success: true };
  }
}

@Controller('programs')
export class ProgramController {
  constructor(private readonly svc: ProgramService) {}

  @Get()
  @RequirePermissions('program.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<ProgramView>> {
    const query = parsePagination(q);
    const departmentId = typeof q.departmentId === 'string' ? q.departmentId : undefined;
    return toPaginated(await this.svc.list(query, user, departmentId), query, programView);
  }

  @Get(':id')
  @RequirePermissions('program.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<ProgramView> {
    return programView(await this.svc.get(id, user));
  }

  @Post()
  @RequirePermissions('program.manage')
  async create(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<ProgramView> {
    return programView(await this.svc.create(programCreateSchema.parse(body), user));
  }

  @Patch(':id')
  @RequirePermissions('program.manage')
  async update(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ProgramView> {
    return programView(await this.svc.update(id, programUpdateSchema.parse(body), user));
  }

  @Delete(':id')
  @RequirePermissions('program.manage')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.svc.remove(id, user);
    return { success: true };
  }
}

@Controller('curricula')
export class CurriculumController {
  constructor(private readonly svc: CurriculumService) {}

  @Get()
  @RequirePermissions('curriculum.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<CurriculumView>> {
    const query = parsePagination(q);
    const programId = typeof q.programId === 'string' ? q.programId : undefined;
    return toPaginated(await this.svc.list(query, user, programId), query, curriculumView);
  }

  @Get(':id')
  @RequirePermissions('curriculum.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<CurriculumView> {
    return curriculumView(await this.svc.get(id, user));
  }

  @Post()
  @RequirePermissions('curriculum.manage')
  async create(
    @CurrentUser() user: RequestContext,
    @Body() body: unknown,
  ): Promise<CurriculumView> {
    return curriculumView(await this.svc.create(curriculumCreateSchema.parse(body), user));
  }

  @Post(':id/activate')
  @RequirePermissions('curriculum.manage')
  async activate(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<CurriculumView> {
    return curriculumView(await this.svc.activate(id, user));
  }

  @Post(':id/archive')
  @RequirePermissions('curriculum.manage')
  async archive(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<CurriculumView> {
    return curriculumView(await this.svc.archive(id, user));
  }

  @Delete(':id')
  @RequirePermissions('curriculum.manage')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.svc.remove(id, user);
    return { success: true };
  }
}

import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  paginationMeta,
  studentCreateSchema,
  studentStandingChangeSchema,
  studentStatusChangeSchema,
  studentUpdateSchema,
  type PaginatedResult,
  type StudentDetail,
  type StudentView,
} from '@ums/shared';
import { parsePagination } from '../common/crud.helpers';
import type { StatusEventDocument } from '../database/status-event.schema';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { StudentService } from './student.service';
import type { StudentDocument } from './schemas/student.schema';

function studentView(s: StudentDocument, fullName?: string): StudentView {
  return {
    id: String(s._id),
    personId: s.personId,
    fullName,
    studentNo: s.studentNo,
    programId: s.programId,
    batch: s.batch,
    admissionTermId: s.admissionTermId,
    advisorId: s.advisorId,
    status: s.status,
    standing: s.standing,
    createdAt: s.createdAt.toISOString(),
  };
}

function historyView(e: StatusEventDocument): StudentDetail['statusHistory'][number] {
  return {
    from: e.from,
    to: e.to,
    reason: e.reason,
    at: (e.createdAt ?? new Date(0)).toISOString(),
    by: e.by,
  };
}

@Controller('students')
export class StudentController {
  constructor(private readonly students: StudentService) {}

  @Get()
  @RequirePermissions('student.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<StudentView>> {
    const query = parsePagination(q);
    const [docs, total] = await this.students.list(query, user);
    const names = await this.students.fullNames(
      docs.map((d) => d.personId),
      user,
    );
    return {
      data: docs.map((d) => studentView(d, names.get(d.personId))),
      meta: paginationMeta(total, query),
    };
  }

  @Get(':id')
  @RequirePermissions('student.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<StudentDetail> {
    const student = await this.students.get(id, user);
    const [names, statusHistory, standingHistory] = await Promise.all([
      this.students.fullNames([student.personId], user),
      this.students.statusHistory(id, user),
      this.students.standingHistory(id, user),
    ]);
    return {
      ...studentView(student, names.get(student.personId)),
      statusHistory: statusHistory.map(historyView),
      standingHistory: standingHistory.map(historyView),
    };
  }

  @Post()
  @RequirePermissions('student.write')
  async create(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<StudentView> {
    return studentView(await this.students.create(studentCreateSchema.parse(body), user));
  }

  @Patch(':id')
  @RequirePermissions('student.write')
  async update(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<StudentView> {
    return studentView(await this.students.update(id, studentUpdateSchema.parse(body), user));
  }

  @Patch(':id/status')
  @RequirePermissions('student.manage')
  async changeStatus(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<StudentView> {
    const { status, reason } = studentStatusChangeSchema.parse(body);
    return studentView(await this.students.changeStatus(id, status, reason, user));
  }

  @Patch(':id/standing')
  @RequirePermissions('student.manage')
  async changeStanding(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<StudentView> {
    const { standing, reason } = studentStandingChangeSchema.parse(body);
    return studentView(await this.students.changeStanding(id, standing, reason, user));
  }

  @Delete(':id')
  @RequirePermissions('student.manage')
  async remove(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<{ success: true }> {
    await this.students.remove(id, user);
    return { success: true };
  }
}

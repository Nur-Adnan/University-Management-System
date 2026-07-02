import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import {
  enrollSelfSchema,
  enrollStaffSchema,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  type EnrollmentView,
  type PaginatedResult,
} from '@ums/shared';
import { parsePagination, toPaginated } from '../common/crud.helpers';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { StudentService } from '../students/student.service';
import { EnrollmentService } from './enrollment.service';
import type { EnrollmentDocument } from './schemas/enrollment.schema';

function toView(e: EnrollmentDocument): EnrollmentView {
  return {
    id: String(e._id),
    studentId: e.studentId,
    sectionId: e.sectionId,
    courseId: e.courseId,
    termId: e.termId,
    sectionCode: e.sectionCode,
    credits: e.credits,
    scheduleSlots: e.scheduleSlots.map((s) => ({ day: s.day, start: s.start, end: s.end })),
    status: e.status,
    createdAt: e.createdAt.toISOString(),
    droppedAt: e.droppedAt ? e.droppedAt.toISOString() : undefined,
  };
}

@Controller('enrollments')
export class EnrollmentController {
  constructor(
    private readonly enrollments: EnrollmentService,
    private readonly students: StudentService,
  ) {}

  // ── Student self-service (course.register) ─────────────────────────────────
  @Get('me')
  @RequirePermissions('course.register')
  async myEnrollments(@CurrentUser() user: RequestContext): Promise<EnrollmentView[]> {
    const studentId = await this.resolveSelf(user);
    return (await this.enrollments.listForStudent(studentId, user)).map(toView);
  }

  @Post('me')
  @RequirePermissions('course.register')
  async enrollSelf(
    @CurrentUser() user: RequestContext,
    @Body() body: unknown,
  ): Promise<EnrollmentView> {
    const { sectionId } = enrollSelfSchema.parse(body);
    const studentId = await this.resolveSelf(user);
    return toView(await this.enrollments.enroll(studentId, sectionId, user));
  }

  @Delete('me/:id')
  @RequirePermissions('course.register')
  async dropSelf(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<EnrollmentView> {
    const studentId = await this.resolveSelf(user);
    const enrollment = await this.enrollments.get(id, user);
    // Don't leak another student's enrollment id — 404, not 403.
    if (enrollment.studentId !== studentId) throw new NotFoundError('Enrollment not found');
    return toView(await this.enrollments.drop(id, user));
  }

  // ── Staff ──────────────────────────────────────────────────────────────────
  @Get()
  @RequirePermissions('enrollment.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<EnrollmentView>> {
    const sectionId = typeof q.sectionId === 'string' ? q.sectionId : undefined;
    const studentId = typeof q.studentId === 'string' ? q.studentId : undefined;
    if (!sectionId && !studentId) {
      throw new ValidationError('Provide a sectionId or studentId to list enrollments');
    }
    const query = parsePagination(q);
    return toPaginated(
      await this.enrollments.list(query, user, { sectionId, studentId }),
      query,
      toView,
    );
  }

  @Post()
  @RequirePermissions('enrollment.manage')
  async enroll(
    @CurrentUser() user: RequestContext,
    @Body() body: unknown,
  ): Promise<EnrollmentView> {
    const { studentId, sectionId } = enrollStaffSchema.parse(body);
    return toView(await this.enrollments.enroll(studentId, sectionId, user));
  }

  @Delete(':id')
  @RequirePermissions('enrollment.manage')
  async drop(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
  ): Promise<EnrollmentView> {
    return toView(await this.enrollments.drop(id, user));
  }

  /** Resolve the caller's own Student record from their linked Person. */
  private async resolveSelf(user: RequestContext): Promise<string> {
    if (!user.personId) {
      throw new ForbiddenError('Your account is not linked to a student record');
    }
    const student = await this.students.findByPersonId(user.personId, user);
    if (!student) throw new ForbiddenError('Your account is not linked to a student record');
    return String(student._id);
  }
}

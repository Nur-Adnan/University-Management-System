import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ForbiddenError, gradeSubmitSchema, type GradeView, type Transcript } from '@ums/shared';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { StudentService } from '../students/student.service';
import { GradingService } from './grading.service';
import type { GradeDocument } from './schemas/grade.schema';

function toView(g: GradeDocument): GradeView {
  return {
    id: String(g._id),
    enrollmentId: g.enrollmentId,
    studentId: g.studentId,
    sectionId: g.sectionId,
    courseId: g.courseId,
    termId: g.termId,
    courseCode: g.courseCode,
    courseTitle: g.courseTitle,
    credits: g.credits,
    letter: g.letter,
    points: g.points,
    termName: g.termName,
    status: g.status,
    createdAt: g.createdAt.toISOString(),
    publishedAt: g.publishedAt ? g.publishedAt.toISOString() : undefined,
  };
}

@Controller('grading')
export class GradingController {
  constructor(
    private readonly grading: GradingService,
    private readonly students: StudentService,
  ) {}

  // ── Faculty: grade entry ─────────────────────────────────────────────────────
  @Post()
  @RequirePermissions('grade.submit')
  async submit(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<GradeView> {
    const input = gradeSubmitSchema.parse(body);
    return toView(await this.grading.submit(input, user));
  }

  @Get('sections/:sectionId')
  @RequirePermissions('grade.read')
  async gradebook(
    @CurrentUser() user: RequestContext,
    @Param('sectionId') sectionId: string,
  ): Promise<GradeView[]> {
    return (await this.grading.gradesForSection(sectionId, user)).map(toView);
  }

  // ── Registrar: publish results ───────────────────────────────────────────────
  @Post('sections/:sectionId/publish')
  @RequirePermissions('grade.publish')
  async publish(
    @CurrentUser() user: RequestContext,
    @Param('sectionId') sectionId: string,
  ): Promise<GradeView[]> {
    return (await this.grading.publishSection(sectionId, user)).map(toView);
  }

  // ── Transcripts (self or staff) ──────────────────────────────────────────────
  @Get('transcripts/me')
  @RequirePermissions('grade.read')
  async myTranscript(@CurrentUser() user: RequestContext): Promise<Transcript> {
    const studentId = await this.resolveSelf(user);
    return this.grading.transcript(studentId, user);
  }

  @Get('transcripts/:studentId')
  @RequirePermissions('grade.read')
  transcript(
    @CurrentUser() user: RequestContext,
    @Param('studentId') studentId: string,
  ): Promise<Transcript> {
    return this.grading.transcript(studentId, user);
  }

  /** Resolve the caller's own Student record from their linked Person. */
  private async resolveSelf(user: RequestContext): Promise<string> {
    if (!user.personId) throw new ForbiddenError('Your account is not linked to a student record');
    const student = await this.students.findByPersonId(user.personId, user);
    if (!student) throw new ForbiddenError('Your account is not linked to a student record');
    return String(student._id);
  }
}

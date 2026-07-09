import { Injectable, Optional } from '@nestjs/common';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  computeGpa,
  gradePoints,
  type GradeSubmit,
  type Role,
  type Transcript,
} from '@ums/shared';
import { asConflict } from '../database/mongoose.utils';
import type { RepoContext } from '../database/types';
import { CourseService } from '../catalog/course.service';
import { TermService } from '../calendar/term.service';
import { SectionService } from '../offerings/section.service';
import { StudentService } from '../students/student.service';
import { EmployeeService } from '../employees/employee.service';
import { EnrollmentService } from '../enrollment/enrollment.service';
import { DomainEventBus } from '../events/domain-event-bus';
import { GradeRepository } from './grade.repository';
import { AcademicHistoryService } from './academic-history.service';
import type { GradeDocument } from './schemas/grade.schema';
import type { SectionDocument } from '../offerings/schemas/section.schema';

/** Record-level scope for grading (RequestContext satisfies it structurally). */
export interface GradingScope extends RepoContext {
  roles: Role[];
  personId: string | null;
}

/**
 * Institution-wide grading oversight — deliberately narrower than the generic `PRIVILEGED_ROLES`
 * (which also includes FinanceOfficer/HR, who hold neither `grade.*` permission today and have no
 * legitimate reason to grade or read any student's academic record; the route guard already blocks
 * them, but the scope check shouldn't silently widen if a `grade.*` permission is ever added to
 * either role later).
 */
const GRADING_OVERSIGHT: ReadonlySet<Role> = new Set<Role>([
  'SuperAdmin',
  'Admin',
  'Registrar',
  'DepartmentHead',
]);
/** Roles that may grade ANY section (everyone else grades only sections they instruct). */
const CAN_GRADE_ANY = GRADING_OVERSIGHT;
/** Roles that may read ANY student's transcript (everyone else reads only their own). */
const CAN_READ_ANY: ReadonlySet<Role> = new Set<Role>([...GRADING_OVERSIGHT, 'Advisor', 'Faculty']);

function buildTranscript(studentId: string, grades: GradeDocument[]): Transcript {
  const byTerm = new Map<string, GradeDocument[]>();
  for (const g of grades) {
    const bucket = byTerm.get(g.termId);
    if (bucket) bucket.push(g);
    else byTerm.set(g.termId, [g]);
  }
  const terms = [...byTerm.entries()].map(([termId, gs]) => ({
    termId,
    termName: gs[0]!.termName,
    gpa: computeGpa(gs.map((g) => ({ points: g.points, credits: g.credits }))),
    credits: gs.reduce((sum, g) => sum + g.credits, 0),
    courses: gs.map((g) => ({
      courseCode: g.courseCode,
      courseTitle: g.courseTitle,
      credits: g.credits,
      letter: g.letter,
      points: g.points,
    })),
  }));
  return {
    studentId,
    cgpa: computeGpa(grades.map((g) => ({ points: g.points, credits: g.credits }))),
    totalCredits: grades.reduce((sum, g) => sum + g.credits, 0),
    terms,
  };
}

@Injectable()
export class GradingService {
  constructor(
    private readonly repo: GradeRepository,
    private readonly enrollments: EnrollmentService,
    private readonly sections: SectionService,
    private readonly terms: TermService,
    private readonly courses: CourseService,
    private readonly students: StudentService,
    private readonly employees: EmployeeService,
    private readonly history: AcademicHistoryService,
    // Optional so grading still boots/tests standalone (mirrors the PREREQUISITE_PORT pattern); the
    // global EventsModule binds it in the full app. Absent → no domain events emitted.
    @Optional() private readonly events?: DomainEventBus,
  ) {}

  /** Privileged roles act anywhere; otherwise the caller must be one of the section's instructors. */
  private async assertCanGradeSection(
    section: SectionDocument,
    scope: GradingScope,
  ): Promise<void> {
    if (scope.roles.some((r) => CAN_GRADE_ANY.has(r))) return;
    if (scope.personId) {
      const employee = await this.employees.findByPersonId(scope.personId, scope);
      if (employee && section.facultyIds.includes(String(employee._id))) return;
    }
    throw new ForbiddenError('You are not an instructor of this section');
  }

  /**
   * Faculty submit (or correct, while unpublished) a single student's grade. Enforced: the caller
   * instructs the section, the enrollment is active, the term is in progress, and the grade is not
   * already published (append-only academic history).
   */
  async submit(input: GradeSubmit, scope: GradingScope): Promise<GradeDocument> {
    const enrollment = await this.enrollments.get(input.enrollmentId, scope);
    if (enrollment.status !== 'enrolled') {
      throw new ValidationError('Only an active enrollment can be graded');
    }
    const section = await this.sections.get(enrollment.sectionId, scope);
    await this.assertCanGradeSection(section, scope);
    const term = await this.terms.get(enrollment.termId, scope);
    if (term.status !== 'InProgress') {
      throw new ValidationError('Grades can only be submitted while the term is in progress');
    }
    const existing = await this.repo.findByEnrollment(input.enrollmentId, scope);
    if (existing?.status === 'published') {
      throw new ConflictError('This grade is published and can no longer be changed');
    }
    const course = await this.courses.get(enrollment.courseId, scope);
    try {
      return await this.repo.upsertSubmission(
        {
          enrollmentId: input.enrollmentId,
          studentId: enrollment.studentId,
          sectionId: enrollment.sectionId,
          courseId: enrollment.courseId,
          termId: enrollment.termId,
          termName: term.name,
          courseCode: course.code,
          courseTitle: course.title,
          credits: enrollment.credits,
          letter: input.letter,
          points: gradePoints(input.letter),
        },
        scope,
      );
    } catch (err) {
      throw asConflict(err, 'This grade is being modified concurrently; please retry');
    }
  }

  /** Registrar publishes a section's submitted grades — they become immutable and count toward GPA. */
  async publishSection(sectionId: string, ctx: RepoContext): Promise<GradeDocument[]> {
    await this.sections.get(sectionId, ctx); // 404 for an unknown/foreign section
    // Snapshot who is being published now (identity + denormalized course/term) before the flip, so
    // exactly the newly-published students can be notified.
    const submitted = await this.repo.forSection(sectionId, ctx, 'submitted');
    const publishedCount = await this.repo.markSectionPublished(sectionId, ctx);
    // Emit only when this call actually published something: a concurrent double-publish flips 0 and
    // stays silent, so subscribers never produce duplicate notifications.
    if (publishedCount > 0 && submitted.length > 0) {
      this.events?.emit('grade.published', {
        tenantId: ctx.tenantId,
        sectionId,
        courseCode: submitted[0]!.courseCode,
        courseTitle: submitted[0]!.courseTitle,
        termName: submitted[0]!.termName,
        studentIds: submitted.map((g) => g.studentId),
      });
    }
    return this.repo.forSection(sectionId, ctx, 'published');
  }

  /** The section gradebook — every grade of a section (instructor- or broad-scoped). */
  async gradesForSection(sectionId: string, scope: GradingScope): Promise<GradeDocument[]> {
    const section = await this.sections.get(sectionId, scope);
    await this.assertCanGradeSection(section, scope);
    return this.repo.forSection(sectionId, scope);
  }

  /** A student's transcript (published grades grouped by term + CGPA). Self- or broad-scoped. */
  async transcript(studentId: string, scope: GradingScope): Promise<Transcript> {
    await this.assertCanReadStudent(studentId, scope);
    const grades = await this.repo.publishedForStudent(studentId, scope);
    return buildTranscript(studentId, grades);
  }

  /** Course ids a student has passed (published, non-F) — the basis for prerequisite enforcement. */
  passedCourseIds(studentId: string, ctx: RepoContext): Promise<string[]> {
    return this.history.passedCourseIds(studentId, ctx);
  }

  /** A Student/Parent reads only their own transcript; broad graders read any. 404 (not 403) if denied. */
  private async assertCanReadStudent(studentId: string, scope: GradingScope): Promise<void> {
    if (scope.roles.some((r) => CAN_READ_ANY.has(r))) return;
    if (scope.personId) {
      const student = await this.students.getInternal(studentId, scope);
      if (student && student.personId === scope.personId) return;
    }
    throw new NotFoundError('Student not found');
  }
}

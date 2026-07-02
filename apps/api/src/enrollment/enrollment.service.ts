import { Injectable } from '@nestjs/common';
import {
  ConflictError,
  MAX_TERM_CREDITS,
  NotFoundError,
  ValidationError,
  type PaginationQuery,
  type ScheduleSlot,
  type StudentStatus,
  type TermStatus,
} from '@ums/shared';
import { asConflict } from '../database/mongoose.utils';
import type { RepoContext } from '../database/types';
import { TermService } from '../calendar/term.service';
import { CourseService } from '../catalog/course.service';
import { SectionService } from '../offerings/section.service';
import { StudentService } from '../students/student.service';
import { EnrollmentRepository } from './enrollment.repository';
import type { EnrollmentDocument } from './schemas/enrollment.schema';

/** Statuses during which a student may add or drop a section. */
const REGISTRATION_OPEN = new Set<TermStatus>(['RegistrationOpen', 'AddDrop']);
/** Student statuses eligible to register. */
const ENROLLABLE: ReadonlySet<StudentStatus> = new Set<StudentStatus>(['active', 'probation']);

function overlaps(a: ScheduleSlot, b: ScheduleSlot): boolean {
  return a.day === b.day && a.start < b.end && b.start < a.end;
}

/** First time-conflict between proposed slots and a set of existing enrollments, or null. */
function scheduleClash(
  proposed: ScheduleSlot[],
  existing: { scheduleSlots: ScheduleSlot[] }[],
): string | null {
  for (const e of existing) {
    for (const a of proposed) {
      for (const b of e.scheduleSlots) {
        if (overlaps(a, b)) return `Schedule conflict on ${a.day} ${b.start}-${b.end}`;
      }
    }
  }
  return null;
}

@Injectable()
export class EnrollmentService {
  constructor(
    private readonly repo: EnrollmentRepository,
    private readonly students: StudentService,
    private readonly sections: SectionService,
    private readonly courses: CourseService,
    private readonly terms: TermService,
  ) {}

  async get(id: string, ctx: RepoContext): Promise<EnrollmentDocument> {
    const e = await this.repo.findById(id, ctx);
    if (!e) throw new NotFoundError('Enrollment not found');
    return e;
  }

  /** A student's own current enrollments (naturally bounded by the term credit load). */
  listForStudent(studentId: string, ctx: RepoContext): Promise<EnrollmentDocument[]> {
    return this.repo.activeForStudent(studentId, ctx);
  }

  /** The enrolled roster of a section (cross-module read for grading; caller authorizes itself). */
  rosterForSection(sectionId: string, ctx: RepoContext): Promise<EnrollmentDocument[]> {
    return this.repo.rosterForSection(sectionId, ctx);
  }

  /** Paginated staff view, filtered by section (roster) or student. */
  list(
    query: PaginationQuery,
    ctx: RepoContext,
    filters: { sectionId?: string; studentId?: string },
  ): Promise<[EnrollmentDocument[], number]> {
    const baseFilter: Record<string, unknown> = { status: 'enrolled' };
    if (filters.sectionId) baseFilter.sectionId = filters.sectionId;
    if (filters.studentId) baseFilter.studentId = filters.studentId;
    return this.repo.list(query, ctx, {
      searchFields: ['sectionCode'],
      sortable: ['sectionCode', 'createdAt'],
      defaultSort: { createdAt: -1 },
      baseFilter,
    });
  }

  /**
   * Register a student in a section. All eligibility checks + the seat reservation + the insert run
   * in one transaction so capacity, duplicates, schedule and credit-load can't be violated by a race.
   */
  async enroll(
    studentId: string,
    sectionId: string,
    ctx: RepoContext,
  ): Promise<EnrollmentDocument> {
    const section = await this.sections.get(sectionId, ctx);
    const term = await this.terms.get(section.termId, ctx);
    if (!REGISTRATION_OPEN.has(term.status)) {
      throw new ValidationError('Registration is not open for this term');
    }
    const student = await this.students.getInternal(studentId, ctx);
    if (!student) throw new NotFoundError('Student not found');
    if (!ENROLLABLE.has(student.status)) {
      throw new ValidationError(`A ${student.status} student cannot enroll`);
    }
    const course = await this.courses.get(section.courseId, ctx);

    try {
      const result = await this.repo.withTransaction(async (session) => {
        const existing = await this.repo.activeForStudentInTerm(
          studentId,
          section.termId,
          ctx,
          session,
        );
        if (existing.some((e) => e.sectionId === sectionId)) {
          return { conflict: 'Already enrolled in this section' } as const;
        }
        if (existing.some((e) => e.courseId === section.courseId)) {
          return { conflict: 'Already enrolled in this course this term' } as const;
        }
        const clash = scheduleClash(section.scheduleSlots, existing);
        if (clash) return { conflict: clash } as const;

        const totalCredits = existing.reduce((sum, e) => sum + e.credits, 0) + course.credits;
        if (totalCredits > MAX_TERM_CREDITS) {
          return {
            invalid: `Enrolling would exceed the ${MAX_TERM_CREDITS}-credit term limit`,
          } as const;
        }

        const reserved = await this.sections.reserveSeat(sectionId, ctx, session);
        if (!reserved) return { conflict: 'Section is full' } as const;

        const doc = await this.repo.insert(
          {
            studentId,
            sectionId,
            courseId: section.courseId,
            termId: section.termId,
            sectionCode: section.sectionCode,
            credits: course.credits,
            scheduleSlots: section.scheduleSlots,
            status: 'enrolled',
          },
          ctx,
          session,
        );
        return { doc } as const;
      });
      if ('conflict' in result) throw new ConflictError(result.conflict);
      if ('invalid' in result) throw new ValidationError(result.invalid);
      return result.doc;
    } catch (err) {
      throw asConflict(err, 'You are already enrolled in this section');
    }
  }

  /** Drop an enrollment within the add/drop window, freeing its seat atomically. */
  async drop(enrollmentId: string, ctx: RepoContext): Promise<EnrollmentDocument> {
    const enrollment = await this.get(enrollmentId, ctx);
    if (enrollment.status === 'dropped') throw new ConflictError('Enrollment is already dropped');
    const term = await this.terms.get(enrollment.termId, ctx);
    if (!REGISTRATION_OPEN.has(term.status)) {
      throw new ValidationError('The add/drop window is closed for this term');
    }
    await this.repo.withTransaction(async (session) => {
      const dropped = await this.repo.markDropped(enrollmentId, ctx, session);
      if (dropped) await this.sections.releaseSeat(enrollment.sectionId, ctx, session);
    });
    return this.get(enrollmentId, ctx);
  }
}

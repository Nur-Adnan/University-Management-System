import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  type PaginationQuery,
  type ScheduleSlot,
  type SectionCreate,
  type SectionUpdate,
} from '@ums/shared';
import { asConflict } from '../database/mongoose.utils';
import type { RepoContext } from '../database/types';
import { TermService } from '../calendar/term.service';
import { CourseService } from '../catalog/course.service';
import { EmployeeService } from '../employees/employee.service';
import { SectionRepository } from './section.repository';
import type { SectionDocument } from './schemas/section.schema';

interface ProposedSchedule {
  room?: string;
  facultyIds: string[];
  slots: ScheduleSlot[];
}

/** Two slots clash if they fall on the same weekday and their [start,end) intervals overlap. */
function overlaps(a: ScheduleSlot, b: ScheduleSlot): boolean {
  return a.day === b.day && a.start < b.end && b.start < a.end;
}

/**
 * First conflict (if any) between a proposed schedule and existing sections in the same term:
 * a room double-booking, or an instructor teaching two places at once. Returns null if clear.
 */
function conflictReason(proposed: ProposedSchedule, existing: SectionDocument[]): string | null {
  for (const other of existing) {
    const shareRoom = Boolean(proposed.room) && proposed.room === other.room;
    const shareFaculty = other.facultyIds.some((f) => proposed.facultyIds.includes(f));
    if (!shareRoom && !shareFaculty) continue;
    for (const a of proposed.slots) {
      for (const b of other.scheduleSlots) {
        if (!overlaps(a, b)) continue;
        return shareRoom
          ? `Room ${proposed.room} is already booked on ${a.day} ${b.start}-${b.end}`
          : `An instructor is already teaching on ${a.day} ${b.start}-${b.end}`;
      }
    }
  }
  return null;
}

@Injectable()
export class SectionService {
  constructor(
    private readonly repo: SectionRepository,
    private readonly courses: CourseService,
    private readonly terms: TermService,
    private readonly employees: EmployeeService,
  ) {}

  list(
    q: PaginationQuery,
    ctx: RepoContext,
    filters: { termId?: string; courseId?: string } = {},
  ): Promise<[SectionDocument[], number]> {
    const baseFilter: Record<string, unknown> = {};
    if (filters.termId) baseFilter.termId = filters.termId;
    if (filters.courseId) baseFilter.courseId = filters.courseId;
    return this.repo.list(q, ctx, {
      searchFields: ['sectionCode'],
      sortable: ['sectionCode', 'capacity', 'createdAt'],
      defaultSort: { sectionCode: 1 },
      baseFilter: Object.keys(baseFilter).length ? baseFilter : undefined,
    });
  }

  async get(id: string, ctx: RepoContext): Promise<SectionDocument> {
    const s = await this.repo.findById(id, ctx);
    if (!s) throw new NotFoundError('Section not found');
    return s;
  }

  private async assertReferences(
    courseId: string,
    termId: string,
    facultyIds: string[],
    ctx: RepoContext,
  ): Promise<void> {
    if (!(await this.courses.exists(courseId, ctx))) {
      throw new ValidationError('courseId does not reference an existing course');
    }
    if (!(await this.terms.exists(termId, ctx))) {
      throw new ValidationError('termId does not reference an existing term');
    }
    const term = await this.terms.get(termId, ctx);
    if (term.status === 'Closed') {
      throw new ValidationError('Cannot schedule a section in a closed term');
    }
    for (const fid of facultyIds) {
      if (!(await this.employees.exists(fid, ctx))) {
        throw new ValidationError(`facultyId ${fid} does not reference an existing employee`);
      }
    }
  }

  async create(input: SectionCreate, ctx: RepoContext): Promise<SectionDocument> {
    await this.assertReferences(input.courseId, input.termId, input.facultyIds, ctx);
    try {
      const result = await this.repo.withTermSchedulingLock(
        input.termId,
        ctx,
        async (existing, session) => {
          const reason = conflictReason(
            { room: input.room, facultyIds: input.facultyIds, slots: input.scheduleSlots },
            existing,
          );
          if (reason) return { conflict: reason } as const;
          return { doc: await this.repo.insert(input, ctx, session) } as const;
        },
      );
      if ('conflict' in result) throw new ConflictError(result.conflict);
      return result.doc;
    } catch (err) {
      throw asConflict(
        err,
        `Section ${input.sectionCode} already exists for this course in this term`,
      );
    }
  }

  async update(id: string, input: SectionUpdate, ctx: RepoContext): Promise<SectionDocument> {
    const section = await this.get(id, ctx);
    const term = await this.terms.get(section.termId, ctx);
    if (term.status === 'Closed') {
      throw new ValidationError('Cannot modify a section in a closed term');
    }
    if (input.facultyIds) {
      for (const fid of input.facultyIds) {
        if (!(await this.employees.exists(fid, ctx))) {
          throw new ValidationError(`facultyId ${fid} does not reference an existing employee`);
        }
      }
    }
    const proposed: ProposedSchedule = {
      room: input.room ?? section.room,
      facultyIds: input.facultyIds ?? section.facultyIds,
      slots: input.scheduleSlots ?? section.scheduleSlots,
    };
    const result = await this.repo.withTermSchedulingLock(
      section.termId,
      ctx,
      async (existing, session) => {
        const reason = conflictReason(
          proposed,
          existing.filter((s) => String(s._id) !== id),
        );
        if (reason) return { conflict: reason } as const;
        await this.repo.applyUpdate(id, input, ctx, session);
        return { ok: true } as const;
      },
    );
    if ('conflict' in result) throw new ConflictError(result.conflict);
    return this.get(id, ctx);
  }

  async remove(id: string, ctx: RepoContext): Promise<void> {
    if (!(await this.repo.softDelete(id, ctx))) throw new NotFoundError('Section not found');
  }

  /** Atomically take a seat within a caller's transaction. Returns the section, or null if full. */
  reserveSeat(
    id: string,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<SectionDocument | null> {
    return this.repo.reserveSeat(id, ctx, session);
  }

  /** Release a seat within a caller's transaction (on drop). */
  releaseSeat(id: string, ctx: RepoContext, session: ClientSession): Promise<void> {
    return this.repo.releaseSeat(id, ctx, session);
  }
}

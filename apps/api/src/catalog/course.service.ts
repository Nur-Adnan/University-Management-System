import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import {
  NotFoundError,
  ValidationError,
  type CourseCreate,
  type CourseUpdate,
  type PaginationQuery,
} from '@ums/shared';
import { asConflict } from '../database/mongoose.utils';
import type { RepoContext } from '../database/types';
import { DepartmentService } from '../org/org.services';
import { CourseRepository } from './course.repository';
import type { CourseDocument } from './schemas/course.schema';

@Injectable()
export class CourseService {
  constructor(
    private readonly repo: CourseRepository,
    private readonly departments: DepartmentService,
  ) {}

  list(
    q: PaginationQuery,
    ctx: RepoContext,
    departmentId?: string,
  ): Promise<[CourseDocument[], number]> {
    return this.repo.list(q, ctx, {
      searchFields: ['code', 'title'],
      sortable: ['code', 'title', 'credits', 'createdAt'],
      defaultSort: { code: 1 },
      baseFilter: departmentId ? { departmentId } : undefined,
    });
  }

  async get(id: string, ctx: RepoContext): Promise<CourseDocument> {
    const c = await this.repo.findById(id, ctx);
    if (!c) throw new NotFoundError('Course not found');
    return c;
  }

  exists(id: string, ctx: RepoContext): Promise<boolean> {
    return this.repo.exists({ _id: id }, ctx);
  }

  async create(input: CourseCreate, ctx: RepoContext): Promise<CourseDocument> {
    if (!(await this.departments.exists(input.departmentId, ctx))) {
      throw new ValidationError('departmentId does not reference an existing department');
    }
    // No self id yet on create — '' never matches, so this only validates prerequisite existence.
    await this.assertAcyclic('', input.prerequisites, ctx);
    try {
      return await this.repo.create(input, ctx);
    } catch (err) {
      throw asConflict(err, `Course code ${input.code} already exists`);
    }
  }

  async update(id: string, input: CourseUpdate, ctx: RepoContext): Promise<CourseDocument> {
    // A prerequisite change spans multiple course docs, so serialize it under the graph lock and
    // re-run the acyclicity DFS against committed state — otherwise two mutually-referencing edges
    // could race in and form a cycle. Non-prerequisite patches touch only this doc: no lock needed.
    if (input.prerequisites) {
      return this.repo.withGraphLock(ctx, async (session) => {
        const c = await this.repo.findByIdInSession(id, ctx, session);
        if (!c) throw new NotFoundError('Course not found');
        await this.assertAcyclic(id, input.prerequisites!, ctx, session);
        Object.assign(c, input);
        try {
          return await c.save({ session });
        } catch (err) {
          throw asConflict(err, 'Course was modified concurrently; please retry');
        }
      });
    }
    const c = await this.get(id, ctx);
    Object.assign(c, input);
    try {
      return await c.save();
    } catch (err) {
      throw asConflict(err, 'Course was modified concurrently; please retry');
    }
  }

  async remove(id: string, ctx: RepoContext): Promise<void> {
    if (!(await this.repo.softDelete(id, ctx))) throw new NotFoundError('Course not found');
  }

  /**
   * DFS over the prerequisite graph starting from `prereqIds`. Validates every referenced course
   * exists and that no path leads back to `courseId` (which would make a course its own transitive
   * prerequisite). On create, `courseId=''` so only existence is checked.
   */
  private async assertAcyclic(
    courseId: string,
    prereqIds: string[],
    ctx: RepoContext,
    session?: ClientSession,
  ): Promise<void> {
    const visited = new Set<string>();
    const stack = [...prereqIds];
    while (stack.length > 0) {
      const current = stack.pop() as string;
      if (current === courseId) {
        throw new ValidationError('prerequisites would create a cycle');
      }
      if (visited.has(current)) continue;
      visited.add(current);
      // In the graph lock (update), read via the session so committed edges are visible.
      const course = session
        ? await this.repo.findByIdInSession(current, ctx, session)
        : await this.repo.findById(current, ctx);
      if (!course)
        throw new ValidationError(`prerequisite ${current} does not reference an existing course`);
      stack.push(...course.prerequisites);
    }
  }
}

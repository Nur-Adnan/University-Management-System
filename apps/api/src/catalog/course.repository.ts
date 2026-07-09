import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { BaseRepository } from '../database/base.repository';
import type { RepoContext } from '../database/types';
import { COURSE_PREREQ_LOCK, Course, type CourseDocument } from './schemas/course.schema';

interface CoursePrereqLockDocument {
  tenantId: string;
  seq: number;
}

/** The only place that touches the courses + prerequisite-graph-lock collections. */
@Injectable()
export class CourseRepository extends BaseRepository<CourseDocument> {
  constructor(
    @InjectModel(Course.name) model: Model<CourseDocument>,
    @InjectModel(COURSE_PREREQ_LOCK) private readonly locks: Model<CoursePrereqLockDocument>,
  ) {
    super(model);
  }

  /** Scoped read that honours a transaction session, so a DFS inside the graph lock sees committed state. */
  findByIdInSession(
    id: string,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<CourseDocument | null> {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.model
      .findOne(this.scope(ctx, { _id: id }))
      .session(session)
      .exec();
  }

  /**
   * Run `fn` inside a transaction that first `$inc`s the per-tenant prerequisite-graph lock, so two
   * concurrent prerequisite writes serialize: the loser retries and re-reads the winner's committed
   * edges before its own acyclicity check (mirrors `CurriculumRepository.activate`).
   */
  async withGraphLock<T>(ctx: RepoContext, fn: (session: ClientSession) => Promise<T>): Promise<T> {
    return this.withTransaction(async (session) => {
      await this.locks
        .updateOne(
          { tenantId: ctx.tenantId },
          { $inc: { seq: 1 }, $setOnInsert: { tenantId: ctx.tenantId } },
          { upsert: true, session },
        )
        .exec();
      return fn(session);
    });
  }
}

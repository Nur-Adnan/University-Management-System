import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BaseRepository } from '../database/base.repository';
import type { RepoContext } from '../database/types';
import {
  CURRICULUM_ACTIVATION_LOCK,
  Curriculum,
  type CurriculumDocument,
  Department,
  type DepartmentDocument,
  Faculty,
  type FacultyDocument,
  Program,
  type ProgramDocument,
} from './org.schemas';

interface CurriculumLockDocument {
  tenantId: string;
  programId: string;
  seq: number;
}

@Injectable()
export class FacultyRepository extends BaseRepository<FacultyDocument> {
  constructor(@InjectModel(Faculty.name) model: Model<FacultyDocument>) {
    super(model);
  }
}

@Injectable()
export class DepartmentRepository extends BaseRepository<DepartmentDocument> {
  constructor(@InjectModel(Department.name) model: Model<DepartmentDocument>) {
    super(model);
  }
}

@Injectable()
export class ProgramRepository extends BaseRepository<ProgramDocument> {
  constructor(@InjectModel(Program.name) model: Model<ProgramDocument>) {
    super(model);
  }
}

@Injectable()
export class CurriculumRepository extends BaseRepository<CurriculumDocument> {
  constructor(
    @InjectModel(Curriculum.name) model: Model<CurriculumDocument>,
    @InjectModel(CURRICULUM_ACTIVATION_LOCK) private readonly locks: Model<CurriculumLockDocument>,
  ) {
    super(model);
  }

  /** Next version number for a program (max existing + 1). Concurrent ties are caught by the index. */
  async nextVersion(programId: string, ctx: RepoContext): Promise<number> {
    const top = await this.model
      .findOne(this.scope(ctx, { programId }))
      .sort({ version: -1 })
      .exec();
    return (top?.version ?? 0) + 1;
  }

  /**
   * Atomically make `id` the single active version for `programId` (archive any other active).
   * Serialized per-program via a lock doc `$inc`ed first: two draft versions activating
   * concurrently would otherwise touch two distinct documents with no shared row to write-conflict
   * on, letting both commit as active. The loser here retries and re-archives the winner instead.
   */
  async activate(id: string, programId: string, ctx: RepoContext): Promise<boolean> {
    return this.withTransaction(async (session) => {
      await this.locks
        .updateOne(
          { tenantId: ctx.tenantId, programId },
          { $inc: { seq: 1 }, $setOnInsert: { tenantId: ctx.tenantId, programId } },
          { upsert: true, session },
        )
        .exec();
      await this.model
        .updateMany(
          this.scope(ctx, { programId, status: 'active', _id: { $ne: id } }),
          { $set: { status: 'archived' } },
          { session },
        )
        .exec();
      const res = await this.model
        .updateOne(this.scope(ctx, { _id: id }), { $set: { status: 'active' } }, { session })
        .exec();
      return res.matchedCount > 0;
    });
  }
}

import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { StudentStanding, StudentStatus } from '@ums/shared';
import { BaseRepository } from '../database/base.repository';
import type { StatusEventDocument } from '../database/status-event.schema';
import type { RepoContext } from '../database/types';
import {
  STUDENT_STANDING_EVENT,
  STUDENT_STATUS_EVENT,
  Student,
  type StudentDocument,
} from './schemas/student.schema';

/** The only place that touches the students + student status/standing history collections. */
@Injectable()
export class StudentRepository extends BaseRepository<StudentDocument> {
  constructor(
    @InjectModel(Student.name) model: Model<StudentDocument>,
    @InjectModel(STUDENT_STATUS_EVENT) private readonly statusEvents: Model<StatusEventDocument>,
    @InjectModel(STUDENT_STANDING_EVENT)
    private readonly standingEvents: Model<StatusEventDocument>,
  ) {
    super(model);
  }

  /** Atomic status transition + append-only event. `status: from` guard prevents lost updates. */
  async transitionStatus(
    id: string,
    from: StudentStatus,
    to: StudentStatus,
    reason: string | undefined,
    ctx: RepoContext,
  ): Promise<StudentDocument | null> {
    return this.withTransaction(async (session) => {
      const res = await this.model
        .updateOne(
          this.scope(ctx, { _id: id, status: from }),
          { $set: { status: to } },
          { session },
        )
        .exec();
      if (res.matchedCount === 0) return null;
      await this.statusEvents.create(
        [{ subjectId: id, from, to, reason, by: ctx.userId, tenantId: ctx.tenantId }],
        { session },
      );
      return this.model
        .findOne(this.scope(ctx, { _id: id }))
        .session(session)
        .exec();
    });
  }

  /** Atomic standing transition + append-only event. `standing: from` guard prevents lost updates. */
  async transitionStanding(
    id: string,
    from: StudentStanding,
    to: StudentStanding,
    reason: string | undefined,
    ctx: RepoContext,
  ): Promise<StudentDocument | null> {
    return this.withTransaction(async (session) => {
      const res = await this.model
        .updateOne(
          this.scope(ctx, { _id: id, standing: from }),
          { $set: { standing: to } },
          { session },
        )
        .exec();
      if (res.matchedCount === 0) return null;
      await this.standingEvents.create(
        [{ subjectId: id, from, to, reason, by: ctx.userId, tenantId: ctx.tenantId }],
        { session },
      );
      return this.model
        .findOne(this.scope(ctx, { _id: id }))
        .session(session)
        .exec();
    });
  }

  /** Map studentId -> personId for the given ids (missing / soft-deleted ids are simply absent). */
  async personIdsByIds(ids: string[], ctx: RepoContext): Promise<Map<string, string>> {
    const valid = ids.filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return new Map();
    const rows = await this.model
      .find(this.scope(ctx, { _id: { $in: valid } }))
      .select('personId')
      .exec();
    return new Map(rows.map((r) => [String(r._id), r.personId]));
  }

  statusHistory(id: string, ctx: RepoContext): Promise<StatusEventDocument[]> {
    return this.statusEvents
      .find({ subjectId: id, tenantId: ctx.tenantId })
      .sort({ createdAt: 1 })
      .exec();
  }

  standingHistory(id: string, ctx: RepoContext): Promise<StatusEventDocument[]> {
    return this.standingEvents
      .find({ subjectId: id, tenantId: ctx.tenantId })
      .sort({ createdAt: 1 })
      .exec();
  }
}

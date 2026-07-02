import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import type { SectionUpdate } from '@ums/shared';
import { BaseRepository } from '../database/base.repository';
import type { RepoContext } from '../database/types';
import { SECTION_SCHEDULING_LOCK, Section, type SectionDocument } from './schemas/section.schema';

interface SectionLockDocument {
  tenantId: string;
  termId: string;
  seq: number;
}

/** The only place that touches the sections + section scheduling-lock collections. */
@Injectable()
export class SectionRepository extends BaseRepository<SectionDocument> {
  constructor(
    @InjectModel(Section.name) model: Model<SectionDocument>,
    @InjectModel(SECTION_SCHEDULING_LOCK) private readonly locks: Model<SectionLockDocument>,
  ) {
    super(model);
  }

  /**
   * Run `fn` inside a transaction that first acquires a per-term serialization point (the lock doc
   * `$inc`), then hands `fn` the term's current sections + the session. Two concurrent writers to
   * the same term collide on the lock, so the loser retries and sees the winner's committed section
   * — making the interval-overlap conflict check correct under concurrency.
   */
  async withTermSchedulingLock<T>(
    termId: string,
    ctx: RepoContext,
    fn: (existing: SectionDocument[], session: ClientSession) => Promise<T>,
  ): Promise<T> {
    return this.withTransaction(async (session) => {
      await this.locks
        .updateOne(
          { tenantId: ctx.tenantId, termId },
          { $inc: { seq: 1 }, $setOnInsert: { tenantId: ctx.tenantId, termId } },
          { upsert: true, session },
        )
        .exec();
      const existing = await this.model.find(this.scope(ctx, { termId })).session(session).exec();
      return fn(existing, session);
    });
  }

  async insert(
    data: Record<string, unknown>,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<SectionDocument> {
    const created = await this.model.create(
      [
        {
          ...data,
          tenantId: ctx.tenantId,
          campusId: data.campusId ?? ctx.campusId,
          createdBy: ctx.userId,
        },
      ] as unknown as SectionDocument[],
      { session },
    );
    return created[0] as SectionDocument;
  }

  applyUpdate(
    id: string,
    data: SectionUpdate,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<unknown> {
    return this.model.updateOne(this.scope(ctx, { _id: id }), { $set: data }, { session }).exec();
  }

  /**
   * Atomically take a seat: a single guarded `findOneAndUpdate` that only increments while
   * `seatsTaken < capacity`. Returns the updated section, or null if it was already full. The guard
   * lives in the query, so even under a concurrent retry the check and the increment are atomic —
   * two registrations can never take the same last seat (the canonical overbooking invariant).
   */
  reserveSeat(
    id: string,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<SectionDocument | null> {
    return this.model
      .findOneAndUpdate(
        this.scope(ctx, { _id: id, $expr: { $lt: ['$seatsTaken', '$capacity'] } }),
        { $inc: { seatsTaken: 1 } },
        { session, returnDocument: 'after' },
      )
      .exec();
  }

  async releaseSeat(id: string, ctx: RepoContext, session: ClientSession): Promise<void> {
    await this.model
      .updateOne(
        this.scope(ctx, { _id: id, seatsTaken: { $gt: 0 } }),
        { $inc: { seatsTaken: -1 } },
        { session },
      )
      .exec();
  }
}

import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { BaseRepository } from '../database/base.repository';
import type { RepoContext } from '../database/types';
import {
  ENROLLMENT_SCHEDULING_LOCK,
  Enrollment,
  type EnrollmentDocument,
} from './schemas/enrollment.schema';

interface EnrollmentLockDocument {
  tenantId: string;
  studentId: string;
  termId: string;
  seq: number;
}

/** The only place that touches the enrollments + enrollment scheduling-lock collections. */
@Injectable()
export class EnrollmentRepository extends BaseRepository<EnrollmentDocument> {
  constructor(
    @InjectModel(Enrollment.name) model: Model<EnrollmentDocument>,
    @InjectModel(ENROLLMENT_SCHEDULING_LOCK) private readonly locks: Model<EnrollmentLockDocument>,
  ) {
    super(model);
  }

  /**
   * Run `fn` inside a transaction that first acquires a per-(student, term) serialization point
   * (the lock doc `$inc`), then hands `fn` the student's currently-enrolled rows in that term. Two
   * concurrent enroll attempts for the same student collide on the lock, so the loser retries and
   * re-reads the winner's committed enrollment — making the credit-cap and schedule-overlap checks
   * correct under concurrency (mirrors `SectionRepository.withTermSchedulingLock`).
   */
  async withStudentTermLock<T>(
    studentId: string,
    termId: string,
    ctx: RepoContext,
    fn: (existing: EnrollmentDocument[], session: ClientSession) => Promise<T>,
  ): Promise<T> {
    return this.withTransaction(async (session) => {
      await this.locks
        .updateOne(
          { tenantId: ctx.tenantId, studentId, termId },
          { $inc: { seq: 1 }, $setOnInsert: { tenantId: ctx.tenantId, studentId, termId } },
          { upsert: true, session },
        )
        .exec();
      const existing = await this.model
        .find(this.scope(ctx, { studentId, termId, status: 'enrolled' }))
        .session(session)
        .exec();
      return fn(existing, session);
    });
  }

  /** All of a student's currently-enrolled rows (for "my enrollments"). */
  activeForStudent(studentId: string, ctx: RepoContext): Promise<EnrollmentDocument[]> {
    return this.model
      .find(this.scope(ctx, { studentId, status: 'enrolled' }))
      .sort({ createdAt: -1 })
      .exec();
  }

  /** The enrolled roster of a section. */
  rosterForSection(sectionId: string, ctx: RepoContext): Promise<EnrollmentDocument[]> {
    return this.model
      .find(this.scope(ctx, { sectionId, status: 'enrolled' }))
      .sort({ createdAt: 1 })
      .exec();
  }

  async insert(
    data: Record<string, unknown>,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<EnrollmentDocument> {
    const created = await this.model.create(
      [
        {
          ...data,
          tenantId: ctx.tenantId,
          campusId: data.campusId ?? ctx.campusId,
          createdBy: ctx.userId,
        },
      ] as unknown as EnrollmentDocument[],
      { session },
    );
    return created[0] as EnrollmentDocument;
  }

  /** Mark an enrolled row dropped (guarded on status:'enrolled' so a double-drop is a no-op). */
  async markDropped(id: string, ctx: RepoContext, session: ClientSession): Promise<boolean> {
    const res = await this.model
      .updateOne(
        this.scope(ctx, { _id: id, status: 'enrolled' }),
        { $set: { status: 'dropped', droppedAt: new Date() } },
        { session },
      )
      .exec();
    return res.matchedCount > 0;
  }
}

import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import type { GradeStatus } from '@ums/shared';
import { BaseRepository } from '../database/base.repository';
import { isDuplicateKeyError } from '../database/mongoose.utils';
import type { RepoContext } from '../database/types';
import { Grade, type GradeDocument } from './schemas/grade.schema';

/** Fields captured on a grade submission (identity is denormalized once, on insert). */
export interface GradeSubmission {
  enrollmentId: string;
  studentId: string;
  sectionId: string;
  courseId: string;
  termId: string;
  termName: string;
  courseCode: string;
  courseTitle: string;
  credits: number;
  letter: string;
  points: number;
}

/** The only place that touches the grades collection. */
@Injectable()
export class GradeRepository extends BaseRepository<GradeDocument> {
  constructor(@InjectModel(Grade.name) model: Model<GradeDocument>) {
    super(model);
  }

  findByEnrollment(enrollmentId: string, ctx: RepoContext): Promise<GradeDocument | null> {
    return this.findOne({ enrollmentId }, ctx);
  }

  /**
   * Insert (or update-while-not-published) the grade for an enrollment. The unique index on
   * `enrollmentId` makes concurrent first-time submits race to a single document: the loser gets a
   * duplicate-key error and retries as a plain update, so there is always exactly one grade.
   */
  async upsertSubmission(data: GradeSubmission, ctx: RepoContext): Promise<GradeDocument> {
    const filter = this.scope(ctx, {
      enrollmentId: data.enrollmentId,
      status: { $ne: 'published' },
    });
    const set = { letter: data.letter, points: data.points, status: 'submitted' as const };
    const setOnInsert = {
      enrollmentId: data.enrollmentId,
      studentId: data.studentId,
      sectionId: data.sectionId,
      courseId: data.courseId,
      termId: data.termId,
      termName: data.termName,
      courseCode: data.courseCode,
      courseTitle: data.courseTitle,
      credits: data.credits,
      publishedAt: null,
      tenantId: ctx.tenantId,
      campusId: ctx.campusId,
      createdBy: ctx.userId,
    };
    try {
      const doc = await this.model
        .findOneAndUpdate(
          filter,
          { $set: set, $setOnInsert: setOnInsert },
          { upsert: true, returnDocument: 'after' },
        )
        .exec();
      return doc as GradeDocument;
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
      // A concurrent submit inserted first — the row now exists, so update it in place.
      const retried = await this.model
        .findOneAndUpdate(filter, { $set: set }, { returnDocument: 'after' })
        .exec();
      if (retried) return retried;
      throw err;
    }
  }

  /** All grades of a section (optionally a single status), oldest first — the gradebook / roster. */
  forSection(sectionId: string, ctx: RepoContext, status?: GradeStatus): Promise<GradeDocument[]> {
    const extra = status ? { sectionId, status } : { sectionId };
    return this.model.find(this.scope(ctx, extra)).sort({ createdAt: 1 }).exec();
  }

  /** Flip every submitted grade in a section to published (idempotent; guarded on status). */
  async markSectionPublished(sectionId: string, ctx: RepoContext): Promise<number> {
    const res = await this.model
      .updateMany(this.scope(ctx, { sectionId, status: 'submitted' }), {
        $set: { status: 'published', publishedAt: new Date() },
      })
      .exec();
    return res.modifiedCount;
  }

  /** A student's published grades, ordered by term then submission — the transcript source. */
  publishedForStudent(studentId: string, ctx: RepoContext): Promise<GradeDocument[]> {
    return this.model
      .find(this.scope(ctx, { studentId, status: 'published' }))
      .sort({ termId: 1, createdAt: 1 })
      .exec();
  }
}

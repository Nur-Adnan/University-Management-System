import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { BaseRepository } from '../database/base.repository';
import type { RepoContext } from '../database/types';
import { Enrollment, type EnrollmentDocument } from './schemas/enrollment.schema';

/** The only place that touches the enrollments collection. */
@Injectable()
export class EnrollmentRepository extends BaseRepository<EnrollmentDocument> {
  constructor(@InjectModel(Enrollment.name) model: Model<EnrollmentDocument>) {
    super(model);
  }

  /** A student's currently-enrolled rows for a term (read inside the enroll transaction). */
  activeForStudentInTerm(
    studentId: string,
    termId: string,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<EnrollmentDocument[]> {
    return this.model
      .find(this.scope(ctx, { studentId, termId, status: 'enrolled' }))
      .session(session)
      .exec();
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

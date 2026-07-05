import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';
import { ENROLLMENT_STATUSES, type EnrollmentStatus, type ScheduleSlot } from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

/** Per-(student, term) serialization point for the credit-cap/schedule-overlap invariant. */
export const ENROLLMENT_SCHEDULING_LOCK = 'EnrollmentSchedulingLock';

export type EnrollmentDocument = DocOf<Enrollment>;

/**
 * A student's registration in a section for a term. `scheduleSlots` + `credits` are denormalized
 * from the section at enroll time so time-conflict and credit-load checks read only enrollments.
 */
@Schema({ timestamps: true, collection: 'enrollments', optimisticConcurrency: true })
export class Enrollment {
  @Prop({ required: true, index: true }) studentId!: string;
  @Prop({ required: true, index: true }) sectionId!: string;
  @Prop({ required: true, index: true }) courseId!: string;
  @Prop({ required: true, index: true }) termId!: string;
  @Prop({ required: true }) sectionCode!: string;
  @Prop({ required: true }) credits!: number;
  @Prop({ type: [{ day: String, start: String, end: String }], default: [], _id: false })
  scheduleSlots!: ScheduleSlot[];
  @Prop({
    required: true,
    type: String,
    enum: ENROLLMENT_STATUSES,
    default: 'enrolled',
    index: true,
  })
  status!: EnrollmentStatus;
  @Prop({ type: Date, default: null }) droppedAt!: Date | null;
}

export const EnrollmentSchema = SchemaFactory.createForClass(Enrollment);
applyBaseSchema(EnrollmentSchema);
// Partial-unique on status:'enrolled' so a dropped enrollment doesn't block re-enrolling.
uniqueWhenActive(
  EnrollmentSchema,
  { tenantId: 1, studentId: 1, sectionId: 1 },
  { status: 'enrolled' },
);
uniqueWhenActive(
  EnrollmentSchema,
  { tenantId: 1, studentId: 1, courseId: 1, termId: 1 },
  { status: 'enrolled' },
);
EnrollmentSchema.index({ tenantId: 1, sectionId: 1, status: 1 });
EnrollmentSchema.index({ tenantId: 1, studentId: 1, termId: 1, status: 1 });

/**
 * A tiny coordination doc per (tenant, student, term). Concurrent enroll attempts for the same
 * student in the same term all `$inc` the same lock document inside their transaction, forcing a
 * write-write conflict so the loser retries and re-reads the winner's committed enrollment before
 * its own credit-cap / schedule-overlap check — the same pattern `SectionSchedulingLock` uses for
 * room/instructor conflicts, applied to the student-level invariant (which touches no shared
 * section document, so it would otherwise have no serialization point at all).
 */
export function buildEnrollmentLockSchema(): MongooseSchema {
  const schema = new MongooseSchema({
    tenantId: { type: String, required: true },
    studentId: { type: String, required: true },
    termId: { type: String, required: true },
    seq: { type: Number, default: 0 },
  });
  schema.index({ tenantId: 1, studentId: 1, termId: 1 }, { unique: true });
  return schema;
}

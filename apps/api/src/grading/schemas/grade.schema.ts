import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { GRADE_LETTERS, GRADE_STATUSES, type GradeLetter, type GradeStatus } from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

export type GradeDocument = DocOf<Grade>;

/**
 * A student's grade for one enrollment. `courseCode`/`courseTitle`/`credits` are denormalized from
 * the course/enrollment at submit time so the transcript reads only grades (no joins). A published
 * grade is immutable (append-only academic history) — corrections would be explicit future events.
 */
@Schema({ timestamps: true, collection: 'grades', optimisticConcurrency: true })
export class Grade {
  @Prop({ required: true, index: true }) enrollmentId!: string;
  @Prop({ required: true, index: true }) studentId!: string;
  @Prop({ required: true, index: true }) sectionId!: string;
  @Prop({ required: true, index: true }) courseId!: string;
  @Prop({ required: true, index: true }) termId!: string;
  @Prop({ required: true }) termName!: string;
  @Prop({ required: true }) courseCode!: string;
  @Prop({ required: true }) courseTitle!: string;
  @Prop({ required: true }) credits!: number;
  @Prop({ required: true, type: String, enum: GRADE_LETTERS }) letter!: GradeLetter;
  @Prop({ required: true }) points!: number;
  @Prop({ required: true, type: String, enum: GRADE_STATUSES, default: 'submitted', index: true })
  status!: GradeStatus;
  @Prop({ type: Date, default: null }) publishedAt!: Date | null;
}

export const GradeSchema = SchemaFactory.createForClass(Grade);
applyBaseSchema(GradeSchema);
// Exactly one grade per enrollment (partial so a soft-deleted grade frees the slot).
uniqueWhenActive(GradeSchema, { tenantId: 1, enrollmentId: 1 });
// Transcript / prerequisite reads (a student's published grades) and the section gradebook / publish.
GradeSchema.index({ tenantId: 1, studentId: 1, status: 1 });
GradeSchema.index({ tenantId: 1, studentId: 1, courseId: 1, status: 1 });
GradeSchema.index({ tenantId: 1, sectionId: 1, status: 1 });

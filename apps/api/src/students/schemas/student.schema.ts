import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import {
  STUDENT_STANDINGS,
  STUDENT_STATUSES,
  type StudentStanding,
  type StudentStatus,
} from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

export const STUDENT_STATUS_EVENT = 'StudentStatusEvent';
export const STUDENT_STANDING_EVENT = 'StudentStandingEvent';

export type StudentDocument = DocOf<Student>;

@Schema({ timestamps: true, collection: 'students', optimisticConcurrency: true })
export class Student {
  @Prop({ required: true, index: true }) personId!: string;
  @Prop({ required: true }) studentNo!: string;
  @Prop({ required: true, index: true }) programId!: string;
  @Prop({ required: true }) batch!: string;
  @Prop({ required: true, index: true }) admissionTermId!: string;
  @Prop({ type: String, default: null, index: true }) advisorId!: string | null;
  @Prop({ required: true, type: String, enum: STUDENT_STATUSES, default: 'active', index: true })
  status!: StudentStatus;
  @Prop({ required: true, type: String, enum: STUDENT_STANDINGS, default: 'good', index: true })
  standing!: StudentStanding;
}

export const StudentSchema = SchemaFactory.createForClass(Student);
applyBaseSchema(StudentSchema);
uniqueWhenActive(StudentSchema, { tenantId: 1, studentNo: 1 });
// One active student per person (the 1:1 Person↔Student link).
uniqueWhenActive(StudentSchema, { tenantId: 1, personId: 1 });
StudentSchema.index({ tenantId: 1, programId: 1, batch: 1 });
StudentSchema.index({ tenantId: 1, advisorId: 1 });
StudentSchema.index({ tenantId: 1, status: 1 });

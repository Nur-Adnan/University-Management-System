import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';
import type { ScheduleSlot } from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

/** Per-term serialization point for schedule-conflict checks (offerings-owned). */
export const SECTION_SCHEDULING_LOCK = 'SectionSchedulingLock';

export type SectionDocument = DocOf<Section>;

@Schema({ timestamps: true, collection: 'sections', optimisticConcurrency: true })
export class Section {
  @Prop({ required: true, index: true }) courseId!: string;
  @Prop({ required: true, index: true }) termId!: string;
  @Prop({ required: true }) sectionCode!: string;
  @Prop({ type: [String], default: [], index: true }) facultyIds!: string[];
  @Prop({ required: true }) capacity!: number;
  // Denormalized occupancy — incremented on enroll, decremented on drop (guarded, in a transaction).
  @Prop({ required: true, default: 0 }) seatsTaken!: number;
  @Prop({ type: String }) room?: string;
  @Prop({ type: [{ day: String, start: String, end: String }], default: [], _id: false })
  scheduleSlots!: ScheduleSlot[];
}

export const SectionSchema = SchemaFactory.createForClass(Section);
applyBaseSchema(SectionSchema);
// One sectionCode per (course, term); partial so a soft-deleted section frees its code.
uniqueWhenActive(SectionSchema, { tenantId: 1, termId: 1, courseId: 1, sectionCode: 1 });
SectionSchema.index({ tenantId: 1, termId: 1, courseId: 1 });
SectionSchema.index({ tenantId: 1, room: 1, termId: 1 });
SectionSchema.index({ tenantId: 1, facultyIds: 1 });

/**
 * A tiny coordination doc per (tenant, term). Concurrent section writes in the same term all
 * `$inc` the same lock document inside their transaction, forcing a write-write conflict so the
 * loser retries and re-reads the winner's committed section before its own conflict check.
 */
export function buildSectionLockSchema(): MongooseSchema {
  const schema = new MongooseSchema({
    tenantId: { type: String, required: true },
    termId: { type: String, required: true },
    seq: { type: Number, default: 0 },
  });
  schema.index({ tenantId: 1, termId: 1 }, { unique: true });
  return schema;
}

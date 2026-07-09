import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

export type CourseDocument = DocOf<Course>;

/**
 * Per-tenant serialization point for prerequisite-graph writes. The acyclicity invariant spans
 * multiple course documents (A->B->A touches two docs neither writer both touches), so it needs a
 * shared row to write-conflict on — the same pattern as the section/curriculum locks.
 */
export const COURSE_PREREQ_LOCK = 'CoursePrereqLock';

@Schema({ timestamps: true, collection: 'courses', optimisticConcurrency: true })
export class Course {
  @Prop({ required: true }) code!: string;
  @Prop({ required: true }) title!: string;
  @Prop({ required: true }) credits!: number;
  @Prop({ required: true, index: true }) departmentId!: string;
  @Prop() description?: string;
  @Prop({ default: false }) isLab!: boolean;
  // Prerequisite course ids (same bounded context). Multikey index for reverse-dependency lookups.
  @Prop({ type: [String], default: [], index: true }) prerequisites!: string[];
}

export const CourseSchema = SchemaFactory.createForClass(Course);
applyBaseSchema(CourseSchema);
uniqueWhenActive(CourseSchema, { tenantId: 1, code: 1 });
CourseSchema.index({ tenantId: 1, departmentId: 1 });
CourseSchema.index({ tenantId: 1, title: 1 });

/** One lock row per tenant — prerequisite edits are rare admin ops, so a graph-wide lock is fine. */
export function buildCoursePrereqLockSchema(): MongooseSchema {
  const schema = new MongooseSchema({
    tenantId: { type: String, required: true },
    seq: { type: Number, default: 0 },
  });
  schema.index({ tenantId: 1 }, { unique: true });
  return schema;
}

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

export type CourseDocument = DocOf<Course>;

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

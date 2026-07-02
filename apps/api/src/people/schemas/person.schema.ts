import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { GENDERS, type Gender } from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

export type PersonDocument = DocOf<Person>;

/**
 * A human being — distinct from Student/Employee/User (CLAUDE.md §4). Holds no roles and no login;
 * the role documents link back by `personId`. `nationalId` is sensitive PII (redacted in audit).
 */
@Schema({ timestamps: true, collection: 'people', optimisticConcurrency: true })
export class Person {
  @Prop({ required: true }) fullName!: string;
  @Prop({ type: Date }) dateOfBirth?: Date;
  @Prop({ type: String, enum: GENDERS }) gender?: Gender;
  // Optional + NO default: absent (not null) when unknown, so the partial unique index ignores it.
  @Prop({ type: String }) nationalId?: string;
  @Prop({ type: String }) email?: string;
  @Prop({ type: String }) phone?: string;
  @Prop({ type: String }) address?: string;
}

export const PersonSchema = SchemaFactory.createForClass(Person);
applyBaseSchema(PersonSchema);
// Unique nationalId per tenant, but ONLY among non-deleted persons that actually have one.
uniqueWhenActive(PersonSchema, { tenantId: 1, nationalId: 1 }, { nationalId: { $exists: true } });
PersonSchema.index({ tenantId: 1, fullName: 1 });

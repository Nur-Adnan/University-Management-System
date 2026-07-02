import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { TERM_STATUSES, TERM_TYPES, type TermStatus, type TermType } from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

export type TermDocument = DocOf<Term>;

/** An academic term/semester with a forward-only lifecycle (CLAUDE.md append-only history). */
@Schema({ timestamps: true, collection: 'terms', optimisticConcurrency: true })
export class Term {
  @Prop({ required: true }) name!: string;
  @Prop({ required: true }) year!: number;
  @Prop({ required: true, type: String, enum: TERM_TYPES }) type!: TermType;
  @Prop({ required: true, type: String, enum: TERM_STATUSES, default: 'Planned', index: true })
  status!: TermStatus;
  @Prop({ required: true }) startDate!: Date;
  @Prop({ required: true }) endDate!: Date;
  @Prop({ required: true }) registrationStart!: Date;
  @Prop({ required: true }) registrationEnd!: Date;
  @Prop({ required: true }) addDropStart!: Date;
  @Prop({ required: true }) addDropEnd!: Date;
}

export const TermSchema = SchemaFactory.createForClass(Term);
applyBaseSchema(TermSchema);
// One term per (year, type) per tenant — partial so a soft-deleted term frees the slot for re-use.
uniqueWhenActive(TermSchema, { tenantId: 1, year: 1, type: 1 });
TermSchema.index({ tenantId: 1, status: 1 });
TermSchema.index({ tenantId: 1, startDate: 1 });

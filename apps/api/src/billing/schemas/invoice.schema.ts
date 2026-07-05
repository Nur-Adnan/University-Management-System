import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { INVOICE_STATUSES, type InvoiceStatus, type LineItem } from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import type { DocOf } from '../../database/types';

export type InvoiceDocument = DocOf<Invoice>;

/**
 * Invoicing only (CLAUDE.md §4) — NOT the General Ledger (no double-entry/chart of accounts; that
 * storage decision is a separate STOP-and-ask). `totalAmountCents` is always server-computed from
 * `lineItems` (never client-supplied) so the two can never drift. All money is integer cents.
 */
@Schema({ timestamps: true, collection: 'invoices', optimisticConcurrency: true })
export class Invoice {
  @Prop({ required: true, index: true }) studentId!: string;
  @Prop({ required: true, index: true }) termId!: string;
  @Prop({ required: true }) dueDate!: Date;
  @Prop({ type: [{ description: String, amountCents: Number }], required: true, _id: false })
  lineItems!: LineItem[];
  @Prop({ required: true }) totalAmountCents!: number;
  @Prop({ required: true, default: 0 }) amountPaidCents!: number;
  @Prop({ required: true, type: String, enum: INVOICE_STATUSES, default: 'issued', index: true })
  status!: InvoiceStatus;
}

export const InvoiceSchema = SchemaFactory.createForClass(Invoice);
applyBaseSchema(InvoiceSchema);
InvoiceSchema.index({ tenantId: 1, studentId: 1, status: 1 });
InvoiceSchema.index({ tenantId: 1, termId: 1 });

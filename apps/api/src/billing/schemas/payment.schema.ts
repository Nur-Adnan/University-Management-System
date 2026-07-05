import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { PAYMENT_METHODS, type PaymentMethod } from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

export type PaymentDocument = DocOf<Payment>;

/**
 * A staff-entered record that money was received against an invoice (cash/bank transfer/other) —
 * NOT a payment-gateway transaction (no card data, no webhook). Append-only: never updated once
 * inserted. `idempotencyKey` makes a retried record-payment request return the original instead of
 * double-applying it (CLAUDE.md §8).
 */
@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: 'payments' })
export class Payment {
  @Prop({ required: true, index: true }) invoiceId!: string;
  @Prop({ required: true, index: true }) studentId!: string;
  @Prop({ required: true }) amountCents!: number;
  @Prop({ required: true, type: String, enum: PAYMENT_METHODS }) method!: PaymentMethod;
  @Prop({ type: String }) reference?: string;
  @Prop({ required: true }) idempotencyKey!: string;
}

export const PaymentSchema = SchemaFactory.createForClass(Payment);
applyBaseSchema(PaymentSchema);
uniqueWhenActive(PaymentSchema, { tenantId: 1, idempotencyKey: 1 });
PaymentSchema.index({ tenantId: 1, invoiceId: 1 });

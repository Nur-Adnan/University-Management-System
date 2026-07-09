import { z } from 'zod';
import { isoDate, objectIdSchema, shortText } from './common';

/**
 * All money is integer minor units (cents) — never a float, to avoid rounding drift in a domain
 * where correctness is non-negotiable. `amountCents` names every monetary field.
 *
 * This is invoicing only (CLAUDE.md §4: "Billing/Invoicing lives in Mongo" — settled). It is
 * deliberately NOT the General Ledger (no double-entry, no chart of accounts — that storage
 * decision is a separate STOP-and-ask) and does NOT integrate a payment gateway/webhook — `Payment`
 * here is a staff-entered record that money was received (cash/bank transfer/other), not a live
 * money-movement flow.
 */
export const lineItemSchema = z
  .object({
    description: shortText,
    amountCents: z.number().int().positive(),
  })
  .strict();
export type LineItem = z.infer<typeof lineItemSchema>;

/** Sum of every line item's amountCents. Pure — the single source of truth for an invoice total. */
export function sumLineItems(items: LineItem[]): number {
  return items.reduce((sum, i) => sum + i.amountCents, 0);
}

export const INVOICE_STATUSES = ['issued', 'partially_paid', 'paid', 'void'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const invoiceCreateSchema = z
  .object({
    studentId: objectIdSchema,
    termId: objectIdSchema,
    dueDate: z.coerce.date(),
    lineItems: z.array(lineItemSchema).min(1, 'An invoice needs at least one line item'),
  })
  .strict();

/** `idempotencyKey` makes a retried request return the original payment instead of double-applying it. */
export const recordPaymentSchema = z
  .object({
    amountCents: z.number().int().positive(),
    method: z.enum(PAYMENT_METHODS),
    reference: shortText.optional(),
    idempotencyKey: z.string().trim().min(1).max(128),
  })
  .strict();

export const invoiceViewSchema = z.object({
  id: z.string(),
  studentId: z.string(),
  termId: z.string(),
  dueDate: isoDate,
  lineItems: z.array(lineItemSchema),
  totalAmountCents: z.number(),
  amountPaidCents: z.number(),
  status: z.enum(INVOICE_STATUSES),
  createdAt: isoDate,
});

export const paymentViewSchema = z.object({
  id: z.string(),
  invoiceId: z.string(),
  amountCents: z.number(),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().optional(),
  createdAt: isoDate,
});

export type InvoiceCreate = z.infer<typeof invoiceCreateSchema>;
export type RecordPayment = z.infer<typeof recordPaymentSchema>;
export type InvoiceView = z.infer<typeof invoiceViewSchema>;
export type PaymentView = z.infer<typeof paymentViewSchema>;

import { describe, it, expect } from 'vitest';
import { invoiceCreateSchema, lineItemSchema, sumLineItems } from './billing';

describe('sumLineItems', () => {
  it('sums the amountCents of every line item', () => {
    expect(
      sumLineItems([
        { description: 'Tuition', amountCents: 50000 },
        { description: 'Lab fee', amountCents: 2500 },
      ]),
    ).toBe(52500);
  });

  it('is 0 for no line items', () => {
    expect(sumLineItems([])).toBe(0);
  });

  it('handles a single line item', () => {
    expect(sumLineItems([{ description: 'Fee', amountCents: 100 }])).toBe(100);
  });
});

describe('lineItemSchema rejects unknown fields', () => {
  it('rejects an unknown key on a line item (no silent strip on a money path)', () => {
    const r = lineItemSchema.safeParse({ description: 'Tuition', amountCents: 100, amount: 999 });
    expect(r.success).toBe(false);
  });

  it('rejects an unknown key nested in an invoice line item', () => {
    const r = invoiceCreateSchema.safeParse({
      studentId: '0123456789abcdef01234567',
      termId: '0123456789abcdef01234567',
      dueDate: new Date('2030-01-01'),
      lineItems: [{ description: 'Tuition', amountCents: 100, amount: 999 }],
    });
    expect(r.success).toBe(false);
  });
});

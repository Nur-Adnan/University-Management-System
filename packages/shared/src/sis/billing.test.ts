import { describe, it, expect } from 'vitest';
import { sumLineItems } from './billing';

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

import { describe, it, expect } from 'vitest';
import { termCreateSchema, termDateOrderingError } from './term';

const validDates = {
  startDate: new Date('2030-09-01'),
  endDate: new Date('2030-12-20'),
  registrationStart: new Date('2030-08-01'),
  registrationEnd: new Date('2030-08-20'),
  addDropStart: new Date('2030-09-01'),
  addDropEnd: new Date('2030-09-10'),
};

describe('termDateOrderingError', () => {
  it('accepts a coherent set of dates', () => {
    expect(termDateOrderingError(validDates)).toBeNull();
  });

  it('flags an inverted start/end ordering', () => {
    expect(termDateOrderingError({ ...validDates, endDate: new Date('2030-01-01') })).toBe(
      'startDate must be before endDate',
    );
  });

  it('flags an inverted registration window', () => {
    expect(termDateOrderingError({ ...validDates, registrationEnd: new Date('2030-07-01') })).toBe(
      'registrationStart must be before registrationEnd',
    );
  });

  it('ignores a pair whose other endpoint is absent (partial patch)', () => {
    // A patch touching only endDate can't be judged without the stored startDate — no false reject.
    expect(termDateOrderingError({ endDate: new Date('2030-01-01') })).toBeNull();
  });
});

describe('termCreateSchema date ordering', () => {
  const base = { name: 'Fall 2030', year: 2030, type: 'Fall' as const };

  it('accepts coherent dates', () => {
    expect(termCreateSchema.safeParse({ ...base, ...validDates }).success).toBe(true);
  });

  it('rejects an inverted registration window', () => {
    const r = termCreateSchema.safeParse({
      ...base,
      ...validDates,
      registrationEnd: new Date('2030-07-01'),
    });
    expect(r.success).toBe(false);
  });
});

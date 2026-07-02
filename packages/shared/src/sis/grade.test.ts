import { describe, it, expect } from 'vitest';
import { GRADE_LETTERS, gradePoints, isPassing, computeGpa } from './grade';

describe('grade scale', () => {
  it('maps every letter to a 4.0-scale point value', () => {
    expect(gradePoints('A')).toBe(4.0);
    expect(gradePoints('A-')).toBe(3.7);
    expect(gradePoints('B')).toBe(3.0);
    expect(gradePoints('C')).toBe(2.0);
    expect(gradePoints('D')).toBe(1.0);
    expect(gradePoints('F')).toBe(0.0);
  });

  it('defines a point value for every letter in the scale', () => {
    for (const l of GRADE_LETTERS) {
      expect(typeof gradePoints(l)).toBe('number');
    }
  });

  it('treats every grade above F as passing', () => {
    expect(isPassing('A')).toBe(true);
    expect(isPassing('D')).toBe(true);
    expect(isPassing('F')).toBe(false);
  });
});

describe('computeGpa', () => {
  it('is a credit-weighted average of grade points', () => {
    // (4.0*3 + 3.0*3) / 6 = 3.5
    expect(
      computeGpa([
        { points: 4.0, credits: 3 },
        { points: 3.0, credits: 3 },
      ]),
    ).toBe(3.5);
  });

  it('counts an F (0.0) against the average', () => {
    // (4.0*3 + 0.0*3) / 6 = 2.0
    expect(
      computeGpa([
        { points: 4.0, credits: 3 },
        { points: 0.0, credits: 3 },
      ]),
    ).toBe(2.0);
  });

  it('weights by credits, not by course count', () => {
    // (3.7*4 + 4.0*1) / 5 = (14.8 + 4.0)/5 = 3.76
    expect(
      computeGpa([
        { points: 3.7, credits: 4 },
        { points: 4.0, credits: 1 },
      ]),
    ).toBe(3.76);
  });

  it('rounds to two decimals', () => {
    // (4.0*4 + 2.7*3) / 7 = 24.1/7 = 3.442857... -> 3.44
    expect(
      computeGpa([
        { points: 4.0, credits: 4 },
        { points: 2.7, credits: 3 },
      ]),
    ).toBe(3.44);
  });

  it('is 0 when there are no credited grades', () => {
    expect(computeGpa([])).toBe(0);
  });
});

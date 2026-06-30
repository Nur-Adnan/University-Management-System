import { describe, it, expect } from 'vitest';
import { paginationQuerySchema, paginationMeta } from './pagination';

describe('paginationQuerySchema', () => {
  it('applies defaults and coerces query-string numbers', () => {
    expect(paginationQuerySchema.parse({})).toMatchObject({ page: 1, pageSize: 20 });
    expect(paginationQuerySchema.parse({ page: '3', pageSize: '10' })).toMatchObject({
      page: 3,
      pageSize: 10,
    });
  });

  it('rejects a pageSize over the max', () => {
    expect(() => paginationQuerySchema.parse({ pageSize: MAX_OVER })).toThrow();
  });
});

describe('paginationMeta', () => {
  it('computes totalPages with ceil and a floor of 1', () => {
    expect(paginationMeta(0, { page: 1, pageSize: 20 }).totalPages).toBe(1);
    expect(paginationMeta(21, { page: 1, pageSize: 20 }).totalPages).toBe(2);
    expect(paginationMeta(40, { page: 1, pageSize: 20 }).totalPages).toBe(2);
  });
});

const MAX_OVER = 9999;

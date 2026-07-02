import type { IndexDefinition, Schema } from 'mongoose';
import { ConflictError } from '@ums/shared';

/** True for a MongoDB duplicate-key (E11000) error — a unique-index violation. */
export function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

/**
 * Map a duplicate-key (unique-index) or optimistic-concurrency (VersionError) failure to a domain
 * `ConflictError` with a friendly message; rethrow anything else unchanged. Services wrap writes
 * with this so a unique-business-key clash or a concurrent edit surfaces as a clean 409.
 */
export function asConflict(err: unknown, message: string): Error {
  if (isDuplicateKeyError(err) || (err as { name?: string })?.name === 'VersionError') {
    return new ConflictError(message);
  }
  return err as Error;
}

/** Escape a user-supplied search string for safe use inside a `$regex`. */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Declare a unique index that applies ONLY to non-soft-deleted documents. This is the load-bearing
 * fix for unique business keys (studentNo, course.code, faculty.code, …) under soft delete: a plain
 * unique index would let a deleted record permanently block reuse of its key. The partial filter
 * scopes uniqueness to `deletedAt:null` (plus any extra predicate, e.g. `nationalId:{$exists:true}`).
 */
export function uniqueWhenActive(
  schema: Schema,
  fields: IndexDefinition,
  extraFilter: Record<string, unknown> = {},
): void {
  schema.index(fields, {
    unique: true,
    partialFilterExpression: { deletedAt: null, ...extraFilter },
  });
}

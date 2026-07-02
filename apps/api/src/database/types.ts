import type { HydratedDocument } from 'mongoose';

/** Base fields every domain document carries (CLAUDE.md §4), as a type for repository generics. */
export interface BaseFields {
  tenantId: string;
  campusId: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  deletedAt: Date | null;
}

/** A hydrated Mongoose document carrying the base fields. The BaseRepository generic constraint. */
export type BaseDocument = HydratedDocument<BaseFields>;

/** Hydrated document type for a domain class `T` (its own props + the base fields). */
export type DocOf<T> = HydratedDocument<T & BaseFields>;

/**
 * Mandatory scope every repository method takes. Non-optional by design so a query can never
 * silently omit tenant scoping (the cross-campus/tenant leak risk). Built from RequestContext,
 * which is structurally a superset.
 */
export interface RepoContext {
  tenantId: string;
  campusId: string | null;
  userId: string;
}

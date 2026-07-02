import {
  paginationMeta,
  paginationQuerySchema,
  type PaginatedResult,
  type PaginationQuery,
} from '@ums/shared';

/** Parse + validate the raw query-string into the shared pagination contract. */
export function parsePagination(query: Record<string, unknown>): PaginationQuery {
  return paginationQuerySchema.parse(query);
}

/** Wrap a `[rows, total]` repository tuple into the shared paginated envelope. */
export function toPaginated<TDoc, TItem>(
  [rows, total]: [TDoc[], number],
  query: PaginationQuery,
  map: (row: TDoc) => TItem,
): PaginatedResult<TItem> {
  return { data: rows.map(map), meta: paginationMeta(total, query) };
}

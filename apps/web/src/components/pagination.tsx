import Link from 'next/link';
import type { PaginationMeta } from '@ums/shared';

const linkClass =
  'rounded border border-zinc-300 px-3 py-1 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900';

/** Prev/next pagination as plain links, so the list stays a server component (no client JS). */
export function Pagination({
  meta,
  basePath,
  params,
}: {
  meta: PaginationMeta;
  basePath: string;
  params: Record<string, string>;
}) {
  const href = (page: number) =>
    `${basePath}?${new URLSearchParams({ ...params, page: String(page) }).toString()}`;
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-zinc-500">
      <span>
        Page {meta.page} of {meta.totalPages} · {meta.total} total
      </span>
      <div className="flex gap-2">
        {meta.page > 1 && (
          <Link href={href(meta.page - 1)} className={linkClass}>
            Previous
          </Link>
        )}
        {meta.page < meta.totalPages && (
          <Link href={href(meta.page + 1)} className={linkClass}>
            Next
          </Link>
        )}
      </div>
    </div>
  );
}

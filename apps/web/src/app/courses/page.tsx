import { redirect } from 'next/navigation';
import type { CourseView, PaginatedResult } from '@ums/shared';
import { apiGet } from '@/lib/api';
import { getServerContext, can } from '@/lib/session';
import { AppShell } from '@/components/app-shell';
import { DataTable, type Column } from '@/components/data-table';
import { Pagination } from '@/components/pagination';
import { SearchBox } from '@/components/search-box';
import { Denied, LoadError, NotConfigured } from '@/components/states';

const columns: Column<CourseView>[] = [
  { header: 'Code', cell: (c) => <span className="font-mono">{c.code}</span> },
  { header: 'Title', cell: (c) => c.title },
  { header: 'Credits', cell: (c) => c.credits },
  { header: 'Lab', cell: (c) => (c.isLab ? 'Yes' : '—') },
  { header: 'Prerequisites', cell: (c) => c.prerequisites.length },
];

export default async function CoursesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await getServerContext();
  if (ctx.state === 'unconfigured') return <NotConfigured />;
  if (ctx.state === 'unauthenticated') redirect('/login');
  if (!can(ctx.me, 'course.read')) {
    return (
      <AppShell me={ctx.me} title="Course Catalog">
        <Denied />
      </AppShell>
    );
  }

  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const search = typeof sp.search === 'string' ? sp.search : '';
  const qs = new URLSearchParams({ page: String(page), ...(search ? { search } : {}) }).toString();
  const res = await apiGet<PaginatedResult<CourseView>>(`/courses?${qs}`, ctx.token);

  return (
    <AppShell me={ctx.me} title="Course Catalog">
      <SearchBox action="/courses" placeholder="Search by code or title" defaultValue={search} />
      {!res.ok || !res.data ? (
        <LoadError error={res.error} />
      ) : (
        <>
          <DataTable columns={columns} rows={res.data.data} empty="No courses found." />
          <Pagination meta={res.data.meta} basePath="/courses" params={search ? { search } : {}} />
        </>
      )}
    </AppShell>
  );
}

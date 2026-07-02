import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { PaginatedResult, StudentView } from '@ums/shared';
import { apiGet } from '@/lib/api';
import { getServerContext, can } from '@/lib/session';
import { AppShell } from '@/components/app-shell';
import { DataTable, type Column } from '@/components/data-table';
import { Pagination } from '@/components/pagination';
import { SearchBox } from '@/components/search-box';
import { Denied, LoadError, NotConfigured } from '@/components/states';

const STATUS_TONE: Record<string, string> = {
  active: 'text-emerald-600',
  probation: 'text-amber-600',
  suspended: 'text-red-600',
  graduated: 'text-blue-600',
  withdrawn: 'text-zinc-400',
  prospective: 'text-zinc-500',
};

const columns: Column<StudentView>[] = [
  { header: 'Student No', cell: (s) => <span className="font-mono">{s.studentNo}</span> },
  {
    header: 'Name',
    cell: (s) => (
      <Link href={`/students/${s.id}`} className="text-blue-600 hover:underline">
        {s.fullName ?? '(unknown)'}
      </Link>
    ),
  },
  { header: 'Batch', cell: (s) => s.batch },
  {
    header: 'Status',
    cell: (s) => <span className={STATUS_TONE[s.status] ?? ''}>{s.status}</span>,
  },
  { header: 'Standing', cell: (s) => s.standing },
];

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const ctx = await getServerContext();
  if (ctx.state === 'unconfigured') return <NotConfigured />;
  if (ctx.state === 'unauthenticated') redirect('/login');
  if (!can(ctx.me, 'student.read')) {
    return (
      <AppShell me={ctx.me} title="Students">
        <Denied />
      </AppShell>
    );
  }

  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const search = typeof sp.search === 'string' ? sp.search : '';
  const qs = new URLSearchParams({ page: String(page), ...(search ? { search } : {}) }).toString();
  const res = await apiGet<PaginatedResult<StudentView>>(`/students?${qs}`, ctx.token);

  return (
    <AppShell me={ctx.me} title="Student Directory">
      <SearchBox
        action="/students"
        placeholder="Search by student no or batch"
        defaultValue={search}
      />
      {!res.ok || !res.data ? (
        <LoadError error={res.error} />
      ) : (
        <>
          <DataTable columns={columns} rows={res.data.data} empty="No students found." />
          <Pagination meta={res.data.meta} basePath="/students" params={search ? { search } : {}} />
        </>
      )}
    </AppShell>
  );
}

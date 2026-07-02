import { redirect } from 'next/navigation';
import type { EnrollmentView } from '@ums/shared';
import { apiGet } from '@/lib/api';
import { getServerContext, can } from '@/lib/session';
import { AppShell } from '@/components/app-shell';
import { DataTable, type Column } from '@/components/data-table';
import { Denied, LoadError, NotConfigured } from '@/components/states';

const columns: Column<EnrollmentView>[] = [
  { header: 'Section', cell: (e) => <span className="font-mono">{e.sectionCode}</span> },
  { header: 'Credits', cell: (e) => e.credits },
  {
    header: 'Schedule',
    cell: (e) => e.scheduleSlots.map((s) => `${s.day} ${s.start}-${s.end}`).join(', ') || '—',
  },
  { header: 'Status', cell: (e) => e.status },
];

export default async function EnrollmentsPage() {
  const ctx = await getServerContext();
  if (ctx.state === 'unconfigured') return <NotConfigured />;
  if (ctx.state === 'unauthenticated') redirect('/login');
  if (!can(ctx.me, 'course.register')) {
    return (
      <AppShell me={ctx.me} title="My Schedule">
        <Denied message="Only students can view their enrollments." />
      </AppShell>
    );
  }

  const res = await apiGet<EnrollmentView[]>('/enrollments/me', ctx.token);
  return (
    <AppShell me={ctx.me} title="My Schedule">
      {!res.ok || !res.data ? (
        <LoadError error={res.error} />
      ) : (
        <DataTable
          columns={columns}
          rows={res.data}
          empty="You are not enrolled in any sections."
        />
      )}
    </AppShell>
  );
}

import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { StudentDetail } from '@ums/shared';
import { apiGet } from '@/lib/api';
import { getServerContext, can } from '@/lib/session';
import { AppShell } from '@/components/app-shell';
import { Denied, NotConfigured } from '@/components/states';

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-zinc-500">{label}</dt>
      <dd className="mt-0.5 text-sm">{value}</dd>
    </div>
  );
}

function Timeline({ title, events }: { title: string; events: StudentDetail['statusHistory'] }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-zinc-500">{title}</h2>
      {events.length === 0 ? (
        <p className="text-sm text-zinc-400">No changes recorded.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {events.map((e, i) => (
            <li
              key={i}
              className="rounded border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-800"
            >
              <span className="font-medium">{e.from ?? 'initial'}</span> →{' '}
              <span className="font-medium">{e.to}</span>
              {e.reason && <span className="text-zinc-500"> · {e.reason}</span>}
              <span className="ml-2 text-xs text-zinc-400">{new Date(e.at).toLocaleString()}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default async function StudentProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getServerContext();
  if (ctx.state === 'unconfigured') return <NotConfigured />;
  if (ctx.state === 'unauthenticated') redirect('/login');
  if (!can(ctx.me, 'student.read')) {
    return (
      <AppShell me={ctx.me} title="Student">
        <Denied />
      </AppShell>
    );
  }

  const { id } = await params;
  const res = await apiGet<StudentDetail>(`/students/${encodeURIComponent(id)}`, ctx.token);

  if (!res.ok || !res.data) {
    // The API returns 404 for both "missing" and "not yours" (own-profile scope) — don't leak which.
    return (
      <AppShell me={ctx.me} title="Student">
        <Denied message="Student not found, or you do not have access to this record." />
        <Link href="/students" className="mt-4 inline-block text-sm text-blue-600 hover:underline">
          ← Back to directory
        </Link>
      </AppShell>
    );
  }

  const s = res.data;
  return (
    <AppShell me={ctx.me} title={s.fullName ?? s.studentNo}>
      <Link href="/students" className="mb-6 inline-block text-sm text-blue-600 hover:underline">
        ← Back to directory
      </Link>
      <dl className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Field label="Student No" value={s.studentNo} />
        <Field label="Batch" value={s.batch} />
        <Field label="Status" value={s.status} />
        <Field label="Standing" value={s.standing} />
        <Field label="Advisor" value={s.advisorId ?? '—'} />
        <Field label="Admitted" value={new Date(s.createdAt).toLocaleDateString()} />
      </dl>
      <div className="flex flex-col gap-6">
        <Timeline title="Status history" events={s.statusHistory} />
        <Timeline title="Standing history" events={s.standingHistory} />
      </div>
    </AppShell>
  );
}

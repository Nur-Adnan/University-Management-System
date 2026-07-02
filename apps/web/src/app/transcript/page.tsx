import { redirect } from 'next/navigation';
import type { Transcript } from '@ums/shared';
import { apiGet } from '@/lib/api';
import { getServerContext, can } from '@/lib/session';
import { AppShell } from '@/components/app-shell';
import { DataTable, type Column } from '@/components/data-table';
import { Denied, LoadError, NotConfigured } from '@/components/states';

type TermRow = Transcript['terms'][number];
type CourseRow = TermRow['courses'][number] & { id: string };

const columns: Column<CourseRow>[] = [
  { header: 'Course', cell: (c) => <span className="font-mono">{c.courseCode}</span> },
  { header: 'Title', cell: (c) => c.courseTitle },
  { header: 'Credits', cell: (c) => c.credits },
  { header: 'Grade', cell: (c) => <span className="font-semibold">{c.letter}</span> },
  { header: 'Points', cell: (c) => c.points.toFixed(1) },
];

export default async function TranscriptPage() {
  const ctx = await getServerContext();
  if (ctx.state === 'unconfigured') return <NotConfigured />;
  if (ctx.state === 'unauthenticated') redirect('/login');
  if (!can(ctx.me, 'grade.read')) {
    return (
      <AppShell me={ctx.me} title="My Transcript">
        <Denied message="You do not have access to transcripts." />
      </AppShell>
    );
  }

  const res = await apiGet<Transcript>('/grading/transcripts/me', ctx.token);
  return (
    <AppShell me={ctx.me} title="My Transcript">
      {!res.ok || !res.data ? (
        <LoadError error={res.error} />
      ) : res.data.terms.length === 0 ? (
        <p className="text-sm text-zinc-500">No published grades yet.</p>
      ) : (
        <div className="space-y-8">
          <div className="flex items-baseline gap-6 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            <div>
              <div className="text-2xl font-bold">{res.data.cgpa.toFixed(2)}</div>
              <div className="text-xs uppercase tracking-wide text-zinc-500">CGPA</div>
            </div>
            <div>
              <div className="text-2xl font-bold">{res.data.totalCredits}</div>
              <div className="text-xs uppercase tracking-wide text-zinc-500">Credits earned</div>
            </div>
          </div>
          {res.data.terms.map((term) => (
            <section key={term.termId} className="space-y-2">
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold">{term.termName}</h2>
                <span className="text-sm text-zinc-500">
                  GPA {term.gpa.toFixed(2)} · {term.credits} credits
                </span>
              </div>
              <DataTable
                columns={columns}
                rows={term.courses.map((c) => ({ ...c, id: c.courseCode }))}
                empty="No courses."
              />
            </section>
          ))}
        </div>
      )}
    </AppShell>
  );
}

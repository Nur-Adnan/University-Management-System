import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { MeResponse } from '@ums/shared';
import { createServerSupabase } from '@/lib/supabase/server';
import { env, isSupabaseConfigured } from '@/lib/env';
import { LogoutButton } from './logout-button';

function Pill({ children }: { children: string }) {
  return (
    <span className="rounded-full border border-zinc-300 px-2.5 py-0.5 text-xs text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
      {children}
    </span>
  );
}

export default async function DashboardPage() {
  if (!isSupabaseConfigured) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 px-6 text-center">
        <h1 className="text-xl font-bold">Dashboard</h1>
        <p className="text-sm text-zinc-500">
          Supabase is not configured. Set the Supabase env vars to enable authentication.
        </p>
      </main>
    );
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const {
    data: { session },
  } = await supabase.auth.getSession();

  let me: MeResponse | null = null;
  let apiError: string | null = null;
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/me`, {
      headers: { Authorization: `Bearer ${session?.access_token ?? ''}` },
      cache: 'no-store',
    });
    if (res.ok) me = (await res.json()) as MeResponse;
    else apiError = `API responded ${res.status}`;
  } catch {
    apiError = 'API is unreachable';
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 px-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <LogoutButton />
      </div>

      <p className="text-sm text-zinc-500">
        Signed in as{' '}
        <span className="font-medium text-zinc-800 dark:text-zinc-200">
          {me?.email ?? user.email}
        </span>
      </p>

      {apiError && <p className="text-sm text-red-600">Could not load profile: {apiError}</p>}

      {me &&
        (me.permissions.includes('course.read') || me.permissions.includes('student.read')) && (
          <nav className="flex gap-3">
            {me.permissions.includes('course.read') && (
              <Link
                href="/courses"
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
              >
                Course Catalog →
              </Link>
            )}
            {me.permissions.includes('student.read') && (
              <Link
                href="/students"
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
              >
                Student Directory →
              </Link>
            )}
          </nav>
        )}

      {me && (
        <div className="flex flex-col gap-4">
          <section>
            <h2 className="mb-2 text-sm font-semibold text-zinc-500">Roles</h2>
            <div className="flex flex-wrap gap-2">
              {me.roles.length ? (
                me.roles.map((r) => <Pill key={r}>{r}</Pill>)
              ) : (
                <span className="text-sm text-zinc-400">none</span>
              )}
            </div>
          </section>
          <section>
            <h2 className="mb-2 text-sm font-semibold text-zinc-500">Permissions</h2>
            <div className="flex flex-wrap gap-2">
              {me.permissions.length ? (
                me.permissions.map((p) => <Pill key={p}>{p}</Pill>)
              ) : (
                <span className="text-sm text-zinc-400">none</span>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

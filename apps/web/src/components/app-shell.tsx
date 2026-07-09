import type { ReactNode } from 'react';
import Link from 'next/link';
import type { MeResponse, Permission } from '@ums/shared';
import { LogoutButton } from '@/app/dashboard/logout-button';
import { NotificationBell } from '@/components/notification-bell';

const NAV: { href: string; label: string; perm: Permission }[] = [
  { href: '/courses', label: 'Courses', perm: 'course.read' },
  { href: '/students', label: 'Students', perm: 'student.read' },
  { href: '/enrollments', label: 'My Schedule', perm: 'course.register' },
  { href: '/transcript', label: 'My Transcript', perm: 'course.register' },
  { href: '/invoices', label: 'My Invoices', perm: 'course.register' },
];

/** Authenticated page chrome: permission-gated nav + identity + sign-out. */
export function AppShell({
  me,
  title,
  children,
}: {
  me: MeResponse;
  title: string;
  children: ReactNode;
}) {
  const links = NAV.filter((n) => me.permissions.includes(n.perm));
  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <header className="mb-8 flex items-center justify-between border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/dashboard" className="font-semibold">
            UMS
          </Link>
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3 text-sm text-zinc-500">
          <NotificationBell />
          <span className="hidden sm:inline">{me.email}</span>
          <LogoutButton />
        </div>
      </header>
      <h1 className="mb-6 text-2xl font-bold">{title}</h1>
      {children}
    </div>
  );
}

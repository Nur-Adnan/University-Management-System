import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { NotificationView, PaginatedResult } from '@ums/shared';
import { apiGet } from '@/lib/api';
import { getServerContext, can } from '@/lib/session';
import { AppShell } from '@/components/app-shell';
import { Denied, LoadError, NotConfigured } from '@/components/states';
import { markAllRead, markRead } from './actions';

export default async function NotificationsPage() {
  const ctx = await getServerContext();
  if (ctx.state === 'unconfigured') return <NotConfigured />;
  if (ctx.state === 'unauthenticated') redirect('/login');
  if (!can(ctx.me, 'notification.read')) {
    return (
      <AppShell me={ctx.me} title="Notifications">
        <Denied message="You do not have access to notifications." />
      </AppShell>
    );
  }

  const res = await apiGet<PaginatedResult<NotificationView>>('/notifications/me', ctx.token);
  const items = res.ok && res.data ? res.data.data : [];
  const anyUnread = items.some((n) => !n.read);

  return (
    <AppShell me={ctx.me} title="Notifications">
      {!res.ok ? (
        <LoadError error={res.error} />
      ) : items.length === 0 ? (
        <p className="text-sm text-zinc-500">No notifications yet.</p>
      ) : (
        <div className="space-y-4">
          {anyUnread && (
            <form action={markAllRead}>
              <button type="submit" className="text-sm text-blue-600 hover:underline">
                Mark all as read
              </button>
            </form>
          )}
          <ul className="flex flex-col gap-2">
            {items.map((n) => (
              <li
                key={n.id}
                className={`rounded border px-4 py-3 dark:border-zinc-800 ${
                  n.read
                    ? 'border-zinc-200 opacity-60'
                    : 'border-zinc-300 bg-zinc-50 dark:bg-zinc-900'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className={`text-sm ${n.read ? '' : 'font-semibold'}`}>{n.title}</div>
                    <div className="text-sm text-zinc-500">{n.body}</div>
                    <div className="mt-1 flex items-center gap-3 text-xs text-zinc-400">
                      <span>{new Date(n.createdAt).toLocaleString()}</span>
                      {n.link && (
                        <Link href={n.link} className="text-blue-600 hover:underline">
                          View
                        </Link>
                      )}
                    </div>
                  </div>
                  {!n.read && (
                    <form action={markRead.bind(null, n.id)}>
                      <button
                        type="submit"
                        className="shrink-0 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                      >
                        Mark read
                      </button>
                    </form>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </AppShell>
  );
}

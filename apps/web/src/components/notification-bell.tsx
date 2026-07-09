import Link from 'next/link';
import type { UnreadCount } from '@ums/shared';
import { apiGet } from '@/lib/api';
import { getServerContext, can } from '@/lib/session';

/**
 * Header bell + unread-count badge, linking to the inbox. Self-contained: it re-derives the request
 * context so no page has to thread a token in.
 * ponytail: that means a second /me round-trip per page; thread the token/count down from the page
 * if this ever shows up in latency.
 */
export async function NotificationBell() {
  const ctx = await getServerContext();
  if (ctx.state !== 'ok' || !can(ctx.me, 'notification.read')) return null;

  const res = await apiGet<UnreadCount>('/notifications/me/unread-count', ctx.token);
  const count = res.ok && res.data ? res.data.count : 0;

  return (
    <Link
      href="/notifications"
      aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}
      className="relative text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      {count > 0 && (
        <span className="absolute -right-2 -top-2 inline-flex min-w-[1.1rem] items-center justify-center rounded-full bg-red-600 px-1 text-[0.65rem] font-semibold leading-4 text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}

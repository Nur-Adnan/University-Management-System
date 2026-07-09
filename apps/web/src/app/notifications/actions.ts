'use server';

import { revalidatePath } from 'next/cache';
import { env } from '@/lib/env';
import { getServerContext } from '@/lib/session';

/** POST to the API with the caller's bearer token, then refresh the inbox. Best-effort. */
async function post(path: string): Promise<void> {
  const ctx = await getServerContext();
  if (ctx.state !== 'ok') return;
  try {
    await fetch(`${env.NEXT_PUBLIC_API_URL}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ctx.token}` },
      cache: 'no-store',
    });
  } catch {
    // API unreachable — the page re-renders with whatever the current state is on revalidate.
  }
  revalidatePath('/notifications');
}

export async function markRead(id: string): Promise<void> {
  await post(`/notifications/me/${encodeURIComponent(id)}/read`);
}

export async function markAllRead(): Promise<void> {
  await post('/notifications/me/read-all');
}

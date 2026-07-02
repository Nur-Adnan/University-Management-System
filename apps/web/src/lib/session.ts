import type { MeResponse, Permission } from '@ums/shared';
import { createServerSupabase } from './supabase/server';
import { env, isSupabaseConfigured } from './env';

export type ServerContext =
  | { state: 'unconfigured' }
  | { state: 'unauthenticated' }
  | { state: 'ok'; token: string; me: MeResponse };

/**
 * Resolve the authenticated context for a server component: verifies the Supabase session and
 * loads the domain identity (`/me`) using the user's own access token. The token stays server-side.
 */
export async function getServerContext(): Promise<ServerContext> {
  if (!isSupabaseConfigured) return { state: 'unconfigured' };
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { state: 'unauthenticated' };
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token ?? '';
  const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/me`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) return { state: 'unauthenticated' };
  return { state: 'ok', token, me: (await res.json()) as MeResponse };
}

export function can(me: MeResponse, permission: Permission): boolean {
  return me.permissions.includes(permission);
}

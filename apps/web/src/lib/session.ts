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
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_API_URL}/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return { state: 'unauthenticated' };
    return { state: 'ok', token, me: (await res.json()) as MeResponse };
  } catch {
    // API unreachable (down / DNS failure). Degrade instead of throwing through render — there is no
    // error boundary, so an unhandled reject would 500 every protected page (mirrors apiGet's catch).
    return { state: 'unauthenticated' };
  }
}

export function can(me: MeResponse, permission: Permission): boolean {
  return me.permissions.includes(permission);
}

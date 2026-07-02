import { env } from './env';

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

/** Server-side GET against the API with the caller's bearer token. Never throws — returns a result. */
export async function apiGet<T>(path: string, token: string): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_API_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return { ok: false, status: res.status, error: `API responded ${res.status}` };
    return { ok: true, status: res.status, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 0, error: 'API is unreachable' };
  }
}

import { describe, it, expect, beforeAll } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { SupabaseTokenService } from './supabase-token.service';
import type { Env } from '../../config/env';

const SECRET = 'test-jwt-secret-at-least-32-characters-long'; // gitleaks:allow
const KEY = new TextEncoder().encode(SECRET);

function fakeConfig(overrides: Partial<Env> = {}): ConfigService<Env, true> {
  const values: Partial<Env> = {
    SUPABASE_JWT_AUDIENCE: 'authenticated',
    SUPABASE_JWT_SECRET: SECRET,
    ...overrides,
  };
  return { get: (key: keyof Env) => values[key] } as unknown as ConfigService<Env, true>;
}

async function mint(
  claims: Record<string, unknown>,
  opts: { aud?: string; exp?: number; key?: Uint8Array; noExp?: boolean } = {},
): Promise<string> {
  const { SignJWT } = await import('jose');
  let jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setAudience(opts.aud ?? 'authenticated');
  if (!opts.noExp) jwt = jwt.setExpirationTime(opts.exp ?? Math.floor(Date.now() / 1000) + 3600);
  return jwt.sign(opts.key ?? KEY);
}

describe('SupabaseTokenService', () => {
  let service: SupabaseTokenService;
  beforeAll(() => {
    service = new SupabaseTokenService(fakeConfig());
  });

  it('verifies a valid HS256 token and extracts sub + email', async () => {
    const token = await mint({ sub: 'user-123', email: 'a@b.com' });
    expect(await service.verify(token)).toEqual({ sub: 'user-123', email: 'a@b.com' });
  });

  it('rejects an expired token', async () => {
    const token = await mint(
      { sub: 'x', email: 'a@b.com' },
      { exp: Math.floor(Date.now() / 1000) - 3600 },
    );
    await expect(service.verify(token)).rejects.toThrow(/Invalid or expired/);
  });

  it('rejects a token with no exp claim (requiredClaims)', async () => {
    const token = await mint({ sub: 'x', email: 'a@b.com' }, { noExp: true });
    await expect(service.verify(token)).rejects.toThrow();
  });

  it('rejects a wrong-audience token', async () => {
    const token = await mint({ sub: 'x', email: 'a@b.com' }, { aud: 'not-authenticated' });
    await expect(service.verify(token)).rejects.toThrow();
  });

  it('rejects a token signed with the wrong secret', async () => {
    const token = await mint(
      { sub: 'x', email: 'a@b.com' },
      { key: new TextEncoder().encode('a-different-secret-of-at-least-32-chars!!') }, // gitleaks:allow
    );
    await expect(service.verify(token)).rejects.toThrow();
  });

  it('throws when no verification source is configured', async () => {
    const unconfigured = new SupabaseTokenService(fakeConfig({ SUPABASE_JWT_SECRET: undefined }));
    await expect(unconfigured.verify('whatever')).rejects.toThrow(/not configured/);
  });
});

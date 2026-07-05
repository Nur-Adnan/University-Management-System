import { z } from 'zod';

/**
 * Environment contract. Validated at boot via @nestjs/config (fail-fast). MONGODB_URI becomes
 * required from Phase 1. Supabase is the IdP: provide at least one JWT verification source
 * (SUPABASE_JWT_SECRET for legacy HS256 / tests, or SUPABASE_URL/SUPABASE_JWKS_URL for asymmetric
 * keys). Without one, all non-public routes return 401 — the app still boots.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  // Express `trust proxy` setting: 'true' | 'false' | a hop count (e.g. '1') | a specific
  // subnet/address list. Required behind any reverse proxy/load balancer for req.ip (rate limiting +
  // audit IP) to reflect the real client rather than the proxy. Defaults to 'false' (no proxy trusted
  // — today's behavior) since the correct hop count is deployment-specific and must not be guessed.
  TRUST_PROXY: z.string().default('false'),
  MONGODB_URI: z.string().min(1),
  REDIS_URL: z.string().min(1).optional(),
  SUPABASE_URL: z.string().min(1).optional(),
  SUPABASE_JWKS_URL: z.string().min(1).optional(),
  SUPABASE_JWT_SECRET: z.string().min(1).optional(),
  SUPABASE_JWT_AUDIENCE: z.string().default('authenticated'),
  // Roles assigned to a just-in-time provisioned user on first login (comma-separated).
  DEFAULT_USER_ROLES: z.string().default('Student'),
});

export type Env = z.infer<typeof envSchema>;

/** @nestjs/config `validate` hook. Throws (fail-fast) with a readable message on bad env. */
export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${issues}`);
  }
  return parsed.data;
}

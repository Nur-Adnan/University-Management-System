import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';

export interface SupabaseClaims {
  sub: string;
  email?: string;
}

interface VerifyOptions {
  audience: string;
  issuer?: string;
  algorithms?: string[];
  requiredClaims?: string[];
}

/** Minimal structural view of the `jose` ESM module (loaded dynamically; see below). */
interface JoseModule {
  jwtVerify(
    token: string,
    key: unknown,
    options: VerifyOptions,
  ): Promise<{ payload: { sub?: unknown; email?: unknown } }>;
  createRemoteJWKSet(url: URL): unknown;
}

// Supabase signs access tokens with ES256 (current asymmetric keys) or HS256 (legacy shared secret).
const ASYMMETRIC_ALGS = ['ES256', 'RS256', 'EdDSA'];

/**
 * Verifies Supabase-issued JWTs. Prefers asymmetric JWKS (current Supabase projects); falls back
 * to the shared HS256 secret (legacy projects + tests). Hardened: pins audience, issuer (when the
 * project URL is known), requires `exp`, and pins the signing algorithm per key type. `jose` is
 * ESM-only and this module compiles to CommonJS for NestJS, so jose is loaded via dynamic import.
 */
@Injectable()
export class SupabaseTokenService {
  private readonly logger = new Logger(SupabaseTokenService.name);
  private readonly audience: string;
  private readonly issuer?: string;
  private readonly secret?: string;
  private readonly jwksUrl?: string;
  private readonly hsKey?: Uint8Array;
  private jwks?: unknown;
  private josePromise?: Promise<JoseModule>;

  constructor(config: ConfigService<Env, true>) {
    this.audience = config.get('SUPABASE_JWT_AUDIENCE', { infer: true });
    this.secret = config.get('SUPABASE_JWT_SECRET', { infer: true });
    if (this.secret) this.hsKey = new TextEncoder().encode(this.secret);

    const explicitJwks = config.get('SUPABASE_JWKS_URL', { infer: true });
    const supabaseUrl = config.get('SUPABASE_URL', { infer: true });
    const baseUrl = supabaseUrl ? supabaseUrl.replace(/\/$/, '') : undefined;
    this.issuer = baseUrl ? `${baseUrl}/auth/v1` : undefined;
    this.jwksUrl =
      explicitJwks ?? (baseUrl ? `${baseUrl}/auth/v1/.well-known/jwks.json` : undefined);
  }

  /** True if any verification source is configured. */
  isConfigured(): boolean {
    return Boolean(this.secret ?? this.jwksUrl);
  }

  private loadJose(): Promise<JoseModule> {
    return (this.josePromise ??= import('jose') as unknown as Promise<JoseModule>);
  }

  async verify(token: string): Promise<SupabaseClaims> {
    if (!this.isConfigured()) {
      throw new UnauthorizedException('Authentication is not configured');
    }
    const jose = await this.loadJose();
    if (!this.jwks && this.jwksUrl) {
      this.jwks = jose.createRemoteJWKSet(new URL(this.jwksUrl));
    }

    const options: VerifyOptions = {
      audience: this.audience,
      requiredClaims: ['exp'],
      algorithms: this.jwks ? ASYMMETRIC_ALGS : ['HS256'],
    };
    if (this.issuer) options.issuer = this.issuer;

    try {
      const key = this.jwks ?? this.hsKey;
      const { payload } = await jose.jwtVerify(token, key, options);

      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new UnauthorizedException('Token is missing a subject');
      }
      return {
        sub: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : undefined,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      // Logged so a JWKS/network outage (every token rejected) is distinguishable in the logs from
      // ordinary bad/expired client tokens — both currently surface as the same 401 to the caller.
      this.logger.warn(`JWT verification failed: ${(err as Error)?.message ?? err}`);
      throw new UnauthorizedException('Invalid or expired token');
    }
  }
}

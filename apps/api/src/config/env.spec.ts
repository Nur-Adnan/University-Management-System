import { describe, it, expect } from 'vitest';
import { validateEnv } from './env';

const base = { MONGODB_URI: 'mongodb://localhost:27017/ums' };

describe('validateEnv', () => {
  it('applies defaults when only required vars are present', () => {
    const env = validateEnv(base);
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.SUPABASE_JWT_AUDIENCE).toBe('authenticated');
  });

  it('requires MONGODB_URI', () => {
    expect(() => validateEnv({})).toThrow(/MONGODB_URI/);
  });

  it('coerces PORT from a string', () => {
    expect(validateEnv({ ...base, PORT: '5000' }).PORT).toBe(5000);
  });

  it('throws a readable error on an invalid NODE_ENV', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'staging' })).toThrow(
      /Invalid environment variables/,
    );
  });
});

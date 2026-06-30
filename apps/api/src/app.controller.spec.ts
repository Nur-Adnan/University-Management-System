import { describe, it, expect } from 'vitest';
import { healthResponseSchema } from '@ums/shared';
import { AppController } from './app.controller';

describe('AppController', () => {
  it('returns a payload matching the shared health contract', () => {
    const res = new AppController().getHealth();
    expect(() => healthResponseSchema.parse(res)).not.toThrow();
    expect(res.service).toBe('ums-api');
    expect(res.status).toBe('ok');
  });
});

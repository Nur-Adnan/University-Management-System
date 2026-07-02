import { describe, it, expect, vi } from 'vitest';
import { of, lastValueFrom } from 'rxjs';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { AuditInterceptor } from './audit.interceptor';
import type { AuditService } from './audit.service';

function httpCtx(method: string): ExecutionContext {
  const req = {
    method,
    path: '/admin/things',
    ip: '127.0.0.1',
    context: { userId: 'u1', email: 'a@b.com' },
  };
  const res = { statusCode: 201 };
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ExecutionContext;
}

const next: CallHandler = { handle: () => of('ok') };

describe('AuditInterceptor', () => {
  it('records a mutating (POST) request', async () => {
    const record = vi.fn().mockResolvedValue(undefined);
    const interceptor = new AuditInterceptor({ record } as unknown as AuditService);
    await lastValueFrom(interceptor.intercept(httpCtx('POST'), next));
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'POST', actorId: 'u1', statusCode: 201 }),
    );
  });

  it('skips a read-only (GET) request', async () => {
    const record = vi.fn();
    const interceptor = new AuditInterceptor({ record } as unknown as AuditService);
    await lastValueFrom(interceptor.intercept(httpCtx('GET'), next));
    expect(record).not.toHaveBeenCalled();
  });
});

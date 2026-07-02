import { describe, it, expect, vi } from 'vitest';
import { HttpException, type ArgumentsHost } from '@nestjs/common';
import { ForbiddenError } from '@ums/shared';
import { AllExceptionsFilter } from './all-exceptions.filter';
import type { AuditService } from '../audit/audit.service';

type Body = Record<string, unknown>;

function hostFor(sink: { body?: Body }): ArgumentsHost {
  const req = {
    method: 'GET',
    path: '/admin/users',
    ip: '127.0.0.1',
    context: { userId: 'u1', email: 'a@b.com' },
  };
  const res = {
    status: (statusCode: number) => ({
      json: (b: Body) => {
        sink.body = { statusCode, ...b };
      },
    }),
  };
  return {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ArgumentsHost;
}

describe('AllExceptionsFilter', () => {
  it('maps a domain AppError to its status + code and audits the 403', () => {
    const record = vi.fn();
    const sink: { body?: Body } = {};
    new AllExceptionsFilter({ record } as unknown as AuditService).catch(
      new ForbiddenError('nope'),
      hostFor(sink),
    );
    expect(sink.body).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'access.denied', statusCode: 403, actorId: 'u1' }),
    );
  });

  it('never leaks internals for an unknown error', () => {
    const sink: { body?: Body } = {};
    new AllExceptionsFilter({ record: vi.fn() } as unknown as AuditService).catch(
      new Error('secret db connection string'),
      hostFor(sink),
    );
    expect(sink.body).toMatchObject({
      statusCode: 500,
      code: 'INTERNAL',
      message: 'Internal server error',
    });
  });

  it('does not audit a 404', () => {
    const record = vi.fn();
    new AllExceptionsFilter({ record } as unknown as AuditService).catch(
      new HttpException('not found', 404),
      hostFor({}),
    );
    expect(record).not.toHaveBeenCalled();
  });
});

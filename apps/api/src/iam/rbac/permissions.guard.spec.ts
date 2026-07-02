import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard';

function setup(required: string[] | undefined, permissions: string[] | null) {
  const reflector = {
    getAllAndOverride: () => required,
  } as unknown as Reflector;

  const request = permissions === null ? {} : { context: { permissions } };
  const ctx = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;

  return { guard: new PermissionsGuard(reflector), ctx };
}

describe('PermissionsGuard', () => {
  it('allows a route that requires no permissions', () => {
    const { guard, ctx } = setup([], ['student.read']);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows when the user holds every required permission', () => {
    const { guard, ctx } = setup(['user.read'], ['user.read', 'student.read']);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('denies when a required permission is missing', () => {
    const { guard, ctx } = setup(['user.read'], ['student.read']);
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('default-denies when there is no auth context', () => {
    const { guard, ctx } = setup(['user.read'], null);
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});

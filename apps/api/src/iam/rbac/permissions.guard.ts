import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Permission } from '@ums/shared';
import { PERMISSIONS_KEY } from './require-permissions.decorator';
import type { AuthedRequest } from '../auth/request-context';

/**
 * Route-level authorization. Runs after AuthGuard. Default-deny: a route with no
 * @RequirePermissions is allowed for any authenticated user; a route that requires permissions
 * is denied unless the RequestContext holds all of them.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required =
      this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [
        ctx.getHandler(),
        ctx.getClass(),
      ]) ?? [];
    if (required.length === 0) return true;

    const context = ctx.switchToHttp().getRequest<AuthedRequest>().context;
    if (!context) throw new ForbiddenException();
    if (!required.every((p) => context.permissions.includes(p))) {
      throw new ForbiddenException('Insufficient permissions');
    }
    return true;
  }
}

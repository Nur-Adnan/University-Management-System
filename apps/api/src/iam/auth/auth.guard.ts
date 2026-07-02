import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { permissionsForRoles, ROLES, type Role } from '@ums/shared';
import type { Env } from '../../config/env';
import { AuditService } from '../../audit/audit.service';
import { buildAbility } from '../rbac/ability.factory';
import { UsersService } from '../users/users.service';
import { IS_PUBLIC_KEY } from './public.decorator';
import { SupabaseTokenService } from './supabase-token.service';
import type { AuthedRequest, RequestContext } from './request-context';

/**
 * Authenticates every non-@Public request: verify the Supabase JWT, just-in-time provision the
 * Mongo domain user, build the typed RequestContext (roles + permissions + CASL ability), and
 * attach it. First-time provisioning is audited.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly defaultRoles: Role[];

  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: SupabaseTokenService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    const known = new Set<string>(ROLES);
    const configured = config
      .get('DEFAULT_USER_ROLES', { infer: true })
      .split(',')
      .map((r) => r.trim())
      .filter((r): r is Role => known.has(r));
    this.defaultRoles = configured.length > 0 ? configured : ['Student'];
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = extractBearer(req.headers.authorization);
    if (!token) throw new UnauthorizedException('Missing bearer token');

    const claims = await this.tokens.verify(token);
    if (!claims.email) throw new UnauthorizedException('Token is missing email');

    const { user, created } = await this.users.provision({
      supabaseId: claims.sub,
      email: claims.email,
      defaultRoles: this.defaultRoles,
    });

    if (user.status === 'suspended' || user.status === 'disabled') {
      throw new ForbiddenException('Account is not active');
    }

    const userId = String(user._id);
    const roles = user.roles;
    req.context = {
      userId,
      supabaseId: user.supabaseId,
      email: user.email,
      roles,
      permissions: permissionsForRoles(roles),
      tenantId: user.tenantId,
      campusId: user.primaryCampusId ?? null,
      personId: user.personId ?? null,
      status: user.status,
      ability: buildAbility(roles, { userId }),
    } satisfies RequestContext;

    if (created) {
      await this.audit.record({
        actorId: userId,
        actorEmail: user.email,
        action: 'user.provisioned',
        resource: `User:${userId}`,
        metadata: { roles },
        ip: req.ip,
      });
    }
    return true;
  }
}

function extractBearer(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, value] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && value ? value : null;
}

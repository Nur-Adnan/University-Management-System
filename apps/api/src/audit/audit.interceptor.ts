import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { AuditService } from './audit.service';
import type { AuthedRequest } from '../iam/auth/request-context';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Records every successful state-changing (mutating) HTTP request to the audit log. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!MUTATING_METHODS.has(req.method)) return next.handle();

    return next.handle().pipe(
      tap(() => {
        const res = ctx.switchToHttp().getResponse<{ statusCode?: number }>();
        void this.audit.record({
          actorId: req.context?.userId ?? 'anonymous',
          actorEmail: req.context?.email,
          action: `${req.method} ${req.path}`,
          resource: req.path,
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          ip: req.ip,
        });
      }),
    );
  }
}

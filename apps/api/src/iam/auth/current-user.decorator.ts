import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthedRequest, RequestContext } from './request-context';

/** Injects the authenticated RequestContext. Use only on routes behind AuthGuard. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestContext => {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.context) {
      throw new Error('RequestContext is missing — AuthGuard must run before @CurrentUser');
    }
    return req.context;
  },
);

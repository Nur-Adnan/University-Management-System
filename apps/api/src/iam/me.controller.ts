import { Controller, Get } from '@nestjs/common';
import type { MeResponse } from '@ums/shared';
import { CurrentUser } from './auth/current-user.decorator';
import type { RequestContext } from './auth/request-context';

@Controller('me')
export class MeController {
  /** The authenticated user's resolved domain identity. Any authenticated role may call this. */
  @Get()
  me(@CurrentUser() user: RequestContext): MeResponse {
    return {
      id: user.userId,
      email: user.email,
      roles: user.roles,
      permissions: user.permissions,
      campusId: user.campusId,
      status: user.status,
    };
  }
}

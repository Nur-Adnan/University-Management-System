import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  paginationMeta,
  paginationQuerySchema,
  type NotificationView,
  type PaginatedResult,
  type UnreadCount,
} from '@ums/shared';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { NotificationService } from './notification.service';
import type { NotificationDocument } from './schemas/notification.schema';

function toView(n: NotificationDocument): NotificationView {
  return {
    id: String(n._id),
    type: n.type,
    title: n.title,
    body: n.body,
    link: n.link ?? undefined,
    read: n.readAt != null,
    createdAt: n.createdAt.toISOString(),
  };
}

/** A user's own notification inbox. Every route is self-scoped to the caller's personId. */
@Controller('notifications')
export class NotificationController {
  constructor(private readonly service: NotificationService) {}

  @Get('me')
  @RequirePermissions('notification.read')
  async listMine(
    @CurrentUser() user: RequestContext,
    @Query() query: unknown,
  ): Promise<PaginatedResult<NotificationView>> {
    const q = paginationQuerySchema.parse(query);
    const [rows, total] = await this.service.list(q, user);
    return { data: rows.map(toView), meta: paginationMeta(total, q) };
  }

  @Get('me/unread-count')
  @RequirePermissions('notification.read')
  async unreadCount(@CurrentUser() user: RequestContext): Promise<UnreadCount> {
    return { count: await this.service.unreadCount(user) };
  }

  @Post('me/:id/read')
  @RequirePermissions('notification.read')
  @HttpCode(204)
  async markRead(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<void> {
    await this.service.markRead(id, user);
  }

  @Post('me/read-all')
  @RequirePermissions('notification.read')
  async markAllRead(@CurrentUser() user: RequestContext): Promise<{ updated: number }> {
    return { updated: await this.service.markAllRead(user) };
  }
}

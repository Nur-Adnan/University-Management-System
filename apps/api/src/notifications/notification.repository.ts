import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { NotificationType, PaginationQuery } from '@ums/shared';
import { BaseRepository } from '../database/base.repository';
import type { RepoContext } from '../database/types';
import { Notification, type NotificationDocument } from './schemas/notification.schema';

export interface NotificationInsert {
  personId: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
}

/** The only place that touches the notifications collection. */
@Injectable()
export class NotificationRepository extends BaseRepository<NotificationDocument> {
  constructor(@InjectModel(Notification.name) model: Model<NotificationDocument>) {
    super(model);
  }

  async createMany(items: NotificationInsert[], ctx: RepoContext): Promise<NotificationDocument[]> {
    if (items.length === 0) return [];
    const docs = items.map((i) => ({
      ...i,
      link: i.link ?? null,
      tenantId: ctx.tenantId,
      campusId: ctx.campusId,
      createdBy: ctx.userId,
    }));
    return this.model.insertMany(docs) as unknown as Promise<NotificationDocument[]>;
  }

  listForPerson(
    personId: string,
    query: PaginationQuery,
    ctx: RepoContext,
  ): Promise<[NotificationDocument[], number]> {
    return this.list(query, ctx, { baseFilter: { personId }, defaultSort: { createdAt: -1 } });
  }

  unreadCount(personId: string, ctx: RepoContext): Promise<number> {
    return this.count({ personId, readAt: null }, ctx);
  }

  /**
   * Idempotently mark one notification read within the person's scope. Filters on {_id, personId}
   * (not readAt) so `matchedCount` distinguishes "not the caller's / unknown" (→ 404) from an
   * already-read notification (→ harmless no-op re-set).
   */
  async markRead(id: string, personId: string, ctx: RepoContext): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const res = await this.model
      .updateOne(this.scope(ctx, { _id: id, personId }), { $set: { readAt: new Date() } })
      .exec();
    return res.matchedCount > 0;
  }

  async markAllRead(personId: string, ctx: RepoContext): Promise<number> {
    const res = await this.model
      .updateMany(this.scope(ctx, { personId, readAt: null }), { $set: { readAt: new Date() } })
      .exec();
    return res.modifiedCount;
  }
}

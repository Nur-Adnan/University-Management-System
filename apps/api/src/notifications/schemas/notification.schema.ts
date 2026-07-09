import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { NotificationType } from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import type { DocOf } from '../../database/types';

export type NotificationDocument = DocOf<Notification>;

/** A persisted in-app notification addressed to a Person (the recipient's stable domain identity). */
@Schema({ timestamps: true, collection: 'notifications', optimisticConcurrency: true })
export class Notification {
  @Prop({ required: true, index: true }) personId!: string;
  // Union @Prop needs an explicit type (reflect-metadata can't infer it).
  @Prop({ type: String, required: true }) type!: NotificationType;
  @Prop({ required: true }) title!: string;
  @Prop({ required: true }) body!: string;
  @Prop({ type: String, default: null }) link!: string | null;
  @Prop({ type: Date, default: null }) readAt!: Date | null;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);
applyBaseSchema(NotificationSchema);
// The inbox: a person's notifications newest-first.
NotificationSchema.index({ tenantId: 1, personId: 1, createdAt: -1 });
// The unread-count query.
NotificationSchema.index({ tenantId: 1, personId: 1, readAt: 1 });

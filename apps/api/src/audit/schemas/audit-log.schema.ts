import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type AuditLogDocument = HydratedDocument<AuditLog>;

/** Append-only audit record. Never updated or deleted — the ledger of who did what. */
@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_logs' })
export class AuditLog {
  @Prop({ required: true, index: true })
  actorId!: string;

  @Prop()
  actorEmail?: string;

  @Prop({ required: true, index: true })
  action!: string;

  @Prop({ required: true })
  resource!: string;

  @Prop({ type: Object })
  metadata?: Record<string, unknown>;

  @Prop()
  ip?: string;

  @Prop()
  method?: string;

  @Prop()
  path?: string;

  @Prop()
  statusCode?: number;

  @Prop({ required: true, default: 'system', index: true })
  tenantId!: string;
}

export const AuditLogSchema = SchemaFactory.createForClass(AuditLog);

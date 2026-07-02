import { Schema } from 'mongoose';

/**
 * One immutable transition record (CLAUDE.md append-only history). Reused for any status/standing
 * timeline — employee status, student status, student standing — by registering it under different
 * model names + collections. Never updated or deleted; `createdAt` only, no `updatedAt`.
 */
export interface StatusEventDocument {
  _id?: unknown;
  subjectId: string;
  from: string | null;
  to: string;
  reason?: string;
  by: string;
  tenantId: string;
  createdAt?: Date;
}

export function buildStatusEventSchema(): Schema {
  const schema = new Schema(
    {
      subjectId: { type: String, required: true, index: true },
      from: { type: String, default: null },
      to: { type: String, required: true },
      reason: { type: String },
      by: { type: String, required: true },
      tenantId: { type: String, required: true, default: 'system', index: true },
    },
    { timestamps: { createdAt: true, updatedAt: false } },
  );
  schema.index({ tenantId: 1, subjectId: 1, createdAt: 1 });
  return schema;
}

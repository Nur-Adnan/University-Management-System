import type { Schema } from 'mongoose';

/**
 * Add the base fields (CLAUDE.md §4) + their indexes to an already-created schema. Call once per
 * domain schema, right after `SchemaFactory.createForClass`. Timestamps and `optimisticConcurrency`
 * stay in each schema's `@Schema()` options because Mongoose wires the timestamp hooks at schema
 * construction — setting them afterwards would not register the hooks.
 *
 * `campusId` is indexed here, fixing the gap where `User.primaryCampusId` is unindexed.
 */
export function applyBaseSchema(schema: Schema): void {
  schema.add({
    tenantId: { type: String, required: true, default: 'system', index: true },
    campusId: { type: String, default: null, index: true },
    createdBy: { type: String, required: true, default: 'system' },
    deletedAt: { type: Date, default: null, index: true },
  });
}

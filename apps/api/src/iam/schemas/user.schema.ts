import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import type { Role, UserStatus } from '@ums/shared';

export type UserDocument = HydratedDocument<User>;

/**
 * Domain identity (source of truth for roles/campus/profile links). Bridged to Supabase Auth
 * (credentials) by `supabaseId`. Base fields per CLAUDE.md §4; optimistic concurrency via __v.
 */
@Schema({ timestamps: true, collection: 'users', optimisticConcurrency: true })
export class User {
  @Prop({ required: true, unique: true, index: true })
  supabaseId!: string;

  @Prop({ required: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ type: [String], default: ['Student'] })
  roles!: Role[];

  @Prop({ type: String, default: null })
  primaryCampusId!: string | null;

  @Prop({ type: String, default: null })
  personId!: string | null;

  @Prop({ type: String, default: 'active' })
  status!: UserStatus;

  @Prop({ required: true, default: 'system', index: true })
  tenantId!: string;

  @Prop({ default: 'system' })
  createdBy!: string;

  @Prop({ type: Date, default: null })
  deletedAt!: Date | null;
}

export const UserSchema = SchemaFactory.createForClass(User);

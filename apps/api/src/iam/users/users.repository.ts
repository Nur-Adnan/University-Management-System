import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ForbiddenError, type Role } from '@ums/shared';
import { User, type UserDocument } from '../schemas/user.schema';

export interface UpsertUserInput {
  supabaseId: string;
  email: string;
  roles: Role[];
  createdBy: string;
}

/** The only place that touches the users collection. */
@Injectable()
export class UsersRepository {
  constructor(@InjectModel(User.name) private readonly model: Model<UserDocument>) {}

  findBySupabaseId(supabaseId: string): Promise<UserDocument | null> {
    return this.model.findOne({ supabaseId, deletedAt: null }).exec();
  }

  /**
   * Find-or-create keyed on supabaseId, concurrency-safe via the unique index: if two requests
   * race, one insert wins and the loser catches the duplicate-key error and re-reads.
   */
  async upsertBySupabaseId(
    input: UpsertUserInput,
  ): Promise<{ user: UserDocument; created: boolean }> {
    const existing = await this.findBySupabaseId(input.supabaseId);
    if (existing) return { user: existing, created: false };
    try {
      const user = await this.model.create({
        supabaseId: input.supabaseId,
        email: input.email,
        roles: input.roles,
        createdBy: input.createdBy,
      });
      return { user, created: true };
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        // Re-read including soft-deleted: distinguishes a concurrent first-login (return the
        // winner) from a soft-deleted account trying to re-login (deny cleanly, no leaked 500).
        const existing = await this.model.findOne({ supabaseId: input.supabaseId }).exec();
        if (existing) {
          if (existing.deletedAt) throw new ForbiddenError('Account is disabled');
          return { user: existing, created: false };
        }
      }
      throw err;
    }
  }

  async list(skip: number, limit: number): Promise<[UserDocument[], number]> {
    return Promise.all([
      this.model.find({ deletedAt: null }).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(),
      this.model.countDocuments({ deletedAt: null }).exec(),
    ]);
  }
}

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000;
}

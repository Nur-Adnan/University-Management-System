import { Injectable } from '@nestjs/common';
import type { Role } from '@ums/shared';
import { UsersRepository } from './users.repository';
import type { UserDocument } from '../schemas/user.schema';

export interface ProvisionInput {
  supabaseId: string;
  email: string;
  defaultRoles: Role[];
}

@Injectable()
export class UsersService {
  constructor(private readonly repo: UsersRepository) {}

  /** Just-in-time provisioning: returns the existing domain user or creates one on first login. */
  provision(input: ProvisionInput): Promise<{ user: UserDocument; created: boolean }> {
    return this.repo.upsertBySupabaseId({
      supabaseId: input.supabaseId,
      email: input.email,
      roles: input.defaultRoles,
      createdBy: 'system',
    });
  }

  findBySupabaseId(supabaseId: string): Promise<UserDocument | null> {
    return this.repo.findBySupabaseId(supabaseId);
  }

  list(skip: number, limit: number): Promise<[UserDocument[], number]> {
    return this.repo.list(skip, limit);
  }
}

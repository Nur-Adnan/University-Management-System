import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import { User, UserSchema, type UserDocument } from '../schemas/user.schema';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';

describe('UsersService provisioning', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let service: UsersService;
  let model: Model<UserDocument>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
      ],
      providers: [UsersRepository, UsersService],
    }).compile();
    service = moduleRef.get(UsersService);
    model = moduleRef.get(getModelToken(User.name));
    // Ensure the unique index on supabaseId is built before the concurrency race test.
    await model.syncIndexes();
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  it('creates a user on first login and is idempotent thereafter', async () => {
    const first = await service.provision({
      supabaseId: 'sb-1',
      email: 'a@b.com',
      defaultRoles: ['Student'],
    });
    expect(first.created).toBe(true);

    const second = await service.provision({
      supabaseId: 'sb-1',
      email: 'a@b.com',
      defaultRoles: ['Student'],
    });
    expect(second.created).toBe(false);
    expect(String(second.user._id)).toBe(String(first.user._id));
  });

  it('does not duplicate under concurrent first-login (unique-index race)', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        service.provision({ supabaseId: 'sb-2', email: 'c@d.com', defaultRoles: ['Student'] }),
      ),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => String(r.user._id))).size).toBe(1);
    expect(await model.countDocuments({ supabaseId: 'sb-2' })).toBe(1);
  });

  it('denies re-login for a soft-deleted account instead of leaking a 500', async () => {
    const { user } = await service.provision({
      supabaseId: 'sb-3',
      email: 'd@e.com',
      defaultRoles: ['Student'],
    });
    await model.updateOne({ _id: user._id }, { $set: { deletedAt: new Date() } });
    await expect(
      service.provision({ supabaseId: 'sb-3', email: 'd@e.com', defaultRoles: ['Student'] }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

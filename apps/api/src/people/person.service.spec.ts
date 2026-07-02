import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import { Person, PersonSchema, type PersonDocument } from './schemas/person.schema';
import { PersonRepository } from './person.repository';
import { PersonService } from './person.service';

const ctx = { tenantId: 'system', campusId: null, userId: 'hr-1' };

describe('PersonService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let people: PersonService;
  let model: Model<PersonDocument>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        MongooseModule.forFeature([{ name: Person.name, schema: PersonSchema }]),
      ],
      providers: [PersonRepository, PersonService],
    }).compile();
    people = moduleRef.get(PersonService);
    model = moduleRef.get(getModelToken(Person.name));
    await model.syncIndexes();
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  it('enforces unique nationalId per tenant', async () => {
    await people.create({ fullName: 'Ada Lovelace', nationalId: 'NID-1' }, ctx);
    await expect(
      people.create({ fullName: 'Ada Clone', nationalId: 'NID-1' }, ctx),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('allows multiple persons with no nationalId (partial index ignores absent values)', async () => {
    await expect(people.create({ fullName: 'Anon One' }, ctx)).resolves.toBeTruthy();
    await expect(people.create({ fullName: 'Anon Two' }, ctx)).resolves.toBeTruthy();
  });

  it('frees a nationalId after the holder is soft-deleted', async () => {
    const p = await people.create({ fullName: 'Grace Hopper', nationalId: 'NID-2' }, ctx);
    await people.remove(String(p._id), ctx);
    await expect(
      people.create({ fullName: 'Grace II', nationalId: 'NID-2' }, ctx),
    ).resolves.toBeTruthy();
  });
});

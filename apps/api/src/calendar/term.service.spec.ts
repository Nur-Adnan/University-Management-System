import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import type { TermCreate, TermType } from '@ums/shared';
import { Term, TermSchema, type TermDocument } from './schemas/term.schema';
import { TermRepository } from './term.repository';
import { TermService } from './term.service';

const ctx = { tenantId: 'system', campusId: null, userId: 'registrar-1' };

function termInput(year: number, type: TermType = 'Fall'): TermCreate {
  return {
    name: `${type} ${year}`,
    year,
    type,
    startDate: new Date(`${year}-09-01`),
    endDate: new Date(`${year}-12-20`),
    registrationStart: new Date(`${year}-08-01`),
    registrationEnd: new Date(`${year}-08-20`),
    addDropStart: new Date(`${year}-09-01`),
    addDropEnd: new Date(`${year}-09-10`),
  };
}

describe('TermService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let service: TermService;
  let model: Model<TermDocument>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        MongooseModule.forFeature([{ name: Term.name, schema: TermSchema }]),
      ],
      providers: [TermRepository, TermService],
    }).compile();
    service = moduleRef.get(TermService);
    model = moduleRef.get(getModelToken(Term.name));
    await model.syncIndexes();
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  it('creates a term defaulting to Planned and reads it back', async () => {
    const created = await service.create(termInput(2026), ctx);
    expect(created.status).toBe('Planned');
    const found = await service.get(String(created._id), ctx);
    expect(found.name).toBe('Fall 2026');
  });

  it('rejects a duplicate (year, type) with a Conflict', async () => {
    await service.create(termInput(2027), ctx);
    await expect(service.create(termInput(2027), ctx)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('frees the (year, type) slot after soft delete (partial unique index)', async () => {
    const t = await service.create(termInput(2028), ctx);
    await service.remove(String(t._id), ctx);
    await expect(service.create(termInput(2028), ctx)).resolves.toBeTruthy();
  });

  it('advances the lifecycle one legal step and rejects skips', async () => {
    const t = await service.create(termInput(2029), ctx);
    const id = String(t._id);
    await expect(service.changeStatus(id, 'AddDrop', ctx)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const open = await service.changeStatus(id, 'RegistrationOpen', ctx);
    expect(open.status).toBe('RegistrationOpen');
    // idempotent: re-issuing the current status is a no-op, not an error.
    expect((await service.changeStatus(id, 'RegistrationOpen', ctx)).status).toBe(
      'RegistrationOpen',
    );
    await expect(service.changeStatus(id, 'Closed', ctx)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('rejects an update that inverts a date ordering against stored values', async () => {
    const t = await service.create(termInput(2032), ctx);
    // Patch only endDate to before the untouched stored startDate — create would have rejected this.
    await expect(
      service.update(String(t._id), { endDate: new Date('2000-01-01') }, ctx),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('does not double-create the same term under a concurrent race (unique index)', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => service.create(termInput(2031, 'Spring'), ctx)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await model.countDocuments({ year: 2031, type: 'Spring', deletedAt: null })).toBe(1);
  });
});

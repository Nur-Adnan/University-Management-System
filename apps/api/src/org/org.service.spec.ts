import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import type { CurriculumCreate } from '@ums/shared';
import {
  buildCurriculumLockSchema,
  CURRICULUM_ACTIVATION_LOCK,
  Curriculum,
  CurriculumSchema,
  type CurriculumDocument,
  Department,
  DepartmentSchema,
  Faculty,
  FacultySchema,
  Program,
  ProgramSchema,
} from './org.schemas';
import {
  CurriculumRepository,
  DepartmentRepository,
  FacultyRepository,
  ProgramRepository,
} from './org.repositories';
import {
  CurriculumService,
  DepartmentService,
  FacultyService,
  ProgramService,
} from './org.services';

const ctx = { tenantId: 'system', campusId: null, userId: 'registrar-1' };

describe('Org context', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let faculties: FacultyService;
  let departments: DepartmentService;
  let programs: ProgramService;
  let curricula: CurriculumService;
  let curriculumModel: Model<CurriculumDocument>;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        MongooseModule.forFeature([
          { name: Faculty.name, schema: FacultySchema },
          { name: Department.name, schema: DepartmentSchema },
          { name: Program.name, schema: ProgramSchema },
          { name: Curriculum.name, schema: CurriculumSchema },
          {
            name: CURRICULUM_ACTIVATION_LOCK,
            schema: buildCurriculumLockSchema(),
            collection: 'curriculum_activation_locks',
          },
        ]),
      ],
      providers: [
        FacultyRepository,
        DepartmentRepository,
        ProgramRepository,
        CurriculumRepository,
        FacultyService,
        DepartmentService,
        ProgramService,
        CurriculumService,
      ],
    }).compile();
    faculties = moduleRef.get(FacultyService);
    departments = moduleRef.get(DepartmentService);
    programs = moduleRef.get(ProgramService);
    curricula = moduleRef.get(CurriculumService);
    curriculumModel = moduleRef.get(getModelToken(Curriculum.name));
    await Promise.all([
      moduleRef.get<Model<unknown>>(getModelToken(Faculty.name)).syncIndexes(),
      moduleRef.get<Model<unknown>>(getModelToken(Department.name)).syncIndexes(),
      moduleRef.get<Model<unknown>>(getModelToken(Program.name)).syncIndexes(),
      curriculumModel.syncIndexes(),
      moduleRef.get<Model<unknown>>(getModelToken(CURRICULUM_ACTIVATION_LOCK)).syncIndexes(),
    ]);
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  let seq = 0;
  async function makeProgram(): Promise<string> {
    const n = seq++;
    const f = await faculties.create({ name: `Engineering ${n}`, code: `ENG${n}` }, ctx);
    const d = await departments.create(
      { facultyId: String(f._id), name: `CSE ${n}`, code: `CSE${n}` },
      ctx,
    );
    const p = await programs.create(
      {
        departmentId: String(d._id),
        name: `BSc CSE ${n}`,
        code: `BCSE${n}`,
        degreeType: 'BSc',
        totalCredits: 140,
      },
      ctx,
    );
    return String(p._id);
  }

  it('rejects a duplicate faculty code with a Conflict', async () => {
    await faculties.create({ name: 'Science', code: 'SCI' }, ctx);
    await expect(faculties.create({ name: 'Science 2', code: 'SCI' }, ctx)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('refuses to create a department under a missing faculty', async () => {
    await expect(
      departments.create(
        { facultyId: '0123456789abcdef01234567', name: 'Ghost', code: 'GHOST' },
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('refuses to create a program under a missing department', async () => {
    await expect(
      programs.create(
        {
          departmentId: '0123456789abcdef01234567',
          name: 'X',
          code: 'X1',
          degreeType: 'BSc',
          totalCredits: 120,
        },
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('versions curricula per program and computes totalCredits', async () => {
    const programId = await makeProgram();
    const reqs: CurriculumCreate['requirements'] = [
      { courseCode: 'CS101', title: 'Intro', credits: 3, kind: 'core' },
      { courseCode: 'CS102', title: 'DS', credits: 4, kind: 'core' },
    ];
    const v1 = await curricula.create({ programId, requirements: reqs }, ctx);
    const v2 = await curricula.create({ programId, requirements: reqs }, ctx);
    expect(v1.version).toBe(1);
    expect(v2.version).toBe(2);
    expect(v1.totalCredits).toBe(7);
  });

  it('keeps at most one active curriculum version per program', async () => {
    const programId = await makeProgram();
    const reqs: CurriculumCreate['requirements'] = [
      { courseCode: 'CS101', title: 'Intro', credits: 3, kind: 'core' },
    ];
    const v1 = await curricula.create({ programId, requirements: reqs }, ctx);
    const v2 = await curricula.create({ programId, requirements: reqs }, ctx);
    await curricula.activate(String(v1._id), ctx);
    await curricula.activate(String(v2._id), ctx);
    const active = await curriculumModel.countDocuments({
      programId,
      status: 'active',
      deletedAt: null,
    });
    expect(active).toBe(1);
    const refreshedV1 = await curricula.get(String(v1._id), ctx);
    expect(refreshedV1.status).toBe('archived');
  });

  it('never lets two draft versions both become active under a concurrent activation race', async () => {
    // Both start 'draft' (neither is active yet), so a naive activate() has no shared active row to
    // serialize on — a snapshot-isolation write-skew could let both commit as 'active' at once.
    // Unlike seat reservation, activating isn't a scarce resource: there's no reason to reject either
    // caller. The lock only needs to guarantee the *outcome* is consistent — the later-serialized
    // activation correctly archives whichever version the lock ordered first, so exactly one version
    // ends up active regardless of which caller's request happened to serialize first or second.
    const programId = await makeProgram();
    const reqs: CurriculumCreate['requirements'] = [
      { courseCode: 'CS101', title: 'Intro', credits: 3, kind: 'core' },
    ];
    const v1 = await curricula.create({ programId, requirements: reqs }, ctx);
    const v2 = await curricula.create({ programId, requirements: reqs }, ctx);
    const results = await Promise.allSettled([
      curricula.activate(String(v1._id), ctx),
      curricula.activate(String(v2._id), ctx),
    ]);
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const activeDocs = await curriculumModel.find({ programId, status: 'active', deletedAt: null });
    expect(activeDocs).toHaveLength(1);
  });

  it('does not double-assign a curriculum version under a concurrent race', async () => {
    const programId = await makeProgram();
    const reqs: CurriculumCreate['requirements'] = [
      { courseCode: 'CS101', title: 'Intro', credits: 3, kind: 'core' },
    ];
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => curricula.create({ programId, requirements: reqs }, ctx)),
    );
    const created = results.filter((r) => r.status === 'fulfilled');
    // Each create computes max+1; the unique (program, version) index lets only distinct versions win.
    const versions = created
      .map((r) => (r as PromiseFulfilledResult<CurriculumDocument>).value.version)
      .sort();
    expect(new Set(versions).size).toBe(versions.length);
  });
});

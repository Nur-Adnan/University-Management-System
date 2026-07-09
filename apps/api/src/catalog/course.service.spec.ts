import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import { Department, DepartmentSchema, Faculty, FacultySchema } from '../org/org.schemas';
import { DepartmentRepository, FacultyRepository } from '../org/org.repositories';
import { DepartmentService, FacultyService } from '../org/org.services';
import {
  COURSE_PREREQ_LOCK,
  Course,
  CourseSchema,
  buildCoursePrereqLockSchema,
} from './schemas/course.schema';
import { CourseRepository } from './course.repository';
import { CourseService } from './course.service';

const ctx = { tenantId: 'system', campusId: null, userId: 'registrar-1' };

describe('CourseService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let faculties: FacultyService;
  let departments: DepartmentService;
  let courses: CourseService;
  let departmentId: string;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        MongooseModule.forFeature([
          { name: Faculty.name, schema: FacultySchema },
          { name: Department.name, schema: DepartmentSchema },
          { name: Course.name, schema: CourseSchema },
          { name: COURSE_PREREQ_LOCK, schema: buildCoursePrereqLockSchema() },
        ]),
      ],
      providers: [
        FacultyRepository,
        DepartmentRepository,
        CourseRepository,
        FacultyService,
        DepartmentService,
        CourseService,
      ],
    }).compile();
    faculties = moduleRef.get(FacultyService);
    departments = moduleRef.get(DepartmentService);
    courses = moduleRef.get(CourseService);
    await moduleRef.get<Model<unknown>>(getModelToken(Course.name)).syncIndexes();
    // The lock's unique {tenantId} index is load-bearing: it forces a first-time-upsert race to
    // serialize on one row instead of inserting two independent lock docs (the curriculum lesson).
    await moduleRef.get<Model<unknown>>(getModelToken(COURSE_PREREQ_LOCK)).syncIndexes();

    const f = await faculties.create({ name: 'Engineering', code: 'ENG' }, ctx);
    const d = await departments.create({ facultyId: String(f._id), name: 'CSE', code: 'CSE' }, ctx);
    departmentId = String(d._id);
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  const base = (code: string) => ({
    code,
    title: `Course ${code}`,
    credits: 3,
    departmentId,
    isLab: false,
    prerequisites: [] as string[],
  });

  it('rejects a course under a missing department', async () => {
    await expect(
      courses.create({ ...base('X1'), departmentId: '0123456789abcdef01234567' }, ctx),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('rejects a duplicate course code', async () => {
    await courses.create(base('CS101'), ctx);
    await expect(courses.create(base('CS101'), ctx)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects a prerequisite that does not exist', async () => {
    await expect(
      courses.create({ ...base('CS201'), prerequisites: ['0123456789abcdef01234567'] }, ctx),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('rejects a prerequisite cycle', async () => {
    const a = await courses.create(base('CS301'), ctx);
    const b = await courses.create({ ...base('CS302'), prerequisites: [String(a._id)] }, ctx);
    // A now requiring B closes the loop A -> B -> A.
    await expect(
      courses.update(String(a._id), { prerequisites: [String(b._id)] }, ctx),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('rejects a course listing itself as a prerequisite', async () => {
    const c = await courses.create(base('CS401'), ctx);
    await expect(
      courses.update(String(c._id), { prerequisites: [String(c._id)] }, ctx),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('serializes concurrent prerequisite updates so two courses cannot form a cycle', async () => {
    const a = await courses.create(base('CS501'), ctx);
    const b = await courses.create(base('CS502'), ctx);
    // Race the two mutually-referencing edges. Each read alone sees the other's empty prerequisites,
    // so without a shared serialization point both DFS checks pass and both commit an A->B->A cycle.
    const results = await Promise.allSettled([
      courses.update(String(a._id), { prerequisites: [String(b._id)] }, ctx),
      courses.update(String(b._id), { prerequisites: [String(a._id)] }, ctx),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [ra, rb] = await Promise.all([
      courses.get(String(a._id), ctx),
      courses.get(String(b._id), ctx),
    ]);
    // The graph stays acyclic: exactly one of the two directed edges survives.
    expect(ra.prerequisites.length + rb.prerequisites.length).toBe(1);
  });
});

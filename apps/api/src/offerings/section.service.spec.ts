import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import type { SectionCreate, TermType } from '@ums/shared';
import { buildStatusEventSchema } from '../database/status-event.schema';
import { Term, TermSchema } from '../calendar/schemas/term.schema';
import { TermRepository } from '../calendar/term.repository';
import { TermService } from '../calendar/term.service';
import {
  COURSE_PREREQ_LOCK,
  Course,
  CourseSchema,
  buildCoursePrereqLockSchema,
} from '../catalog/schemas/course.schema';
import { CourseRepository } from '../catalog/course.repository';
import { CourseService } from '../catalog/course.service';
import { Department, DepartmentSchema, Faculty, FacultySchema } from '../org/org.schemas';
import { DepartmentRepository, FacultyRepository } from '../org/org.repositories';
import { DepartmentService, FacultyService } from '../org/org.services';
import { Person, PersonSchema } from '../people/schemas/person.schema';
import { PersonRepository } from '../people/person.repository';
import { PersonService } from '../people/person.service';
import {
  Employee,
  EMPLOYEE_STATUS_EVENT,
  EmployeeSchema,
} from '../employees/schemas/employee.schema';
import { EmployeeRepository } from '../employees/employee.repository';
import { EmployeeService } from '../employees/employee.service';
import {
  SECTION_SCHEDULING_LOCK,
  Section,
  SectionSchema,
  buildSectionLockSchema,
} from './schemas/section.schema';
import { SectionRepository } from './section.repository';
import { SectionService } from './section.service';

const ctx = { tenantId: 'system', campusId: null, userId: 'registrar-1' };

describe('SectionService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let sections: SectionService;
  let terms: TermService;
  let courseId: string;
  let termId: string;
  let facultyA: string;
  let facultyB: string;

  function termInput(year: number, type: TermType = 'Fall') {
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
          { name: Term.name, schema: TermSchema },
          { name: Person.name, schema: PersonSchema },
          { name: Employee.name, schema: EmployeeSchema },
          {
            name: EMPLOYEE_STATUS_EVENT,
            schema: buildStatusEventSchema(),
            collection: 'employee_status_events',
          },
          { name: Section.name, schema: SectionSchema },
          {
            name: SECTION_SCHEDULING_LOCK,
            schema: buildSectionLockSchema(),
            collection: 'section_scheduling_locks',
          },
        ]),
      ],
      providers: [
        FacultyRepository,
        DepartmentRepository,
        CourseRepository,
        TermRepository,
        PersonRepository,
        EmployeeRepository,
        SectionRepository,
        FacultyService,
        DepartmentService,
        CourseService,
        TermService,
        PersonService,
        EmployeeService,
        SectionService,
      ],
    }).compile();
    sections = moduleRef.get(SectionService);
    terms = moduleRef.get(TermService);
    await moduleRef.get<Model<unknown>>(getModelToken(Section.name)).syncIndexes();
    await moduleRef.get<Model<unknown>>(getModelToken(SECTION_SCHEDULING_LOCK)).syncIndexes();

    const faculties = moduleRef.get(FacultyService);
    const departments = moduleRef.get(DepartmentService);
    const courses = moduleRef.get(CourseService);
    const people = moduleRef.get(PersonService);
    const employees = moduleRef.get(EmployeeService);

    const f = await faculties.create({ name: 'Engineering', code: 'ENG' }, ctx);
    const d = await departments.create({ facultyId: String(f._id), name: 'CSE', code: 'CSE' }, ctx);
    const c = await courses.create(
      {
        code: 'CS101',
        title: 'Intro',
        credits: 3,
        departmentId: String(d._id),
        isLab: false,
        prerequisites: [],
      },
      ctx,
    );
    courseId = String(c._id);
    const t = await terms.create(termInput(2026), ctx);
    termId = String(t._id);
    const p1 = await people.create({ fullName: 'Prof A' }, ctx);
    const p2 = await people.create({ fullName: 'Prof B' }, ctx);
    const e1 = await employees.create(
      {
        personId: String(p1._id),
        employeeNo: 'F1',
        departmentId: String(d._id),
        designation: 'Prof',
        employmentType: 'full_time',
      },
      ctx,
    );
    const e2 = await employees.create(
      {
        personId: String(p2._id),
        employeeNo: 'F2',
        departmentId: String(d._id),
        designation: 'Prof',
        employmentType: 'full_time',
      },
      ctx,
    );
    facultyA = String(e1._id);
    facultyB = String(e2._id);
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  const sec = (over: Partial<SectionCreate>): SectionCreate => ({
    courseId,
    termId,
    sectionCode: 'A',
    facultyIds: [facultyA],
    capacity: 40,
    room: 'R1',
    scheduleSlots: [{ day: 'Mon', start: '09:00', end: '10:30' }],
    ...over,
  });

  it('creates a section when references exist and there is no clash', async () => {
    const s = await sections.create(sec({ sectionCode: 'A1' }), ctx);
    expect(s.sectionCode).toBe('A1');
  });

  it('rejects a room double-booking', async () => {
    await sections.create(
      sec({
        sectionCode: 'ROOM1',
        room: 'R2',
        facultyIds: [facultyA],
        scheduleSlots: [{ day: 'Tue', start: '09:00', end: '10:30' }],
      }),
      ctx,
    );
    // Different instructor (B), same room R2, overlapping Tue slot → a pure room clash.
    await expect(
      sections.create(
        sec({
          sectionCode: 'ROOM2',
          room: 'R2',
          facultyIds: [facultyB],
          scheduleSlots: [{ day: 'Tue', start: '10:00', end: '11:00' }],
        }),
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects an instructor double-booking', async () => {
    await sections.create(
      sec({
        sectionCode: 'INS1',
        room: 'R10',
        facultyIds: [facultyA],
        scheduleSlots: [{ day: 'Wed', start: '09:00', end: '10:30' }],
      }),
      ctx,
    );
    await expect(
      sections.create(
        sec({
          sectionCode: 'INS2',
          room: 'R11',
          facultyIds: [facultyA],
          scheduleSlots: [{ day: 'Wed', start: '10:00', end: '11:00' }],
        }),
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects a duplicate sectionCode within a course+term', async () => {
    await sections.create(
      sec({
        sectionCode: 'DUP',
        room: 'R20',
        scheduleSlots: [{ day: 'Thu', start: '09:00', end: '10:30' }],
      }),
      ctx,
    );
    await expect(
      sections.create(
        sec({
          sectionCode: 'DUP',
          room: 'R21',
          facultyIds: [facultyB],
          scheduleSlots: [{ day: 'Thu', start: '14:00', end: '15:00' }],
        }),
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('refuses to schedule into a closed term', async () => {
    const closed = await terms.create(termInput(2027), ctx);
    const id = String(closed._id);
    await terms.changeStatus(id, 'RegistrationOpen', ctx);
    await terms.changeStatus(id, 'AddDrop', ctx);
    await terms.changeStatus(id, 'InProgress', ctx);
    await terms.changeStatus(id, 'Closed', ctx);
    await expect(
      sections.create(
        sec({
          sectionCode: 'CL',
          termId: id,
          room: 'RX',
          scheduleSlots: [{ day: 'Fri', start: '09:00', end: '10:00' }],
        }),
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('refuses to update a section once its term has closed', async () => {
    const term2 = await terms.create(termInput(2028), ctx);
    const id2 = String(term2._id);
    const s = await sections.create(
      sec({
        sectionCode: 'FRZ',
        termId: id2,
        room: 'RFRZ',
        scheduleSlots: [{ day: 'Mon', start: '08:00', end: '09:00' }],
      }),
      ctx,
    );
    await terms.changeStatus(id2, 'RegistrationOpen', ctx);
    await terms.changeStatus(id2, 'AddDrop', ctx);
    await terms.changeStatus(id2, 'InProgress', ctx);
    await terms.changeStatus(id2, 'Closed', ctx);
    await expect(sections.update(String(s._id), { room: 'RNEW' }, ctx)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('serializes concurrent conflicting section creation (exactly one wins)', async () => {
    const slot = [{ day: 'Sat' as const, start: '09:00', end: '10:30' }];
    const results = await Promise.allSettled([
      sections.create(
        sec({ sectionCode: 'RACE1', room: 'R-RACE', facultyIds: [facultyB], scheduleSlots: slot }),
        ctx,
      ),
      sections.create(
        sec({ sectionCode: 'RACE2', room: 'R-RACE', facultyIds: [facultyB], scheduleSlots: slot }),
        ctx,
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });
});

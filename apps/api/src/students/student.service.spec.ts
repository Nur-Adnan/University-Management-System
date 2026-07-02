import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import type { Role, StudentCreate } from '@ums/shared';
import { buildStatusEventSchema } from '../database/status-event.schema';
import { Term, TermSchema } from '../calendar/schemas/term.schema';
import { TermRepository } from '../calendar/term.repository';
import { TermService } from '../calendar/term.service';
import {
  Department,
  DepartmentSchema,
  Faculty,
  FacultySchema,
  Program,
  ProgramSchema,
} from '../org/org.schemas';
import {
  DepartmentRepository,
  FacultyRepository,
  ProgramRepository,
} from '../org/org.repositories';
import { DepartmentService, FacultyService, ProgramService } from '../org/org.services';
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
  STUDENT_STANDING_EVENT,
  STUDENT_STATUS_EVENT,
  Student,
  StudentSchema,
} from './schemas/student.schema';
import { StudentRepository } from './student.repository';
import { StudentService, type StudentScope } from './student.service';

const registrar: StudentScope = {
  tenantId: 'system',
  campusId: null,
  userId: 'reg-1',
  roles: ['Registrar'] as Role[],
  personId: null,
};

describe('StudentService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let students: StudentService;
  let people: PersonService;
  let programId: string;
  let termId: string;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        MongooseModule.forFeature([
          { name: Faculty.name, schema: FacultySchema },
          { name: Department.name, schema: DepartmentSchema },
          { name: Program.name, schema: ProgramSchema },
          { name: Term.name, schema: TermSchema },
          { name: Person.name, schema: PersonSchema },
          { name: Employee.name, schema: EmployeeSchema },
          {
            name: EMPLOYEE_STATUS_EVENT,
            schema: buildStatusEventSchema(),
            collection: 'employee_status_events',
          },
          { name: Student.name, schema: StudentSchema },
          {
            name: STUDENT_STATUS_EVENT,
            schema: buildStatusEventSchema(),
            collection: 'student_status_events',
          },
          {
            name: STUDENT_STANDING_EVENT,
            schema: buildStatusEventSchema(),
            collection: 'student_standing_events',
          },
        ]),
      ],
      providers: [
        FacultyRepository,
        DepartmentRepository,
        ProgramRepository,
        TermRepository,
        PersonRepository,
        EmployeeRepository,
        StudentRepository,
        FacultyService,
        DepartmentService,
        ProgramService,
        TermService,
        PersonService,
        EmployeeService,
        StudentService,
      ],
    }).compile();
    students = moduleRef.get(StudentService);
    people = moduleRef.get(PersonService);
    await moduleRef.get<Model<unknown>>(getModelToken(Student.name)).syncIndexes();

    const faculties = moduleRef.get(FacultyService);
    const departments = moduleRef.get(DepartmentService);
    const programs = moduleRef.get(ProgramService);
    const terms = moduleRef.get(TermService);
    const f = await faculties.create({ name: 'Engineering', code: 'ENG' }, registrar);
    const d = await departments.create(
      { facultyId: String(f._id), name: 'CSE', code: 'CSE' },
      registrar,
    );
    const p = await programs.create(
      {
        departmentId: String(d._id),
        name: 'BSc CSE',
        code: 'BCSE',
        degreeType: 'BSc',
        totalCredits: 140,
      },
      registrar,
    );
    programId = String(p._id);
    const t = await terms.create(
      {
        name: 'Fall 2026',
        year: 2026,
        type: 'Fall',
        startDate: new Date('2026-09-01'),
        endDate: new Date('2026-12-20'),
        registrationStart: new Date('2026-08-01'),
        registrationEnd: new Date('2026-08-20'),
        addDropStart: new Date('2026-09-01'),
        addDropEnd: new Date('2026-09-10'),
      },
      registrar,
    );
    termId = String(t._id);
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  let n = 0;
  async function newPerson(): Promise<string> {
    const p = await people.create({ fullName: `Student Person ${n++}` }, registrar);
    return String(p._id);
  }
  const studentInput = (personId: string, studentNo: string): StudentCreate => ({
    personId,
    studentNo,
    programId,
    batch: '2026',
    admissionTermId: termId,
  });

  it('rejects a student under a missing program', async () => {
    await expect(
      students.create(
        { ...studentInput(await newPerson(), 'S0'), programId: '0123456789abcdef01234567' },
        registrar,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('allows only one student per person', async () => {
    const personId = await newPerson();
    await students.create(studentInput(personId, 'S100'), registrar);
    await expect(students.create(studentInput(personId, 'S101'), registrar)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('does not double-assign a studentNo under a concurrent race', async () => {
    const persons = await Promise.all([newPerson(), newPerson(), newPerson(), newPerson()]);
    const results = await Promise.allSettled(
      persons.map((personId) => students.create(studentInput(personId, 'S-RACE'), registrar)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('records append-only status + standing history and rejects illegal status moves', async () => {
    const s = await students.create(studentInput(await newPerson(), 'S200'), registrar);
    const id = String(s._id);
    await students.changeStatus(id, 'probation', 'low GPA', registrar);
    await students.changeStanding(id, 'warning', 'GPA < 2.0', registrar);
    await students.changeStatus(id, 'active', 'recovered', registrar);
    expect((await students.statusHistory(id, registrar)).map((h) => h.to)).toEqual([
      'probation',
      'active',
    ]);
    expect((await students.standingHistory(id, registrar)).map((h) => h.to)).toEqual(['warning']);
    await expect(
      students.changeStatus(id, 'prospective', undefined, registrar),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('scopes reads: a Student sees only their own record, a Registrar sees all', async () => {
    const ownPerson = await newPerson();
    const own = await students.create(studentInput(ownPerson, 'S300'), registrar);
    const other = await students.create(studentInput(await newPerson(), 'S301'), registrar);
    const selfScope: StudentScope = {
      tenantId: 'system',
      campusId: null,
      userId: 'self-user',
      roles: ['Student'] as Role[],
      personId: ownPerson,
    };
    await expect(students.get(String(own._id), selfScope)).resolves.toBeTruthy();
    await expect(students.get(String(other._id), selfScope)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const [, selfTotal] = await students.list({ page: 1, pageSize: 20 }, selfScope);
    expect(selfTotal).toBe(1);
    const [, regTotal] = await students.list({ page: 1, pageSize: 20 }, registrar);
    expect(regTotal).toBeGreaterThan(1);
  });
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import type { EmployeeCreate } from '@ums/shared';
import { buildStatusEventSchema } from '../database/status-event.schema';
import { Department, DepartmentSchema, Faculty, FacultySchema } from '../org/org.schemas';
import { DepartmentRepository, FacultyRepository } from '../org/org.repositories';
import { DepartmentService, FacultyService } from '../org/org.services';
import { Person, PersonSchema } from '../people/schemas/person.schema';
import { PersonRepository } from '../people/person.repository';
import { PersonService } from '../people/person.service';
import { Employee, EMPLOYEE_STATUS_EVENT, EmployeeSchema } from './schemas/employee.schema';
import { EmployeeRepository } from './employee.repository';
import { EmployeeService } from './employee.service';

const ctx = { tenantId: 'system', campusId: null, userId: 'hr-1' };

describe('EmployeeService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let people: PersonService;
  let faculties: FacultyService;
  let departments: DepartmentService;
  let employees: EmployeeService;
  let departmentId: string;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(replSet.getUri()),
        MongooseModule.forFeature([
          { name: Faculty.name, schema: FacultySchema },
          { name: Department.name, schema: DepartmentSchema },
          { name: Person.name, schema: PersonSchema },
          { name: Employee.name, schema: EmployeeSchema },
          {
            name: EMPLOYEE_STATUS_EVENT,
            schema: buildStatusEventSchema(),
            collection: 'employee_status_events',
          },
        ]),
      ],
      providers: [
        FacultyRepository,
        DepartmentRepository,
        PersonRepository,
        EmployeeRepository,
        FacultyService,
        DepartmentService,
        PersonService,
        EmployeeService,
      ],
    }).compile();
    people = moduleRef.get(PersonService);
    faculties = moduleRef.get(FacultyService);
    departments = moduleRef.get(DepartmentService);
    employees = moduleRef.get(EmployeeService);
    await moduleRef.get<Model<unknown>>(getModelToken(Employee.name)).syncIndexes();

    const f = await faculties.create({ name: 'Engineering', code: 'ENG' }, ctx);
    const d = await departments.create({ facultyId: String(f._id), name: 'CSE', code: 'CSE' }, ctx);
    departmentId = String(d._id);
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  let n = 0;
  async function newPerson(): Promise<string> {
    const p = await people.create({ fullName: `Person ${n++}` }, ctx);
    return String(p._id);
  }
  const empInput = (personId: string, employeeNo: string): EmployeeCreate => ({
    personId,
    employeeNo,
    departmentId,
    designation: 'Lecturer',
    employmentType: 'full_time',
  });

  it('requires an existing person and department', async () => {
    await expect(
      employees.create(empInput('0123456789abcdef01234567', 'E1'), ctx),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('allows only one employee per person', async () => {
    const personId = await newPerson();
    await employees.create(empInput(personId, 'E100'), ctx);
    await expect(employees.create(empInput(personId, 'E101'), ctx)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('rejects a duplicate employee number', async () => {
    await employees.create(empInput(await newPerson(), 'E200'), ctx);
    await expect(employees.create(empInput(await newPerson(), 'E200'), ctx)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('records an append-only history on each legal status change and rejects illegal ones', async () => {
    const e = await employees.create(empInput(await newPerson(), 'E300'), ctx);
    const id = String(e._id);
    await employees.changeStatus(id, 'on_leave', 'sabbatical', ctx);
    const back = await employees.changeStatus(id, 'active', undefined, ctx);
    expect(back.status).toBe('active');
    const history = await employees.history(id, ctx);
    expect(history.map((h) => h.to)).toEqual(['on_leave', 'active']);
    await employees.changeStatus(id, 'terminated', undefined, ctx);
    await expect(employees.changeStatus(id, 'active', undefined, ctx)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('serializes concurrent status transitions (one wins, the other conflicts)', async () => {
    const e = await employees.create(empInput(await newPerson(), 'E400'), ctx);
    const id = String(e._id);
    const results = await Promise.allSettled([
      employees.changeStatus(id, 'on_leave', undefined, ctx),
      employees.changeStatus(id, 'on_leave', undefined, ctx),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    // Exactly one history event was written despite two concurrent attempts.
    expect(await employees.history(id, ctx)).toHaveLength(1);
  });
});

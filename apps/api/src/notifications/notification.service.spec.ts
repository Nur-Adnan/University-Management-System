import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import type { GradePublishedEvent, StudentCreate } from '@ums/shared';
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
} from '../students/schemas/student.schema';
import { StudentRepository } from '../students/student.repository';
import { StudentService } from '../students/student.service';
import { DomainEventBus } from '../events/domain-event-bus';
import { Notification, NotificationSchema } from './schemas/notification.schema';
import { NotificationRepository } from './notification.repository';
import { NotificationService, type NotificationScope } from './notification.service';

const registrar = { tenantId: 'system', campusId: null, userId: 'reg-1' };
const scopeFor = (personId: string | null): NotificationScope => ({
  ...registrar,
  userId: 'self',
  personId,
});

describe('NotificationService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let notifications: NotificationService;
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
          { name: Notification.name, schema: NotificationSchema },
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
        NotificationRepository,
        FacultyService,
        DepartmentService,
        ProgramService,
        TermService,
        PersonService,
        EmployeeService,
        StudentService,
        DomainEventBus,
        NotificationService,
      ],
    }).compile();
    // Kick off the bus subscription (onModuleInit) as the app would.
    await moduleRef.init();
    notifications = moduleRef.get(NotificationService);
    students = moduleRef.get(StudentService);
    people = moduleRef.get(PersonService);
    await moduleRef.get<Model<unknown>>(getModelToken(Student.name)).syncIndexes();
    await moduleRef.get<Model<unknown>>(getModelToken(Notification.name)).syncIndexes();

    const f = await moduleRef.get(FacultyService).create({ name: 'Eng', code: 'ENG' }, registrar);
    const d = await moduleRef
      .get(DepartmentService)
      .create({ facultyId: String(f._id), name: 'CSE', code: 'CSE' }, registrar);
    const p = await moduleRef
      .get(ProgramService)
      .create(
        {
          departmentId: String(d._id),
          name: 'BSc',
          code: 'BCSE',
          degreeType: 'BSc',
          totalCredits: 140,
        },
        registrar,
      );
    programId = String(p._id);
    const t = await moduleRef.get(TermService).create(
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

  let seq = 0;
  async function seedStudent(): Promise<{ studentId: string; personId: string }> {
    const person = await people.create({ fullName: `P${seq}` }, registrar);
    const input: StudentCreate = {
      personId: String(person._id),
      studentNo: `SN${seq++}`,
      programId,
      batch: '2026',
      admissionTermId: termId,
    };
    const student = await students.create(input, registrar);
    return { studentId: String(student._id), personId: String(person._id) };
  }

  const event = (studentIds: string[]): GradePublishedEvent => ({
    tenantId: 'system',
    sectionId: 'sec-1',
    courseCode: 'CS101',
    courseTitle: 'Intro to CS',
    termName: 'Fall 2026',
    studentIds,
  });

  it('creates one notification per student, addressed to the right personId', async () => {
    const a = await seedStudent();
    const b = await seedStudent();
    await notifications.onGradePublished(event([a.studentId, b.studentId]));

    const [aRows] = await notifications.list({ page: 1, pageSize: 20 }, scopeFor(a.personId));
    expect(aRows).toHaveLength(1);
    expect(aRows[0]!.personId).toBe(a.personId);
    expect(aRows[0]!.type).toBe('grade.published');
    expect(aRows[0]!.body).toContain('CS101');
    expect(aRows[0]!.readAt).toBeNull();
  });

  it('scopes the inbox: a person sees only their own notifications', async () => {
    const a = await seedStudent();
    const b = await seedStudent();
    await notifications.onGradePublished(event([a.studentId]));

    const [aRows] = await notifications.list({ page: 1, pageSize: 20 }, scopeFor(a.personId));
    const [bRows] = await notifications.list({ page: 1, pageSize: 20 }, scopeFor(b.personId));
    expect(aRows).toHaveLength(1);
    expect(bRows).toHaveLength(0);
  });

  it('reports and clears unread counts; mark-read is idempotent', async () => {
    const a = await seedStudent();
    await notifications.onGradePublished(event([a.studentId]));
    const scope = scopeFor(a.personId);

    expect(await notifications.unreadCount(scope)).toBe(1);
    const [rows] = await notifications.list({ page: 1, pageSize: 20 }, scope);
    await notifications.markRead(String(rows[0]!._id), scope);
    expect(await notifications.unreadCount(scope)).toBe(0);
    // idempotent: marking an already-read notification again is a no-op, not an error
    await expect(notifications.markRead(String(rows[0]!._id), scope)).resolves.toBeUndefined();
  });

  it('marks a foreign / unknown notification as 404, not readable', async () => {
    const a = await seedStudent();
    const b = await seedStudent();
    await notifications.onGradePublished(event([a.studentId]));
    const [aRows] = await notifications.list({ page: 1, pageSize: 20 }, scopeFor(a.personId));
    // b tries to mark a's notification read -> not found (don't leak existence)
    await expect(
      notifications.markRead(String(aRows[0]!._id), scopeFor(b.personId)),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('marks all as read', async () => {
    const a = await seedStudent();
    await notifications.onGradePublished(event([a.studentId]));
    await notifications.onGradePublished(event([a.studentId]));
    const scope = scopeFor(a.personId);
    expect(await notifications.unreadCount(scope)).toBe(2);
    await notifications.markAllRead(scope);
    expect(await notifications.unreadCount(scope)).toBe(0);
  });
});

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import { MAX_TERM_CREDITS, type ScheduleSlot } from '@ums/shared';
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
import { Program, ProgramSchema } from '../org/org.schemas';
import { ProgramRepository } from '../org/org.repositories';
import { ProgramService } from '../org/org.services';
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
import {
  SECTION_SCHEDULING_LOCK,
  Section,
  SectionSchema,
  buildSectionLockSchema,
} from '../offerings/schemas/section.schema';
import { SectionRepository } from '../offerings/section.repository';
import { SectionService } from '../offerings/section.service';
import {
  buildEnrollmentLockSchema,
  ENROLLMENT_SCHEDULING_LOCK,
  Enrollment,
  EnrollmentSchema,
} from './schemas/enrollment.schema';
import { EnrollmentRepository } from './enrollment.repository';
import { EnrollmentService } from './enrollment.service';
import { PREREQUISITE_PORT } from './prerequisite.port';

/** Test double for the prerequisite port: which courses each student has "passed". */
const passedByStudent = new Map<string, string[]>();

const ctx = { tenantId: 'system', campusId: null, userId: 'registrar-1' };

describe('EnrollmentService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let enrollments: EnrollmentService;
  let sections: SectionService;
  let courses: CourseService;
  let students: StudentService;
  let people: PersonService;
  let openTermId: string;
  let plannedTermId: string;
  let departmentId: string;
  let employees: EmployeeService;

  function termInput(year: number) {
    return {
      name: `Fall ${year}`,
      year,
      type: 'Fall' as const,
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
          { name: Program.name, schema: ProgramSchema },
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
          { name: Section.name, schema: SectionSchema },
          {
            name: SECTION_SCHEDULING_LOCK,
            schema: buildSectionLockSchema(),
            collection: 'section_scheduling_locks',
          },
          { name: Enrollment.name, schema: EnrollmentSchema },
          {
            name: ENROLLMENT_SCHEDULING_LOCK,
            schema: buildEnrollmentLockSchema(),
            collection: 'enrollment_scheduling_locks',
          },
        ]),
      ],
      providers: [
        FacultyRepository,
        DepartmentRepository,
        ProgramRepository,
        CourseRepository,
        TermRepository,
        PersonRepository,
        EmployeeRepository,
        StudentRepository,
        SectionRepository,
        EnrollmentRepository,
        FacultyService,
        DepartmentService,
        ProgramService,
        CourseService,
        TermService,
        PersonService,
        EmployeeService,
        StudentService,
        SectionService,
        EnrollmentService,
        {
          provide: PREREQUISITE_PORT,
          useValue: {
            passedCourseIds: async (studentId: string) => passedByStudent.get(studentId) ?? [],
          },
        },
      ],
    }).compile();
    enrollments = moduleRef.get(EnrollmentService);
    sections = moduleRef.get(SectionService);
    courses = moduleRef.get(CourseService);
    students = moduleRef.get(StudentService);
    people = moduleRef.get(PersonService);
    await moduleRef.get<Model<unknown>>(getModelToken(Enrollment.name)).syncIndexes();
    await moduleRef.get<Model<unknown>>(getModelToken(Section.name)).syncIndexes();
    await moduleRef.get<Model<unknown>>(getModelToken(SECTION_SCHEDULING_LOCK)).syncIndexes();

    const faculties = moduleRef.get(FacultyService);
    const departments = moduleRef.get(DepartmentService);
    const programs = moduleRef.get(ProgramService);
    const terms = moduleRef.get(TermService);
    employees = moduleRef.get(EmployeeService);

    const f = await faculties.create({ name: 'Engineering', code: 'ENG' }, ctx);
    const d = await departments.create({ facultyId: String(f._id), name: 'CSE', code: 'CSE' }, ctx);
    departmentId = String(d._id);
    const prog = await programs.create(
      { departmentId, name: 'BSc CSE', code: 'BCSE', degreeType: 'BSc', totalCredits: 140 },
      ctx,
    );
    programId = String(prog._id);
    const openTerm = await terms.create(termInput(2026), ctx);
    openTermId = String(openTerm._id);
    await terms.changeStatus(openTermId, 'RegistrationOpen', ctx);
    const plannedTerm = await terms.create(termInput(2027), ctx);
    plannedTermId = String(plannedTerm._id);
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  let programId: string;
  let courseSeq = 0;
  async function makeCourse(credits: number, prerequisites: string[] = []): Promise<string> {
    const c = await courses.create(
      {
        code: `CS${courseSeq++}`,
        title: `Course ${courseSeq}`,
        credits,
        departmentId,
        isLab: false,
        prerequisites,
      },
      ctx,
    );
    return String(c._id);
  }

  // Each section gets its OWN instructor + room, so section-level instructor/room conflicts never
  // trigger — leaving section time slots free to overlap for the STUDENT-level conflict tests.
  let sectionSeq = 0;
  async function makeSection(opts: {
    courseId: string;
    capacity: number;
    slots: ScheduleSlot[];
    termId?: string;
  }): Promise<string> {
    const n = sectionSeq++;
    const person = await people.create({ fullName: `Instructor ${n}` }, ctx);
    const instructor = await employees.create(
      {
        personId: String(person._id),
        employeeNo: `INS-${n}`,
        departmentId,
        designation: 'Prof',
        employmentType: 'full_time',
      },
      ctx,
    );
    const s = await sections.create(
      {
        courseId: opts.courseId,
        termId: opts.termId ?? openTermId,
        sectionCode: `S${n}`,
        facultyIds: [String(instructor._id)],
        capacity: opts.capacity,
        room: `R${n}`,
        scheduleSlots: opts.slots,
      },
      ctx,
    );
    return String(s._id);
  }

  let studentSeq = 0;
  async function makeStudent(): Promise<string> {
    const person = await people.create({ fullName: `Student ${studentSeq}` }, ctx);
    const student = await students.create(
      {
        personId: String(person._id),
        studentNo: `S-${studentSeq++}`,
        programId,
        batch: '2026',
        admissionTermId: openTermId,
      },
      ctx,
    );
    return String(student._id);
  }

  const mon9 = (): ScheduleSlot[] => [{ day: 'Mon', start: '09:00', end: '10:30' }];

  it('enrolls a student into an open section and takes a seat', async () => {
    const courseId = await makeCourse(3);
    const sectionId = await makeSection({ courseId, capacity: 30, slots: mon9() });
    const studentId = await makeStudent();
    const e = await enrollments.enroll(studentId, sectionId, ctx);
    expect(e.status).toBe('enrolled');
    expect((await sections.get(sectionId, ctx)).seatsTaken).toBe(1);
  });

  it('rejects enrollment when the registration window is closed', async () => {
    const courseId = await makeCourse(3);
    const sectionId = await makeSection({
      courseId,
      capacity: 30,
      slots: mon9(),
      termId: plannedTermId,
    });
    const studentId = await makeStudent();
    await expect(enrollments.enroll(studentId, sectionId, ctx)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('rejects a duplicate enrollment in the same section', async () => {
    const courseId = await makeCourse(3);
    const sectionId = await makeSection({ courseId, capacity: 30, slots: mon9() });
    const studentId = await makeStudent();
    await enrollments.enroll(studentId, sectionId, ctx);
    await expect(enrollments.enroll(studentId, sectionId, ctx)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('rejects enrolling in two sections of the same course', async () => {
    const courseId = await makeCourse(3);
    const a = await makeSection({
      courseId,
      capacity: 30,
      slots: [{ day: 'Mon', start: '09:00', end: '10:30' }],
    });
    const b = await makeSection({
      courseId,
      capacity: 30,
      slots: [{ day: 'Tue', start: '09:00', end: '10:30' }],
    });
    const studentId = await makeStudent();
    await enrollments.enroll(studentId, a, ctx);
    await expect(enrollments.enroll(studentId, b, ctx)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects a schedule conflict across different courses', async () => {
    const a = await makeSection({
      courseId: await makeCourse(3),
      capacity: 30,
      slots: [{ day: 'Wed', start: '09:00', end: '10:30' }],
    });
    const b = await makeSection({
      courseId: await makeCourse(3),
      capacity: 30,
      slots: [{ day: 'Wed', start: '10:00', end: '11:00' }],
    });
    const studentId = await makeStudent();
    await enrollments.enroll(studentId, a, ctx);
    await expect(enrollments.enroll(studentId, b, ctx)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects exceeding the max term credit load', async () => {
    const heavy = await makeSection({
      courseId: await makeCourse(20),
      capacity: 30,
      slots: [{ day: 'Thu', start: '08:00', end: '09:00' }],
    });
    const extra = await makeSection({
      courseId: await makeCourse(5),
      capacity: 30,
      slots: [{ day: 'Fri', start: '08:00', end: '09:00' }],
    });
    const studentId = await makeStudent();
    await enrollments.enroll(studentId, heavy, ctx); // 20 credits
    await expect(enrollments.enroll(studentId, extra, ctx)).rejects.toMatchObject({
      code: 'VALIDATION',
    }); // 25 > 24
  });

  it('never double-books the last seat under a concurrent race (overbooking)', async () => {
    const courseId = await makeCourse(3);
    const sectionId = await makeSection({
      courseId,
      capacity: 1,
      slots: [{ day: 'Sat', start: '09:00', end: '10:30' }],
    });
    const [s1, s2] = await Promise.all([makeStudent(), makeStudent()]);
    const results = await Promise.allSettled([
      enrollments.enroll(s1, sectionId, ctx),
      enrollments.enroll(s2, sectionId, ctx),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect((await sections.get(sectionId, ctx)).seatsTaken).toBe(1);
  });

  it('frees the seat on drop, letting the next student in', async () => {
    const courseId = await makeCourse(3);
    const sectionId = await makeSection({
      courseId,
      capacity: 1,
      slots: [{ day: 'Sun', start: '09:00', end: '10:30' }],
    });
    const first = await makeStudent();
    const second = await makeStudent();
    const e = await enrollments.enroll(first, sectionId, ctx);
    await expect(enrollments.enroll(second, sectionId, ctx)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await enrollments.drop(String(e._id), ctx);
    expect((await sections.get(sectionId, ctx)).seatsTaken).toBe(0);
    await expect(enrollments.enroll(second, sectionId, ctx)).resolves.toBeTruthy();
  });

  it('rejects enrollment when a prerequisite course has not been passed', async () => {
    const prereq = await makeCourse(3);
    const advanced = await makeCourse(3, [prereq]);
    const sectionId = await makeSection({
      courseId: advanced,
      capacity: 30,
      slots: [{ day: 'Mon', start: '12:00', end: '13:00' }],
    });
    const studentId = await makeStudent(); // has passed nothing
    await expect(enrollments.enroll(studentId, sectionId, ctx)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('allows enrollment once every prerequisite has been passed', async () => {
    const prereq = await makeCourse(3);
    const advanced = await makeCourse(3, [prereq]);
    const sectionId = await makeSection({
      courseId: advanced,
      capacity: 30,
      slots: [{ day: 'Tue', start: '12:00', end: '13:00' }],
    });
    const studentId = await makeStudent();
    passedByStudent.set(studentId, [prereq]);
    await expect(enrollments.enroll(studentId, sectionId, ctx)).resolves.toBeTruthy();
  });

  it('never lets a concurrent race across different sections breach the credit cap for one student', async () => {
    // Two 15-credit courses in different sections/times: neither breaches the cap alone (15 <= 24),
    // but both together would (30 > 24). A snapshot-read-then-check race could let both commit.
    const heavy1 = await makeSection({
      courseId: await makeCourse(15),
      capacity: 30,
      slots: [{ day: 'Mon', start: '07:00', end: '08:00' }],
    });
    const heavy2 = await makeSection({
      courseId: await makeCourse(15),
      capacity: 30,
      slots: [{ day: 'Tue', start: '07:00', end: '08:00' }],
    });
    const studentId = await makeStudent();
    const results = await Promise.allSettled([
      enrollments.enroll(studentId, heavy1, ctx),
      enrollments.enroll(studentId, heavy2, ctx),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    const enrolled = await enrollments.listForStudent(studentId, ctx);
    expect(enrolled.reduce((sum, e) => sum + e.credits, 0)).toBeLessThanOrEqual(MAX_TERM_CREDITS);
  });

  it("never lets a concurrent race across different sections double-book the same student's time", async () => {
    // Same time slot, different courses/sections: a snapshot race could let both commit even though
    // they overlap, since neither transaction touches the other's section document.
    const overlapSlot: ScheduleSlot[] = [{ day: 'Wed', start: '14:00', end: '15:00' }];
    const secA = await makeSection({
      courseId: await makeCourse(3),
      capacity: 30,
      slots: overlapSlot,
    });
    const secB = await makeSection({
      courseId: await makeCourse(3),
      capacity: 30,
      slots: overlapSlot,
    });
    const studentId = await makeStudent();
    const results = await Promise.allSettled([
      enrollments.enroll(studentId, secA, ctx),
      enrollments.enroll(studentId, secB, ctx),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });
});

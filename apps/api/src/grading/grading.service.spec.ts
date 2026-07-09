import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import type { GradePublishedEvent, Role, ScheduleSlot } from '@ums/shared';
import { buildStatusEventSchema } from '../database/status-event.schema';
import { Term, TermSchema } from '../calendar/schemas/term.schema';
import { TermRepository } from '../calendar/term.repository';
import { TermService } from '../calendar/term.service';
import { Course, CourseSchema } from '../catalog/schemas/course.schema';
import { CourseRepository } from '../catalog/course.repository';
import { CourseService } from '../catalog/course.service';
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
} from '../enrollment/schemas/enrollment.schema';
import { EnrollmentRepository } from '../enrollment/enrollment.repository';
import { EnrollmentService } from '../enrollment/enrollment.service';
import { PREREQUISITE_PORT } from '../enrollment/prerequisite.port';
import { DomainEventBus } from '../events/domain-event-bus';
import { Grade, GradeSchema } from './schemas/grade.schema';
import { GradeRepository } from './grade.repository';
import { GradingService } from './grading.service';
import { AcademicHistoryService } from './academic-history.service';

/** Bare RepoContext used for setup + registrar/staff operations. */
const ctx = { tenantId: 'system', campusId: null, userId: 'registrar-1' };
const registrarScope = { ...ctx, roles: ['Registrar'] as Role[], personId: null };
const facultyScope = (personId: string) => ({
  ...ctx,
  roles: ['Faculty'] as Role[],
  personId,
});

describe('GradingService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let grading: GradingService;
  let enrollments: EnrollmentService;
  let sections: SectionService;
  let courses: CourseService;
  let students: StudentService;
  let people: PersonService;
  let employees: EmployeeService;
  let terms: TermService;
  let bus: DomainEventBus;
  let departmentId: string;
  let programId: string;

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
          { name: Grade.name, schema: GradeSchema },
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
        GradeRepository,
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
        GradingService,
        AcademicHistoryService,
        DomainEventBus,
        // Real wiring: enrollment enforces prerequisites via grading's academic-history read model.
        { provide: PREREQUISITE_PORT, useExisting: AcademicHistoryService },
      ],
    }).compile();
    grading = moduleRef.get(GradingService);
    enrollments = moduleRef.get(EnrollmentService);
    sections = moduleRef.get(SectionService);
    courses = moduleRef.get(CourseService);
    students = moduleRef.get(StudentService);
    people = moduleRef.get(PersonService);
    employees = moduleRef.get(EmployeeService);
    terms = moduleRef.get(TermService);
    bus = moduleRef.get(DomainEventBus);
    await moduleRef.get<Model<unknown>>(getModelToken(Grade.name)).syncIndexes();
    await moduleRef.get<Model<unknown>>(getModelToken(Enrollment.name)).syncIndexes();
    await moduleRef.get<Model<unknown>>(getModelToken(Section.name)).syncIndexes();
    await moduleRef.get<Model<unknown>>(getModelToken(SECTION_SCHEDULING_LOCK)).syncIndexes();

    const faculties = moduleRef.get(FacultyService);
    const departments = moduleRef.get(DepartmentService);
    const programs = moduleRef.get(ProgramService);
    const f = await faculties.create({ name: 'Engineering', code: 'ENG' }, ctx);
    const d = await departments.create({ facultyId: String(f._id), name: 'CSE', code: 'CSE' }, ctx);
    departmentId = String(d._id);
    const prog = await programs.create(
      { departmentId, name: 'BSc CSE', code: 'BCSE', degreeType: 'BSc', totalCredits: 140 },
      ctx,
    );
    programId = String(prog._id);
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  let seq = 0;
  const nextYear = () => 2030 + seq++;

  async function makeCourse(credits: number, prerequisites: string[] = []): Promise<string> {
    const n = seq++;
    const c = await courses.create(
      {
        code: `CS${n}`,
        title: `Course ${n}`,
        credits,
        departmentId,
        isLab: false,
        prerequisites,
      },
      ctx,
    );
    return String(c._id);
  }

  async function makeInstructor(): Promise<{ personId: string; employeeId: string }> {
    const n = seq++;
    const person = await people.create({ fullName: `Instructor ${n}` }, ctx);
    const employee = await employees.create(
      {
        personId: String(person._id),
        employeeNo: `INS-${n}`,
        departmentId,
        designation: 'Prof',
        employmentType: 'full_time',
      },
      ctx,
    );
    return { personId: String(person._id), employeeId: String(employee._id) };
  }

  async function makeStudent(): Promise<{ studentId: string; personId: string }> {
    const n = seq++;
    const person = await people.create({ fullName: `Student ${n}` }, ctx);
    const student = await students.create(
      {
        personId: String(person._id),
        studentNo: `S-${n}`,
        programId,
        batch: '2030',
        admissionTermId: openTermForStudents,
      },
      ctx,
    );
    return { studentId: String(student._id), personId: String(person._id) };
  }

  // A student's admissionTermId just needs to be some existing term; reuse the first open term.
  let openTermForStudents: string;

  /** Create a term, hold it at RegistrationOpen for enrolling, return its id. */
  async function openTerm(): Promise<string> {
    const term = await terms.create(termInput(nextYear()), ctx);
    const id = String(term._id);
    await terms.changeStatus(id, 'RegistrationOpen', ctx);
    if (!openTermForStudents) openTermForStudents = id;
    return id;
  }

  async function advanceToInProgress(termId: string): Promise<void> {
    await terms.changeStatus(termId, 'AddDrop', ctx);
    await terms.changeStatus(termId, 'InProgress', ctx);
  }

  let slotSeq = 8;
  function nextSlot(): ScheduleSlot[] {
    const h = String(slotSeq++).padStart(2, '0');
    return [{ day: 'Mon', start: `${h}:00`, end: `${h}:50` }];
  }

  async function makeSection(
    courseId: string,
    termId: string,
    slots?: ScheduleSlot[],
  ): Promise<{ sectionId: string; personId: string }> {
    const n = seq++;
    const { personId, employeeId } = await makeInstructor();
    const s = await sections.create(
      {
        courseId,
        termId,
        sectionCode: `S${n}`,
        facultyIds: [employeeId],
        capacity: 30,
        room: `R${n}`,
        scheduleSlots: slots ?? nextSlot(),
      },
      ctx,
    );
    return { sectionId: String(s._id), personId };
  }

  /** Full happy-path fixture: an InProgress term with one section + one enrolled student. */
  async function gradeable(credits = 3): Promise<{
    termId: string;
    sectionId: string;
    instructorPersonId: string;
    enrollmentId: string;
    studentId: string;
    studentPersonId: string;
  }> {
    const termId = await openTerm();
    const courseId = await makeCourse(credits);
    const { sectionId, personId: instructorPersonId } = await makeSection(courseId, termId);
    const { studentId, personId: studentPersonId } = await makeStudent();
    const e = await enrollments.enroll(studentId, sectionId, ctx);
    await advanceToInProgress(termId);
    return {
      termId,
      sectionId,
      instructorPersonId,
      enrollmentId: String(e._id),
      studentId,
      studentPersonId,
    };
  }

  it('lets the section instructor submit a grade for an enrolled student', async () => {
    const g = await gradeable(3);
    const grade = await grading.submit(
      { enrollmentId: g.enrollmentId, letter: 'A' },
      facultyScope(g.instructorPersonId),
    );
    expect(grade.status).toBe('submitted');
    expect(grade.letter).toBe('A');
    expect(grade.points).toBe(4.0);
    expect(grade.credits).toBe(3);
    expect(grade.studentId).toBe(g.studentId);
  });

  it('forbids a faculty member from grading a section they do not teach', async () => {
    const g = await gradeable();
    const other = await makeInstructor(); // a different faculty
    await expect(
      grading.submit({ enrollmentId: g.enrollmentId, letter: 'B' }, facultyScope(other.personId)),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('lets a registrar (privileged) submit a grade for any section', async () => {
    const g = await gradeable();
    const grade = await grading.submit(
      { enrollmentId: g.enrollmentId, letter: 'B+' },
      registrarScope,
    );
    expect(grade.letter).toBe('B+');
  });

  it('updates the letter when the instructor re-submits before publishing', async () => {
    const g = await gradeable();
    await grading.submit(
      { enrollmentId: g.enrollmentId, letter: 'C' },
      facultyScope(g.instructorPersonId),
    );
    const grade = await grading.submit(
      { enrollmentId: g.enrollmentId, letter: 'A-' },
      facultyScope(g.instructorPersonId),
    );
    expect(grade.letter).toBe('A-');
    const all = await grading.gradesForSection(g.sectionId, registrarScope);
    expect(all).toHaveLength(1);
  });

  it('rejects grading an enrollment that was dropped', async () => {
    const termId = await openTerm();
    const courseId = await makeCourse(3);
    const { sectionId, personId } = await makeSection(courseId, termId);
    const { studentId } = await makeStudent();
    const e = await enrollments.enroll(studentId, sectionId, ctx);
    await enrollments.drop(String(e._id), ctx); // still within the add/drop window (RegistrationOpen)
    await advanceToInProgress(termId);
    await expect(
      grading.submit({ enrollmentId: String(e._id), letter: 'A' }, facultyScope(personId)),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('rejects grade submission when the term is not in progress', async () => {
    const termId = await openTerm(); // stays at RegistrationOpen
    const courseId = await makeCourse(3);
    const { sectionId, personId } = await makeSection(courseId, termId);
    const { studentId } = await makeStudent();
    const e = await enrollments.enroll(studentId, sectionId, ctx);
    await expect(
      grading.submit({ enrollmentId: String(e._id), letter: 'A' }, facultyScope(personId)),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('publishes all submitted grades in a section', async () => {
    const termId = await openTerm();
    const courseId = await makeCourse(3);
    const { sectionId, personId } = await makeSection(courseId, termId);
    const a = await makeStudent();
    const b = await makeStudent();
    const ea = await enrollments.enroll(a.studentId, sectionId, ctx);
    const eb = await enrollments.enroll(b.studentId, sectionId, ctx);
    await advanceToInProgress(termId);
    await grading.submit({ enrollmentId: String(ea._id), letter: 'A' }, facultyScope(personId));
    await grading.submit({ enrollmentId: String(eb._id), letter: 'B' }, facultyScope(personId));

    const published = await grading.publishSection(sectionId, registrarScope);
    expect(published).toHaveLength(2);
    for (const grade of await grading.gradesForSection(sectionId, registrarScope)) {
      expect(grade.status).toBe('published');
      expect(grade.publishedAt).toBeTruthy();
    }
  });

  it('emits grade.published for the newly-published students, and stays silent on a re-publish', async () => {
    const termId = await openTerm();
    const courseId = await makeCourse(3);
    const { sectionId, personId } = await makeSection(courseId, termId);
    const a = await makeStudent();
    const b = await makeStudent();
    const ea = await enrollments.enroll(a.studentId, sectionId, ctx);
    const eb = await enrollments.enroll(b.studentId, sectionId, ctx);
    await advanceToInProgress(termId);
    await grading.submit({ enrollmentId: String(ea._id), letter: 'A' }, facultyScope(personId));
    await grading.submit({ enrollmentId: String(eb._id), letter: 'B' }, facultyScope(personId));

    const seen: GradePublishedEvent[] = [];
    bus.on('grade.published', (e) => {
      if (e.sectionId === sectionId) seen.push(e);
    });

    await grading.publishSection(sectionId, registrarScope);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.courseCode).toBeTruthy();
    expect([...seen[0]!.studentIds].sort()).toEqual([a.studentId, b.studentId].sort());

    // Re-publishing the same section flips 0 grades, so no second event fires.
    await grading.publishSection(sectionId, registrarScope);
    expect(seen).toHaveLength(1);
  });

  it('makes a published grade immutable (no re-submit)', async () => {
    const g = await gradeable();
    await grading.submit(
      { enrollmentId: g.enrollmentId, letter: 'B' },
      facultyScope(g.instructorPersonId),
    );
    await grading.publishSection(g.sectionId, registrarScope);
    await expect(
      grading.submit(
        { enrollmentId: g.enrollmentId, letter: 'A' },
        facultyScope(g.instructorPersonId),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('builds a transcript from published grades only, with a credit-weighted CGPA', async () => {
    // One student, one term, two courses: A (3cr) + B (3cr) -> CGPA 3.5 once both are published.
    const termId = await openTerm();
    const c1 = await makeCourse(3);
    const c2 = await makeCourse(3);
    const s1 = await makeSection(c1, termId, [{ day: 'Mon', start: '09:00', end: '10:00' }]);
    const s2 = await makeSection(c2, termId, [{ day: 'Tue', start: '09:00', end: '10:00' }]);
    const { studentId } = await makeStudent();
    const e1 = await enrollments.enroll(studentId, s1.sectionId, ctx);
    const e2 = await enrollments.enroll(studentId, s2.sectionId, ctx);
    await advanceToInProgress(termId);
    await grading.submit({ enrollmentId: String(e1._id), letter: 'A' }, facultyScope(s1.personId));
    await grading.submit({ enrollmentId: String(e2._id), letter: 'B' }, facultyScope(s2.personId));

    // Only s1 is published yet: transcript shows one course, CGPA 4.0.
    await grading.publishSection(s1.sectionId, registrarScope);
    let t = await grading.transcript(studentId, registrarScope);
    expect(t.cgpa).toBe(4.0);
    expect(t.totalCredits).toBe(3);
    expect(t.terms).toHaveLength(1);
    expect(t.terms[0]!.courses).toHaveLength(1);

    // Publish s2: now both count, CGPA 3.5 over 6 credits.
    await grading.publishSection(s2.sectionId, registrarScope);
    t = await grading.transcript(studentId, registrarScope);
    expect(t.cgpa).toBe(3.5);
    expect(t.totalCredits).toBe(6);
    expect(t.terms[0]!.courses).toHaveLength(2);
  });

  it('reports only published passing courses for prerequisite checks', async () => {
    const termId = await openTerm();
    const passCourse = await makeCourse(3);
    const failCourse = await makeCourse(3);
    const unpublishedCourse = await makeCourse(3);
    const sp = await makeSection(passCourse, termId, [
      { day: 'Mon', start: '11:00', end: '12:00' },
    ]);
    const sf = await makeSection(failCourse, termId, [
      { day: 'Tue', start: '11:00', end: '12:00' },
    ]);
    const su = await makeSection(unpublishedCourse, termId, [
      { day: 'Wed', start: '11:00', end: '12:00' },
    ]);
    const { studentId } = await makeStudent();
    const ep = await enrollments.enroll(studentId, sp.sectionId, ctx);
    const ef = await enrollments.enroll(studentId, sf.sectionId, ctx);
    const eu = await enrollments.enroll(studentId, su.sectionId, ctx);
    await advanceToInProgress(termId);
    await grading.submit({ enrollmentId: String(ep._id), letter: 'B' }, facultyScope(sp.personId));
    await grading.submit({ enrollmentId: String(ef._id), letter: 'F' }, facultyScope(sf.personId));
    await grading.submit({ enrollmentId: String(eu._id), letter: 'A' }, facultyScope(su.personId));
    await grading.publishSection(sp.sectionId, registrarScope);
    await grading.publishSection(sf.sectionId, registrarScope);
    // su intentionally left unpublished

    const passed = await grading.passedCourseIds(studentId, ctx);
    expect(passed).toContain(passCourse);
    expect(passed).not.toContain(failCourse); // F is not passing
    expect(passed).not.toContain(unpublishedCourse); // unpublished doesn't count
  });

  it('never creates two grades for one enrollment under a concurrent submit race', async () => {
    const g = await gradeable();
    const results = await Promise.allSettled([
      grading.submit(
        { enrollmentId: g.enrollmentId, letter: 'A' },
        facultyScope(g.instructorPersonId),
      ),
      grading.submit(
        { enrollmentId: g.enrollmentId, letter: 'B' },
        facultyScope(g.instructorPersonId),
      ),
    ]);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    const all = await grading.gradesForSection(g.sectionId, registrarScope);
    expect(all).toHaveLength(1);
  });

  it('gates re-enrollment on a passed prerequisite (full grading → enrollment loop)', async () => {
    // Term 1: a student passes course A (published).
    const t1 = await openTerm();
    const courseA = await makeCourse(3);
    const secA = await makeSection(courseA, t1);
    const { studentId } = await makeStudent();
    const eA = await enrollments.enroll(studentId, secA.sectionId, ctx);
    await advanceToInProgress(t1);
    await grading.submit(
      { enrollmentId: String(eA._id), letter: 'B' },
      facultyScope(secA.personId),
    );
    await grading.publishSection(secA.sectionId, registrarScope);

    // Term 2: course B requires A. The student who passed A gets in via the real academic-history port;
    // a fresh student who never took A is blocked.
    const t2 = await openTerm();
    const courseB = await makeCourse(3, [courseA]);
    const secB = await makeSection(courseB, t2);
    await expect(enrollments.enroll(studentId, secB.sectionId, ctx)).resolves.toBeTruthy();

    const other = await makeStudent();
    await expect(enrollments.enroll(other.studentId, secB.sectionId, ctx)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
  });
});

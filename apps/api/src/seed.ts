/**
 * Dev seed for the SIS spine. Boots a Nest application context (no HTTP/guards) and drives the
 * real services, so every seeded row passes the same validation + invariants as a live request.
 * Re-runnable: clears the SIS collections first (dev only — refuses to run in production).
 *
 *   MONGODB_URI=... pnpm --filter @ums/api seed
 */
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import type { Role } from '@ums/shared';
import { validateEnv } from './config/env';
import { DatabaseModule } from './database/database.module';
import { CalendarModule } from './calendar/calendar.module';
import { CatalogModule } from './catalog/catalog.module';
import { EmployeesModule } from './employees/employees.module';
import { OfferingsModule } from './offerings/offerings.module';
import { OrgModule } from './org/org.module';
import { PeopleModule } from './people/people.module';
import { StudentsModule } from './students/students.module';
import { EnrollmentModule } from './enrollment/enrollment.module';
import { GradingModule } from './grading/grading.module';
import { PrerequisiteModule } from './grading/prerequisite.module';
import { BillingModule } from './billing/billing.module';
import { TermService } from './calendar/term.service';
import { CourseService } from './catalog/course.service';
import { EmployeeService } from './employees/employee.service';
import {
  CurriculumService,
  DepartmentService,
  FacultyService,
  ProgramService,
} from './org/org.services';
import { PersonService } from './people/person.service';
import { StudentService, type StudentScope } from './students/student.service';
import { SectionService } from './offerings/section.service';
import { EnrollmentService } from './enrollment/enrollment.service';
import { GradingService } from './grading/grading.service';
import { BillingService } from './billing/billing.service';

/** Lean module for seeding: SIS modules + DB only — no guards, throttler, audit, or realtime gateway. */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    DatabaseModule,
    CalendarModule,
    OrgModule,
    CatalogModule,
    PeopleModule,
    EmployeesModule,
    StudentsModule,
    OfferingsModule,
    EnrollmentModule,
    GradingModule,
    PrerequisiteModule,
    BillingModule,
  ],
})
class SeedModule {}

const SIS_COLLECTIONS = [
  'faculties',
  'departments',
  'programs',
  'curricula',
  'terms',
  'courses',
  'people',
  'employees',
  'employee_status_events',
  'students',
  'student_status_events',
  'student_standing_events',
  'sections',
  'section_scheduling_locks',
  'enrollments',
  'grades',
  'invoices',
  'payments',
];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run the seed in production');
  }
  const app = await NestFactory.createApplicationContext(SeedModule, { logger: ['error', 'warn'] });
  const scope: StudentScope = {
    tenantId: 'system',
    campusId: null,
    userId: 'seed',
    roles: ['SuperAdmin'] as Role[],
    personId: null,
  };

  const connection = app.get<Connection>(getConnectionToken());
  for (const name of SIS_COLLECTIONS) {
    await connection.collection(name).deleteMany({});
  }

  const faculties = app.get(FacultyService);
  const departments = app.get(DepartmentService);
  const programs = app.get(ProgramService);
  const curricula = app.get(CurriculumService);
  const terms = app.get(TermService);
  const courses = app.get(CourseService);
  const people = app.get(PersonService);
  const employees = app.get(EmployeeService);
  const students = app.get(StudentService);
  const sections = app.get(SectionService);
  const enrollmentsService = app.get(EnrollmentService);
  const grading = app.get(GradingService);
  const billing = app.get(BillingService);

  const eng = await faculties.create({ name: 'Engineering', code: 'ENG' }, scope);
  const cse = await departments.create(
    { facultyId: String(eng._id), name: 'Computer Science', code: 'CSE' },
    scope,
  );
  const bcse = await programs.create(
    {
      departmentId: String(cse._id),
      name: 'BSc in Computer Science',
      code: 'BCSE',
      degreeType: 'BSc',
      totalCredits: 140,
    },
    scope,
  );

  const intro = await courses.create(
    {
      code: 'CS101',
      title: 'Introduction to Programming',
      credits: 3,
      departmentId: String(cse._id),
      isLab: true,
      prerequisites: [],
    },
    scope,
  );
  const ds = await courses.create(
    {
      code: 'CS102',
      title: 'Data Structures',
      credits: 4,
      departmentId: String(cse._id),
      isLab: false,
      prerequisites: [String(intro._id)],
    },
    scope,
  );
  await courses.create(
    {
      code: 'CS201',
      title: 'Algorithms',
      credits: 3,
      departmentId: String(cse._id),
      isLab: false,
      prerequisites: [String(ds._id)],
    },
    scope,
  );
  await courses.create(
    {
      code: 'MATH101',
      title: 'Calculus I',
      credits: 3,
      departmentId: String(cse._id),
      isLab: false,
      prerequisites: [],
    },
    scope,
  );

  const curriculum = await curricula.create(
    {
      programId: String(bcse._id),
      requirements: [
        { courseCode: 'CS101', title: 'Introduction to Programming', credits: 3, kind: 'core' },
        { courseCode: 'CS102', title: 'Data Structures', credits: 4, kind: 'core' },
        { courseCode: 'CS201', title: 'Algorithms', credits: 3, kind: 'core' },
        { courseCode: 'MATH101', title: 'Calculus I', credits: 3, kind: 'general' },
      ],
    },
    scope,
  );
  await curricula.activate(String(curriculum._id), scope);

  const term = await terms.create(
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
    scope,
  );

  const adaPerson = await people.create(
    { fullName: 'Ada Lovelace', email: 'ada@uni.edu', nationalId: 'NID-ADA' },
    scope,
  );
  const ada = await employees.create(
    {
      personId: String(adaPerson._id),
      employeeNo: 'EMP-001',
      departmentId: String(cse._id),
      designation: 'Associate Professor',
      employmentType: 'full_time',
    },
    scope,
  );

  const studentSeeds = [
    { fullName: 'Grace Hopper', studentNo: 'CSE-2026-001' },
    { fullName: 'Alan Turing', studentNo: 'CSE-2026-002' },
    { fullName: 'Katherine Johnson', studentNo: 'CSE-2026-003' },
  ];
  const studentIds: string[] = [];
  for (const s of studentSeeds) {
    const person = await people.create({ fullName: s.fullName }, scope);
    const student = await students.create(
      {
        personId: String(person._id),
        studentNo: s.studentNo,
        programId: String(bcse._id),
        batch: '2026',
        admissionTermId: String(term._id),
        advisorId: String(ada._id),
      },
      scope,
    );
    studentIds.push(String(student._id));
  }

  const section = await sections.create(
    {
      courseId: String(intro._id),
      termId: String(term._id),
      sectionCode: 'A',
      facultyIds: [String(ada._id)],
      capacity: 40,
      room: 'R101',
      scheduleSlots: [
        { day: 'Mon', start: '09:00', end: '10:30' },
        { day: 'Wed', start: '09:00', end: '10:30' },
      ],
    },
    scope,
  );

  // Open registration and enroll the seeded students into the CS101 section.
  await terms.changeStatus(String(term._id), 'RegistrationOpen', scope);
  const enrollmentIds: string[] = [];
  for (const studentId of studentIds) {
    const e = await enrollmentsService.enroll(studentId, String(section._id), scope);
    enrollmentIds.push(String(e._id));
  }

  // Run the term forward to InProgress, grade every student, then publish the section's results.
  await terms.changeStatus(String(term._id), 'AddDrop', scope);
  await terms.changeStatus(String(term._id), 'InProgress', scope);
  const letters = ['A', 'B+', 'A-'] as const;
  for (let i = 0; i < enrollmentIds.length; i++) {
    await grading.submit(
      { enrollmentId: enrollmentIds[i]!, letter: letters[i % letters.length]! },
      scope,
    );
  }
  await grading.publishSection(String(section._id), scope);

  // Bill every student for the term (tuition + lab fee); pay one in full, one partially, one not at all
  // — exercising the invoice status lifecycle. Invoicing only: no GL, no payment-gateway integration.
  const invoiceInput = (studentId: string) => ({
    studentId,
    termId: String(term._id),
    dueDate: new Date('2026-10-01'),
    lineItems: [
      { description: 'Tuition (CS101)', amountCents: 50_000 },
      { description: 'Lab fee', amountCents: 2_500 },
    ],
  });
  const invoices = await Promise.all(
    studentIds.map((id) => billing.createInvoice(invoiceInput(id), scope)),
  );
  await billing.recordPayment(
    String(invoices[0]!._id),
    { amountCents: 52_500, method: 'bank_transfer', idempotencyKey: 'seed-payment-1' },
    scope,
  );
  await billing.recordPayment(
    String(invoices[1]!._id),
    { amountCents: 20_000, method: 'cash', idempotencyKey: 'seed-payment-2' },
    scope,
  );

  console.log(
    'Seed complete: 1 faculty, 1 dept, 1 program, 1 curriculum (active), 1 term (InProgress), 4 courses, 1 instructor, 3 students, 1 section, 3 enrollments, 3 published grades, 3 invoices (1 paid, 1 partially_paid, 1 issued).',
  );
  // Force exit: the realtime gateway can keep the application context alive past close().
  await app.close().catch(() => undefined);
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

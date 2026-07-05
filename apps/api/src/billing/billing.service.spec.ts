import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { Model } from 'mongoose';
import type { Role } from '@ums/shared';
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
  STUDENT_STANDING_EVENT,
  STUDENT_STATUS_EVENT,
  Student,
  StudentSchema,
} from '../students/schemas/student.schema';
import { StudentRepository } from '../students/student.repository';
import { StudentService } from '../students/student.service';
import { EmployeeRepository } from '../employees/employee.repository';
import { EmployeeService } from '../employees/employee.service';
import {
  Employee,
  EMPLOYEE_STATUS_EVENT,
  EmployeeSchema,
} from '../employees/schemas/employee.schema';
import { Invoice, InvoiceSchema } from './schemas/invoice.schema';
import { Payment, PaymentSchema } from './schemas/payment.schema';
import { BillingRepository } from './billing.repository';
import { BillingService } from './billing.service';

const ctx = { tenantId: 'system', campusId: null, userId: 'finance-1' };
const financeScope = { ...ctx, roles: ['FinanceOfficer'] as Role[], personId: null };

describe('BillingService', () => {
  let replSet: MongoMemoryReplSet;
  let moduleRef: TestingModule;
  let billing: BillingService;
  let students: StudentService;
  let people: PersonService;
  let terms: TermService;
  let programId: string;
  let termId: string;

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
          { name: Invoice.name, schema: InvoiceSchema },
          { name: Payment.name, schema: PaymentSchema },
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
        BillingRepository,
        FacultyService,
        DepartmentService,
        ProgramService,
        TermService,
        PersonService,
        EmployeeService,
        StudentService,
        BillingService,
      ],
    }).compile();
    billing = moduleRef.get(BillingService);
    students = moduleRef.get(StudentService);
    people = moduleRef.get(PersonService);
    terms = moduleRef.get(TermService);
    await moduleRef.get<Model<unknown>>(getModelToken(Invoice.name)).syncIndexes();
    await moduleRef.get<Model<unknown>>(getModelToken(Payment.name)).syncIndexes();

    const faculties = moduleRef.get(FacultyService);
    const departments = moduleRef.get(DepartmentService);
    const programs = moduleRef.get(ProgramService);
    const f = await faculties.create({ name: 'Engineering', code: 'ENG' }, ctx);
    const d = await departments.create({ facultyId: String(f._id), name: 'CSE', code: 'CSE' }, ctx);
    const prog = await programs.create(
      {
        departmentId: String(d._id),
        name: 'BSc CSE',
        code: 'BCSE',
        degreeType: 'BSc',
        totalCredits: 140,
      },
      ctx,
    );
    programId = String(prog._id);
    const term = await terms.create(termInput(2030), ctx);
    termId = String(term._id);
  });

  afterAll(async () => {
    await moduleRef?.close();
    await replSet?.stop();
  });

  let studentSeq = 0;
  async function makeStudent(): Promise<{ studentId: string; personId: string }> {
    const n = studentSeq++;
    const person = await people.create({ fullName: `Student ${n}` }, ctx);
    const student = await students.create(
      {
        personId: String(person._id),
        studentNo: `S-${n}`,
        programId,
        batch: '2030',
        admissionTermId: termId,
      },
      ctx,
    );
    return { studentId: String(student._id), personId: String(person._id) };
  }

  let keySeq = 0;
  const nextKey = () => `key-${keySeq++}`;

  const lineItems = (cents: number) => [{ description: 'Tuition', amountCents: cents }];

  it('creates an invoice with a total computed from its line items', async () => {
    const { studentId } = await makeStudent();
    const invoice = await billing.createInvoice(
      {
        studentId,
        termId,
        dueDate: new Date('2030-10-01'),
        lineItems: [
          { description: 'Tuition', amountCents: 50000 },
          { description: 'Lab fee', amountCents: 2500 },
        ],
      },
      ctx,
    );
    expect(invoice.totalAmountCents).toBe(52500);
    expect(invoice.amountPaidCents).toBe(0);
    expect(invoice.status).toBe('issued');
  });

  it('rejects an invoice with no line items', async () => {
    const { studentId } = await makeStudent();
    await expect(
      billing.createInvoice(
        { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: [] },
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('moves an invoice to partially_paid on a partial payment', async () => {
    const { studentId } = await makeStudent();
    const invoice = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    const { invoice: updated } = await billing.recordPayment(
      String(invoice._id),
      { amountCents: 400, method: 'cash', idempotencyKey: nextKey() },
      financeScope,
    );
    expect(updated.status).toBe('partially_paid');
    expect(updated.amountPaidCents).toBe(400);
  });

  it('moves an invoice to paid once the full amount is received', async () => {
    const { studentId } = await makeStudent();
    const invoice = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    const { invoice: updated } = await billing.recordPayment(
      String(invoice._id),
      { amountCents: 1000, method: 'bank_transfer', idempotencyKey: nextKey() },
      financeScope,
    );
    expect(updated.status).toBe('paid');
    expect(updated.amountPaidCents).toBe(1000);
  });

  it('rejects a payment that would exceed the outstanding balance', async () => {
    const { studentId } = await makeStudent();
    const invoice = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    await expect(
      billing.recordPayment(
        String(invoice._id),
        { amountCents: 1001, method: 'cash', idempotencyKey: nextKey() },
        financeScope,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects recording a payment against a void invoice', async () => {
    const { studentId } = await makeStudent();
    const invoice = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    await billing.voidInvoice(String(invoice._id), financeScope);
    await expect(
      billing.recordPayment(
        String(invoice._id),
        { amountCents: 100, method: 'cash', idempotencyKey: nextKey() },
        financeScope,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('replays an idempotent payment instead of double-applying it', async () => {
    const { studentId } = await makeStudent();
    const invoice = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    const key = nextKey();
    const first = await billing.recordPayment(
      String(invoice._id),
      { amountCents: 400, method: 'cash', idempotencyKey: key },
      financeScope,
    );
    const second = await billing.recordPayment(
      String(invoice._id),
      { amountCents: 400, method: 'cash', idempotencyKey: key },
      financeScope,
    );
    expect(String(second.payment._id)).toBe(String(first.payment._id));
    expect(second.invoice.amountPaidCents).toBe(400); // not 800 — the retry did not double-apply
  });

  it('never lets an invoice be overpaid under a concurrent payment race', async () => {
    const { studentId } = await makeStudent();
    const invoice = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    const results = await Promise.allSettled([
      billing.recordPayment(
        String(invoice._id),
        { amountCents: 700, method: 'cash', idempotencyKey: nextKey() },
        financeScope,
      ),
      billing.recordPayment(
        String(invoice._id),
        { amountCents: 700, method: 'cash', idempotencyKey: nextKey() },
        financeScope,
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    const final = await billing.get(String(invoice._id), financeScope);
    expect(final.amountPaidCents).toBe(700);
  });

  it('voids an invoice that has no payments', async () => {
    const { studentId } = await makeStudent();
    const invoice = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    const voided = await billing.voidInvoice(String(invoice._id), financeScope);
    expect(voided.status).toBe('void');
  });

  it('rejects voiding an invoice that already has a payment', async () => {
    const { studentId } = await makeStudent();
    const invoice = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    await billing.recordPayment(
      String(invoice._id),
      { amountCents: 100, method: 'cash', idempotencyKey: nextKey() },
      financeScope,
    );
    await expect(billing.voidInvoice(String(invoice._id), financeScope)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('lets a student read only their own invoices, and staff read any', async () => {
    const { studentId, personId } = await makeStudent();
    const invoice = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    const ownScope = { ...ctx, roles: ['Student'] as Role[], personId };
    await expect(billing.get(String(invoice._id), ownScope)).resolves.toBeTruthy();
    await expect(billing.get(String(invoice._id), financeScope)).resolves.toBeTruthy();

    const other = await makeStudent();
    const otherScope = { ...ctx, roles: ['Student'] as Role[], personId: other.personId };
    await expect(billing.get(String(invoice._id), otherScope)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it("never lets a non-privileged caller list another student's invoices via the staff endpoint", async () => {
    const a = await makeStudent();
    const b = await makeStudent();
    await billing.createInvoice(
      {
        studentId: a.studentId,
        termId,
        dueDate: new Date('2030-10-01'),
        lineItems: lineItems(1000),
      },
      ctx,
    );
    await billing.createInvoice(
      {
        studentId: b.studentId,
        termId,
        dueDate: new Date('2030-10-01'),
        lineItems: lineItems(2000),
      },
      ctx,
    );

    const aScope = { ...ctx, roles: ['Student'] as Role[], personId: a.personId };
    // Even asking for b's studentId explicitly, a non-privileged caller only ever sees their own.
    const [rows, total] = await billing.list({ page: 1, pageSize: 20 }, aScope, {
      studentId: b.studentId,
    });
    expect(total).toBe(1);
    expect(rows.every((r) => r.studentId === a.studentId)).toBe(true);
  });

  it('rejects reusing an idempotency key for a different invoice or a different amount', async () => {
    const { studentId } = await makeStudent();
    const invoiceA = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    const invoiceB = await billing.createInvoice(
      { studentId, termId, dueDate: new Date('2030-10-01'), lineItems: lineItems(1000) },
      ctx,
    );
    const key = nextKey();
    await billing.recordPayment(
      String(invoiceA._id),
      { amountCents: 400, method: 'cash', idempotencyKey: key },
      financeScope,
    );
    // Same key, different invoice — must not silently attach invoice A's payment to invoice B.
    await expect(
      billing.recordPayment(
        String(invoiceB._id),
        { amountCents: 400, method: 'cash', idempotencyKey: key },
        financeScope,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // Same key, same invoice, different amount — must not silently drop the second payment.
    await expect(
      billing.recordPayment(
        String(invoiceA._id),
        { amountCents: 500, method: 'cash', idempotencyKey: key },
        financeScope,
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

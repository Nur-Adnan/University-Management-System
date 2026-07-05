import { Injectable } from '@nestjs/common';
import {
  ConflictError,
  NotFoundError,
  PRIVILEGED_ROLES,
  ValidationError,
  sumLineItems,
  type InvoiceCreate,
  type PaginationQuery,
  type RecordPayment,
  type Role,
} from '@ums/shared';
import { isDuplicateKeyError } from '../database/mongoose.utils';
import type { RepoContext } from '../database/types';
import { TermService } from '../calendar/term.service';
import { StudentService } from '../students/student.service';
import { BillingRepository } from './billing.repository';
import type { InvoiceDocument } from './schemas/invoice.schema';
import type { PaymentDocument } from './schemas/payment.schema';

/** Record-level scope for billing (RequestContext satisfies it structurally). */
export interface BillingScope extends RepoContext {
  roles: Role[];
  personId: string | null;
}

/** Roles that may read/manage ANY invoice (everyone else reads only their own). */
const CAN_READ_ANY: ReadonlySet<Role> = new Set<Role>(PRIVILEGED_ROLES);

@Injectable()
export class BillingService {
  constructor(
    private readonly repo: BillingRepository,
    private readonly students: StudentService,
    private readonly terms: TermService,
  ) {}

  private async canRead(invoice: InvoiceDocument, scope: BillingScope): Promise<boolean> {
    if (scope.roles.some((r) => CAN_READ_ANY.has(r))) return true;
    if (!scope.personId) return false;
    const student = await this.students.findByPersonId(scope.personId, scope);
    return student != null && String(student._id) === invoice.studentId;
  }

  async get(id: string, scope: BillingScope): Promise<InvoiceDocument> {
    const invoice = await this.repo.findById(id, scope);
    // Don't leak existence to an unauthorized self-scoped reader — surface 404, not 403.
    if (!invoice || !(await this.canRead(invoice, scope)))
      throw new NotFoundError('Invoice not found');
    return invoice;
  }

  /** A student's own invoices (self-service; naturally bounded — a student has few invoices). */
  listForStudent(studentId: string, ctx: RepoContext): Promise<InvoiceDocument[]> {
    return this.repo
      .list({ page: 1, pageSize: 200 }, ctx, { baseFilter: { studentId } })
      .then(([rows]) => rows);
  }

  /**
   * Paginated staff view, filtered by student. Privileged roles may filter by any studentId (or
   * none, for "all"); everyone else is forcibly scoped to their own — the requested `studentId` is
   * ignored for a non-privileged caller, never trusted from the query string.
   */
  async list(
    query: PaginationQuery,
    scope: BillingScope,
    filters: { studentId?: string },
  ): Promise<[InvoiceDocument[], number]> {
    const studentId = await this.resolveListScope(scope, filters.studentId);
    return this.repo.list(query, scope, {
      sortable: ['dueDate', 'totalAmountCents', 'createdAt'],
      defaultSort: { createdAt: -1 },
      baseFilter: studentId ? { studentId } : undefined,
    });
  }

  /** Privileged roles pass the requested filter through unchanged; everyone else is pinned to self. */
  private async resolveListScope(
    scope: BillingScope,
    requestedStudentId: string | undefined,
  ): Promise<string | undefined> {
    if (scope.roles.some((r) => CAN_READ_ANY.has(r))) return requestedStudentId;
    if (!scope.personId) return '__no_student__';
    const student = await this.students.findByPersonId(scope.personId, scope);
    return student ? String(student._id) : '__no_student__';
  }

  async createInvoice(input: InvoiceCreate, ctx: RepoContext): Promise<InvoiceDocument> {
    if (!(await this.students.exists(input.studentId, ctx))) {
      throw new ValidationError('studentId does not reference an existing student');
    }
    if (!(await this.terms.exists(input.termId, ctx))) {
      throw new ValidationError('termId does not reference an existing term');
    }
    if (input.lineItems.length === 0) {
      throw new ValidationError('An invoice needs at least one line item');
    }
    return this.repo.create(
      {
        ...input,
        totalAmountCents: sumLineItems(input.lineItems),
        amountPaidCents: 0,
        status: 'issued',
      },
      ctx,
    );
  }

  /**
   * Record a payment against an invoice. Idempotent: a retried request with the same
   * `idempotencyKey` returns the original payment instead of applying it twice. The guarded atomic
   * increment (in `applyPayment`) is the overbooking-style invariant — two concurrent payments can
   * never push `amountPaidCents` past `totalAmountCents`.
   */
  async recordPayment(
    invoiceId: string,
    input: RecordPayment,
    scope: BillingScope,
  ): Promise<{ invoice: InvoiceDocument; payment: PaymentDocument }> {
    const invoice = await this.get(invoiceId, scope);
    const existing = await this.repo.findPaymentByIdempotencyKey(input.idempotencyKey, scope);
    if (existing) return { invoice, payment: this.assertReplayMatches(existing, invoiceId, input) };
    if (invoice.status === 'void') {
      throw new ConflictError('This invoice is void and cannot accept payments');
    }
    try {
      const result = await this.repo.withTransaction(async (session) => {
        const updated = await this.repo.applyPayment(invoiceId, input.amountCents, scope, session);
        if (!updated) return { conflict: 'Payment would exceed the outstanding balance' } as const;
        const status =
          updated.amountPaidCents >= updated.totalAmountCents ? 'paid' : 'partially_paid';
        await this.repo.setStatus(invoiceId, status, scope, session);
        const payment = await this.repo.insertPayment(
          { invoiceId, studentId: invoice.studentId, ...input },
          scope,
          session,
        );
        return { payment } as const;
      });
      if ('conflict' in result) throw new ConflictError(result.conflict);
      return { invoice: await this.get(invoiceId, scope), payment: result.payment };
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        // Lost the idempotency race to a concurrent identical retry — return the winner, not an error.
        const winner = await this.repo.findPaymentByIdempotencyKey(input.idempotencyKey, scope);
        if (winner) {
          return {
            invoice: await this.get(invoiceId, scope),
            payment: this.assertReplayMatches(winner, invoiceId, input),
          };
        }
      }
      throw err;
    }
  }

  /**
   * An idempotency key must replay the SAME logical payment. If a key is reused for a different
   * invoice or a different amount, silently returning the original record would misattribute or
   * drop real money received — reject instead of guessing which request was "right".
   */
  private assertReplayMatches(
    existing: PaymentDocument,
    invoiceId: string,
    input: RecordPayment,
  ): PaymentDocument {
    if (existing.invoiceId !== invoiceId || existing.amountCents !== input.amountCents) {
      throw new ConflictError('This idempotency key was already used for a different payment');
    }
    return existing;
  }

  /** Void an unpaid invoice. Voiding an already-void invoice is a no-op (idempotent). */
  async voidInvoice(invoiceId: string, scope: BillingScope): Promise<InvoiceDocument> {
    const invoice = await this.get(invoiceId, scope);
    if (invoice.status === 'void') return invoice;
    const updated = await this.repo.voidGuarded(invoiceId, scope);
    if (!updated) throw new ConflictError('Cannot void an invoice that already has a payment');
    return updated;
  }
}

import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  ForbiddenError,
  invoiceCreateSchema,
  recordPaymentSchema,
  type InvoiceView,
  type PaginatedResult,
  type PaymentView,
} from '@ums/shared';
import { parsePagination, toPaginated } from '../common/crud.helpers';
import { CurrentUser } from '../iam/auth/current-user.decorator';
import type { RequestContext } from '../iam/auth/request-context';
import { RequirePermissions } from '../iam/rbac/require-permissions.decorator';
import { StudentService } from '../students/student.service';
import { BillingService } from './billing.service';
import type { InvoiceDocument } from './schemas/invoice.schema';
import type { PaymentDocument } from './schemas/payment.schema';

function toView(i: InvoiceDocument): InvoiceView {
  return {
    id: String(i._id),
    studentId: i.studentId,
    termId: i.termId,
    dueDate: i.dueDate.toISOString(),
    lineItems: i.lineItems,
    totalAmountCents: i.totalAmountCents,
    amountPaidCents: i.amountPaidCents,
    status: i.status,
    createdAt: i.createdAt.toISOString(),
  };
}

function paymentView(p: PaymentDocument): PaymentView {
  return {
    id: String(p._id),
    invoiceId: p.invoiceId,
    amountCents: p.amountCents,
    method: p.method,
    reference: p.reference,
    createdAt: p.createdAt.toISOString(),
  };
}

@Controller('billing/invoices')
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly students: StudentService,
  ) {}

  // ── Self-service (a student's own invoices) ─────────────────────────────────
  @Get('me')
  @RequirePermissions('invoice.read')
  async myInvoices(@CurrentUser() user: RequestContext): Promise<InvoiceView[]> {
    const studentId = await this.resolveSelf(user);
    return (await this.billing.listForStudent(studentId, user)).map(toView);
  }

  // ── Staff ────────────────────────────────────────────────────────────────────
  @Get()
  @RequirePermissions('invoice.read')
  async list(
    @CurrentUser() user: RequestContext,
    @Query() q: Record<string, unknown>,
  ): Promise<PaginatedResult<InvoiceView>> {
    const studentId = typeof q.studentId === 'string' ? q.studentId : undefined;
    const query = parsePagination(q);
    return toPaginated(await this.billing.list(query, user, { studentId }), query, toView);
  }

  @Get(':id')
  @RequirePermissions('invoice.read')
  async get(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<InvoiceView> {
    return toView(await this.billing.get(id, user));
  }

  @Post()
  @RequirePermissions('invoice.create')
  async create(@CurrentUser() user: RequestContext, @Body() body: unknown): Promise<InvoiceView> {
    const input = invoiceCreateSchema.parse(body);
    return toView(await this.billing.createInvoice(input, user));
  }

  @Post(':id/payments')
  @RequirePermissions('invoice.manage')
  async recordPayment(
    @CurrentUser() user: RequestContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<{ invoice: InvoiceView; payment: PaymentView }> {
    const input = recordPaymentSchema.parse(body);
    const { invoice, payment } = await this.billing.recordPayment(id, input, user);
    return { invoice: toView(invoice), payment: paymentView(payment) };
  }

  @Post(':id/void')
  @RequirePermissions('invoice.manage')
  async void(@CurrentUser() user: RequestContext, @Param('id') id: string): Promise<InvoiceView> {
    return toView(await this.billing.voidInvoice(id, user));
  }

  /** Resolve the caller's own Student record from their linked Person. */
  private async resolveSelf(user: RequestContext): Promise<string> {
    if (!user.personId) throw new ForbiddenError('Your account is not linked to a student record');
    const student = await this.students.findByPersonId(user.personId, user);
    if (!student) throw new ForbiddenError('Your account is not linked to a student record');
    return String(student._id);
  }
}

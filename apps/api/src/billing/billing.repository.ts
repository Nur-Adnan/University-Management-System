import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, QueryFilter } from 'mongoose';
import type { InvoiceStatus, PaymentMethod } from '@ums/shared';
import { BaseRepository } from '../database/base.repository';
import type { RepoContext } from '../database/types';
import { Invoice, type InvoiceDocument } from './schemas/invoice.schema';
import { Payment, type PaymentDocument } from './schemas/payment.schema';

export interface PaymentInsert {
  invoiceId: string;
  studentId: string;
  amountCents: number;
  method: PaymentMethod;
  reference?: string;
  idempotencyKey: string;
}

/** The only place that touches the invoices + payments collections. */
@Injectable()
export class BillingRepository extends BaseRepository<InvoiceDocument> {
  constructor(
    @InjectModel(Invoice.name) model: Model<InvoiceDocument>,
    @InjectModel(Payment.name) private readonly paymentModel: Model<PaymentDocument>,
  ) {
    super(model);
  }

  /** tenant + soft-delete scope for the payments collection (the inherited `scope()` is bound to Invoice). */
  private paymentScope(
    ctx: RepoContext,
    extra?: QueryFilter<PaymentDocument>,
  ): QueryFilter<PaymentDocument> {
    return {
      tenantId: ctx.tenantId,
      deletedAt: null,
      ...(extra ?? {}),
    } as QueryFilter<PaymentDocument>;
  }

  /**
   * Atomically apply a payment: a single guarded `findOneAndUpdate` that only increments
   * `amountPaidCents` while the invoice isn't void AND the new total would not exceed
   * `totalAmountCents`. Returns null if either guard fails. Mirrors `SectionRepository.reserveSeat` —
   * the check and the increment happen in one atomic operation, so two concurrent payments can never
   * overpay the same invoice.
   */
  applyPayment(
    id: string,
    amountCents: number,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<InvoiceDocument | null> {
    return this.model
      .findOneAndUpdate(
        this.scope(ctx, {
          _id: id,
          status: { $ne: 'void' },
          $expr: { $lte: [{ $add: ['$amountPaidCents', amountCents] }, '$totalAmountCents'] },
        }),
        { $inc: { amountPaidCents: amountCents } },
        { session, returnDocument: 'after' },
      )
      .exec();
  }

  async setStatus(
    id: string,
    status: InvoiceStatus,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<void> {
    await this.model
      .updateOne(this.scope(ctx, { _id: id }), { $set: { status } }, { session })
      .exec();
  }

  /** Void only while unpaid — guarded atomically so a payment racing the void can't be silently lost. */
  voidGuarded(id: string, ctx: RepoContext): Promise<InvoiceDocument | null> {
    return this.model
      .findOneAndUpdate(
        this.scope(ctx, { _id: id, status: { $ne: 'void' }, amountPaidCents: 0 }),
        { $set: { status: 'void' } },
        { returnDocument: 'after' },
      )
      .exec();
  }

  findPaymentByIdempotencyKey(
    idempotencyKey: string,
    ctx: RepoContext,
  ): Promise<PaymentDocument | null> {
    return this.paymentModel.findOne(this.paymentScope(ctx, { idempotencyKey })).exec();
  }

  async insertPayment(
    data: PaymentInsert,
    ctx: RepoContext,
    session: ClientSession,
  ): Promise<PaymentDocument> {
    const created = await this.paymentModel.create(
      [
        { ...data, tenantId: ctx.tenantId, campusId: ctx.campusId, createdBy: ctx.userId },
      ] as unknown as PaymentDocument[],
      { session },
    );
    return created[0] as PaymentDocument;
  }
}

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CalendarModule } from '../calendar/calendar.module';
import { StudentsModule } from '../students/students.module';
import { Invoice, InvoiceSchema } from './schemas/invoice.schema';
import { Payment, PaymentSchema } from './schemas/payment.schema';
import { BillingRepository } from './billing.repository';
import { BillingService } from './billing.service';
import { BillingController } from './billing.controller';

/**
 * Billing / invoicing — invoicing only (CLAUDE.md §4). Depends on students (existence + self-scope)
 * and calendar (term existence); independent of offerings/enrollment/grading. Deliberately NOT the
 * General Ledger and NOT a payment-gateway integration (both remain a STOP-and-ask).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Invoice.name, schema: InvoiceSchema },
      { name: Payment.name, schema: PaymentSchema },
    ]),
    StudentsModule,
    CalendarModule,
  ],
  controllers: [BillingController],
  providers: [BillingRepository, BillingService],
  exports: [BillingService],
})
export class BillingModule {}

import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { EventsGateway } from './events/events.gateway';
import { EventsModule } from './events/events.module';
import { validateEnv } from './config/env';
import { DatabaseModule } from './database/database.module';
import { AuditModule } from './audit/audit.module';
import { AuditInterceptor } from './audit/audit.interceptor';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { IamModule } from './iam/iam.module';
import { AuthGuard } from './iam/auth/auth.guard';
import { PermissionsGuard } from './iam/rbac/permissions.guard';
import { CalendarModule } from './calendar/calendar.module';
import { OrgModule } from './org/org.module';
import { CatalogModule } from './catalog/catalog.module';
import { PeopleModule } from './people/people.module';
import { EmployeesModule } from './employees/employees.module';
import { StudentsModule } from './students/students.module';
import { OfferingsModule } from './offerings/offerings.module';
import { EnrollmentModule } from './enrollment/enrollment.module';
import { GradingModule } from './grading/grading.module';
import { PrerequisiteModule } from './grading/prerequisite.module';
import { BillingModule } from './billing/billing.module';
import { NotificationsModule } from './notifications/notifications.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    // Rate limit before any DB work (the global AuthGuard provisions on first login).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    // Global in-process domain-event bus (producers emit, subscribers listen; no cross-module import).
    EventsModule,
    DatabaseModule,
    AuditModule,
    IamModule,
    // SIS spine (Phase 2). Dependency direction: calendar ← org ← catalog ← people ← employees ←
    // students ← offerings (later modules import earlier ones; no cycles).
    CalendarModule,
    OrgModule,
    CatalogModule,
    PeopleModule,
    EmployeesModule,
    StudentsModule,
    OfferingsModule,
    EnrollmentModule,
    // Grading & transcripts (Phase 4) — above enrollment; nothing depends on it yet.
    GradingModule,
    // Binds enrollment's prerequisite port to grading's academic-history read model (breaks the
    // enrollment↔grading cycle via a global, optional provider).
    PrerequisiteModule,
    // Billing / invoicing (Phase 5) — invoicing only; independent of enrollment/grading.
    BillingModule,
    // In-app notifications — subscribes to domain events (grade.published) on the global bus.
    NotificationsModule,
  ],
  controllers: [AppController],
  providers: [
    EventsGateway,
    // Guard order: throttle -> authenticate (build context) -> authorize (permissions).
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}

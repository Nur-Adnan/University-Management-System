import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CalendarModule } from '../calendar/calendar.module';
import { CatalogModule } from '../catalog/catalog.module';
import { OfferingsModule } from '../offerings/offerings.module';
import { StudentsModule } from '../students/students.module';
import { Enrollment, EnrollmentSchema } from './schemas/enrollment.schema';
import { EnrollmentRepository } from './enrollment.repository';
import { EnrollmentService } from './enrollment.service';
import { EnrollmentController } from './enrollment.controller';

/**
 * Registration / enrollment — the highest module. Depends on students, offerings (seats), catalog
 * (credits) and calendar (window); nothing depends on it. Seat allocation is transactional.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Enrollment.name, schema: EnrollmentSchema }]),
    StudentsModule, // StudentService (getInternal, findByPersonId)
    OfferingsModule, // SectionService (get, reserveSeat, releaseSeat)
    CatalogModule, // CourseService (credits)
    CalendarModule, // TermService (registration window)
  ],
  controllers: [EnrollmentController],
  providers: [EnrollmentRepository, EnrollmentService],
  exports: [EnrollmentService],
})
export class EnrollmentModule {}

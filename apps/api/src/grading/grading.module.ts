import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CalendarModule } from '../calendar/calendar.module';
import { CatalogModule } from '../catalog/catalog.module';
import { EmployeesModule } from '../employees/employees.module';
import { EnrollmentModule } from '../enrollment/enrollment.module';
import { OfferingsModule } from '../offerings/offerings.module';
import { StudentsModule } from '../students/students.module';
import { Grade, GradeSchema } from './schemas/grade.schema';
import { GradeRepository } from './grade.repository';
import { GradingService } from './grading.service';
import { AcademicHistoryService } from './academic-history.service';
import { GradingController } from './grading.controller';

/**
 * Grading & transcripts — sits above enrollment. Faculty submit grades for their own sections
 * (record-level ABAC via the User→Employee link); the Registrar publishes them; published grades
 * are immutable and drive GPA/transcripts. Nothing depends on grading yet (prerequisite-by-completion
 * will consume `passedCourseIds` later, wired to avoid a cycle back into enrollment).
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Grade.name, schema: GradeSchema }]),
    EnrollmentModule, // EnrollmentService (get, roster)
    OfferingsModule, // SectionService (instructor scope)
    CatalogModule, // CourseService (denormalized code/title)
    CalendarModule, // TermService (grading window)
    StudentsModule, // StudentService (self-scope resolution)
    EmployeesModule, // EmployeeService (User→Employee link)
  ],
  controllers: [GradingController],
  providers: [GradeRepository, GradingService, AcademicHistoryService],
  exports: [GradingService, AcademicHistoryService],
})
export class GradingModule {}

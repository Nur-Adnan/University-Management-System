import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CalendarModule } from '../calendar/calendar.module';
import { CatalogModule } from '../catalog/catalog.module';
import { EmployeesModule } from '../employees/employees.module';
import {
  SECTION_SCHEDULING_LOCK,
  Section,
  SectionSchema,
  buildSectionLockSchema,
} from './schemas/section.schema';
import { SectionRepository } from './section.repository';
import { SectionService } from './section.service';
import { SectionController } from './section.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Section.name, schema: SectionSchema },
      {
        name: SECTION_SCHEDULING_LOCK,
        schema: buildSectionLockSchema(),
        collection: 'section_scheduling_locks',
      },
    ]),
    CatalogModule, // CourseService (courseId existence)
    CalendarModule, // TermService (termId existence + status)
    EmployeesModule, // EmployeeService (facultyId existence)
  ],
  controllers: [SectionController],
  providers: [SectionRepository, SectionService],
  exports: [SectionService],
})
export class OfferingsModule {}

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { buildStatusEventSchema } from '../database/status-event.schema';
import { CalendarModule } from '../calendar/calendar.module';
import { EmployeesModule } from '../employees/employees.module';
import { OrgModule } from '../org/org.module';
import { PeopleModule } from '../people/people.module';
import {
  STUDENT_STANDING_EVENT,
  STUDENT_STATUS_EVENT,
  Student,
  StudentSchema,
} from './schemas/student.schema';
import { StudentRepository } from './student.repository';
import { StudentService } from './student.service';
import { StudentController } from './student.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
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
    ]),
    PeopleModule, // PersonService (personId existence + name resolution)
    OrgModule, // ProgramService (programId existence)
    CalendarModule, // TermService (admissionTermId existence)
    EmployeesModule, // EmployeeService (advisorId existence)
  ],
  controllers: [StudentController],
  providers: [StudentRepository, StudentService],
  exports: [StudentService],
})
export class StudentsModule {}

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { buildStatusEventSchema } from '../database/status-event.schema';
import { OrgModule } from '../org/org.module';
import { PeopleModule } from '../people/people.module';
import { Employee, EMPLOYEE_STATUS_EVENT, EmployeeSchema } from './schemas/employee.schema';
import { EmployeeRepository } from './employee.repository';
import { EmployeeService } from './employee.service';
import { EmployeeController } from './employee.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Employee.name, schema: EmployeeSchema },
      {
        name: EMPLOYEE_STATUS_EVENT,
        schema: buildStatusEventSchema(),
        collection: 'employee_status_events',
      },
    ]),
    PeopleModule, // PersonService (personId existence)
    OrgModule, // DepartmentService (departmentId existence)
  ],
  controllers: [EmployeeController],
  providers: [EmployeeRepository, EmployeeService],
  exports: [EmployeeService],
})
export class EmployeesModule {}

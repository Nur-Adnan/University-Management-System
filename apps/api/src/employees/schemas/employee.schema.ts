import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import {
  EMPLOYEE_STATUSES,
  EMPLOYMENT_TYPES,
  type EmployeeStatus,
  type EmploymentType,
} from '@ums/shared';
import { applyBaseSchema } from '../../database/base.schema';
import { uniqueWhenActive } from '../../database/mongoose.utils';
import type { DocOf } from '../../database/types';

/** Model name for the employee status-history collection (append-only). */
export const EMPLOYEE_STATUS_EVENT = 'EmployeeStatusEvent';

export type EmployeeDocument = DocOf<Employee>;

@Schema({ timestamps: true, collection: 'employees', optimisticConcurrency: true })
export class Employee {
  @Prop({ required: true, index: true }) personId!: string;
  @Prop({ required: true }) employeeNo!: string;
  @Prop({ required: true, index: true }) departmentId!: string;
  @Prop({ required: true }) designation!: string;
  @Prop({ required: true, type: String, enum: EMPLOYMENT_TYPES }) employmentType!: EmploymentType;
  @Prop({ required: true, type: String, enum: EMPLOYEE_STATUSES, default: 'active', index: true })
  status!: EmployeeStatus;
}

export const EmployeeSchema = SchemaFactory.createForClass(Employee);
applyBaseSchema(EmployeeSchema);
uniqueWhenActive(EmployeeSchema, { tenantId: 1, employeeNo: 1 });
// One active employee per person (the 1:1 Person↔Employee link).
uniqueWhenActive(EmployeeSchema, { tenantId: 1, personId: 1 });
EmployeeSchema.index({ tenantId: 1, departmentId: 1 });
EmployeeSchema.index({ tenantId: 1, status: 1 });

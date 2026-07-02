import { z } from 'zod';
import { codeSchema, isoDate, longText, objectIdSchema, shortText } from './common';

export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'visiting'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const EMPLOYEE_STATUSES = ['active', 'on_leave', 'terminated'] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

export const employeeCreateSchema = z
  .object({
    personId: objectIdSchema,
    employeeNo: codeSchema,
    departmentId: objectIdSchema,
    designation: shortText,
    employmentType: z.enum(EMPLOYMENT_TYPES),
  })
  .strict();

export const employeeUpdateSchema = z
  .object({
    designation: shortText,
    employmentType: z.enum(EMPLOYMENT_TYPES),
    departmentId: objectIdSchema,
  })
  .partial()
  .strict();

export const employeeStatusChangeSchema = z
  .object({ status: z.enum(EMPLOYEE_STATUSES), reason: longText.optional() })
  .strict();

export const employeeViewSchema = z.object({
  id: z.string(),
  personId: z.string(),
  fullName: z.string().optional(),
  employeeNo: z.string(),
  departmentId: z.string(),
  designation: z.string(),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  status: z.enum(EMPLOYEE_STATUSES),
  createdAt: isoDate,
});

export type EmployeeCreate = z.infer<typeof employeeCreateSchema>;
export type EmployeeUpdate = z.infer<typeof employeeUpdateSchema>;
export type EmployeeStatusChange = z.infer<typeof employeeStatusChangeSchema>;
export type EmployeeView = z.infer<typeof employeeViewSchema>;

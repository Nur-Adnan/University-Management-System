import { z } from 'zod';
import { codeSchema, isoDate, objectIdSchema, shortText } from './common';

const fields = { facultyId: objectIdSchema, name: shortText, code: codeSchema };

export const departmentCreateSchema = z.object(fields).strict();
// facultyId is immutable after creation (re-parenting a department is not a Phase 2 operation).
export const departmentUpdateSchema = z
  .object({ name: shortText, code: codeSchema })
  .partial()
  .strict();

export const departmentViewSchema = z.object({
  id: z.string(),
  facultyId: z.string(),
  name: z.string(),
  code: z.string(),
  createdAt: isoDate,
});

export type DepartmentCreate = z.infer<typeof departmentCreateSchema>;
export type DepartmentUpdate = z.infer<typeof departmentUpdateSchema>;
export type DepartmentView = z.infer<typeof departmentViewSchema>;

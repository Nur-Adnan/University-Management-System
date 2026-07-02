import { z } from 'zod';
import { codeSchema, isoDate, objectIdSchema, shortText } from './common';

export const DEGREE_TYPES = ['Diploma', 'BSc', 'BA', 'BBA', 'MSc', 'MA', 'MBA', 'PhD'] as const;
export type DegreeType = (typeof DEGREE_TYPES)[number];

const fields = {
  departmentId: objectIdSchema,
  name: shortText,
  code: codeSchema,
  degreeType: z.enum(DEGREE_TYPES),
  totalCredits: z.number().int().min(1).max(400),
};

export const programCreateSchema = z.object(fields).strict();
export const programUpdateSchema = z
  .object({
    name: shortText,
    code: codeSchema,
    degreeType: z.enum(DEGREE_TYPES),
    totalCredits: fields.totalCredits,
  })
  .partial()
  .strict();

export const programViewSchema = z.object({
  id: z.string(),
  departmentId: z.string(),
  name: z.string(),
  code: z.string(),
  degreeType: z.enum(DEGREE_TYPES),
  totalCredits: z.number(),
  createdAt: isoDate,
});

export type ProgramCreate = z.infer<typeof programCreateSchema>;
export type ProgramUpdate = z.infer<typeof programUpdateSchema>;
export type ProgramView = z.infer<typeof programViewSchema>;

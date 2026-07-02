import { z } from 'zod';
import { codeSchema, isoDate, shortText } from './common';

const fields = { name: shortText, code: codeSchema };

export const facultyCreateSchema = z.object(fields).strict();
export const facultyUpdateSchema = z.object(fields).partial().strict();

export const facultyViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string(),
  createdAt: isoDate,
});

export type FacultyCreate = z.infer<typeof facultyCreateSchema>;
export type FacultyUpdate = z.infer<typeof facultyUpdateSchema>;
export type FacultyView = z.infer<typeof facultyViewSchema>;

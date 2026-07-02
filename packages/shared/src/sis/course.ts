import { z } from 'zod';
import { codeSchema, isoDate, longText, objectIdSchema, shortText } from './common';

const fields = {
  code: codeSchema,
  title: shortText,
  credits: z.number().int().min(1).max(20),
  departmentId: objectIdSchema,
  description: longText.optional(),
  isLab: z.boolean().default(false),
  // Prerequisites reference other courses by id (same bounded context — no cross-module cycle).
  prerequisites: z.array(objectIdSchema).max(20).default([]),
};

export const courseCreateSchema = z.object(fields).strict();
export const courseUpdateSchema = z
  .object({
    title: shortText,
    credits: fields.credits,
    description: longText.optional(),
    isLab: z.boolean(),
    prerequisites: z.array(objectIdSchema).max(20),
  })
  .partial()
  .strict();

export const courseViewSchema = z.object({
  id: z.string(),
  code: z.string(),
  title: z.string(),
  credits: z.number(),
  departmentId: z.string(),
  description: z.string().optional(),
  isLab: z.boolean(),
  prerequisites: z.array(z.string()),
  createdAt: isoDate,
});

export type CourseCreate = z.infer<typeof courseCreateSchema>;
export type CourseUpdate = z.infer<typeof courseUpdateSchema>;
export type CourseView = z.infer<typeof courseViewSchema>;

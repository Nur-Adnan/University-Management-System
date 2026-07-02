import { z } from 'zod';
import { codeSchema, isoDate, longText, objectIdSchema } from './common';

export const STUDENT_STATUSES = [
  'prospective',
  'active',
  'probation',
  'suspended',
  'graduated',
  'withdrawn',
] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

export const STUDENT_STANDINGS = ['good', 'warning', 'probation'] as const;
export type StudentStanding = (typeof STUDENT_STANDINGS)[number];

export const studentCreateSchema = z
  .object({
    personId: objectIdSchema,
    studentNo: codeSchema,
    programId: objectIdSchema,
    batch: z.string().trim().min(1).max(20),
    admissionTermId: objectIdSchema,
    advisorId: objectIdSchema.optional(),
  })
  .strict();

export const studentUpdateSchema = z
  .object({ batch: z.string().trim().min(1).max(20), advisorId: objectIdSchema })
  .partial()
  .strict();

export const studentStatusChangeSchema = z
  .object({ status: z.enum(STUDENT_STATUSES), reason: longText.optional() })
  .strict();

export const studentStandingChangeSchema = z
  .object({ standing: z.enum(STUDENT_STANDINGS), reason: longText.optional() })
  .strict();

const historyEntrySchema = z.object({
  from: z.string().nullable(),
  to: z.string(),
  reason: z.string().optional(),
  at: isoDate,
  by: z.string(),
});

export const studentViewSchema = z.object({
  id: z.string(),
  personId: z.string(),
  fullName: z.string().optional(),
  studentNo: z.string(),
  programId: z.string(),
  batch: z.string(),
  admissionTermId: z.string(),
  advisorId: z.string().nullable(),
  status: z.enum(STUDENT_STATUSES),
  standing: z.enum(STUDENT_STANDINGS),
  createdAt: isoDate,
});

// Detail view adds the append-only status/standing history.
export const studentDetailSchema = studentViewSchema.extend({
  statusHistory: z.array(historyEntrySchema),
  standingHistory: z.array(historyEntrySchema),
});

export type StudentCreate = z.infer<typeof studentCreateSchema>;
export type StudentUpdate = z.infer<typeof studentUpdateSchema>;
export type StudentStatusChange = z.infer<typeof studentStatusChangeSchema>;
export type StudentStandingChange = z.infer<typeof studentStandingChangeSchema>;
export type StudentView = z.infer<typeof studentViewSchema>;
export type StudentDetail = z.infer<typeof studentDetailSchema>;

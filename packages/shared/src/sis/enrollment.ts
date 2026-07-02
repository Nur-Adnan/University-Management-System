import { z } from 'zod';
import { isoDate, objectIdSchema } from './common';
import { WEEKDAYS } from './section';

export const ENROLLMENT_STATUSES = ['enrolled', 'dropped'] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

/** Maximum credits a student may carry in a single term (policy). */
export const MAX_TERM_CREDITS = 24;

/** Student self-service: enroll in a section (the student is derived from the caller's identity). */
export const enrollSelfSchema = z.object({ sectionId: objectIdSchema }).strict();

/** Staff: enroll a specified student in a section. */
export const enrollStaffSchema = z
  .object({ studentId: objectIdSchema, sectionId: objectIdSchema })
  .strict();

export const enrollmentViewSchema = z.object({
  id: z.string(),
  studentId: z.string(),
  sectionId: z.string(),
  courseId: z.string(),
  termId: z.string(),
  sectionCode: z.string(),
  credits: z.number(),
  scheduleSlots: z.array(z.object({ day: z.enum(WEEKDAYS), start: z.string(), end: z.string() })),
  status: z.enum(ENROLLMENT_STATUSES),
  createdAt: isoDate,
  droppedAt: isoDate.optional(),
});

export type EnrollSelf = z.infer<typeof enrollSelfSchema>;
export type EnrollStaff = z.infer<typeof enrollStaffSchema>;
export type EnrollmentView = z.infer<typeof enrollmentViewSchema>;

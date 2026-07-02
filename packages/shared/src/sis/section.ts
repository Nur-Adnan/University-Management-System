import { z } from 'zod';
import { codeSchema, isoDate, objectIdSchema } from './common';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time must be HH:MM (24h)');

export const scheduleSlotSchema = z
  .object({ day: z.enum(WEEKDAYS), start: time, end: time })
  .strict()
  .refine((s) => s.start < s.end, { message: 'slot start must be before end', path: ['end'] });

const fields = {
  courseId: objectIdSchema,
  termId: objectIdSchema,
  sectionCode: codeSchema,
  facultyIds: z.array(objectIdSchema).min(1).max(5),
  capacity: z.number().int().min(1).max(1000),
  room: z.string().trim().min(1).max(40).optional(),
  scheduleSlots: z.array(scheduleSlotSchema).min(1).max(14),
};

export const sectionCreateSchema = z.object(fields).strict();
export const sectionUpdateSchema = z
  .object({
    facultyIds: fields.facultyIds,
    capacity: fields.capacity,
    room: z.string().trim().min(1).max(40),
    scheduleSlots: fields.scheduleSlots,
  })
  .partial()
  .strict();

export const sectionViewSchema = z.object({
  id: z.string(),
  courseId: z.string(),
  termId: z.string(),
  sectionCode: z.string(),
  facultyIds: z.array(z.string()),
  capacity: z.number(),
  seatsTaken: z.number(),
  seatsAvailable: z.number(),
  room: z.string().optional(),
  scheduleSlots: z.array(z.object({ day: z.enum(WEEKDAYS), start: z.string(), end: z.string() })),
  createdAt: isoDate,
});

export type ScheduleSlot = z.infer<typeof scheduleSlotSchema>;
export type SectionCreate = z.infer<typeof sectionCreateSchema>;
export type SectionUpdate = z.infer<typeof sectionUpdateSchema>;
export type SectionView = z.infer<typeof sectionViewSchema>;

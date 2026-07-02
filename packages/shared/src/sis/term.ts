import { z } from 'zod';
import { isoDate, longText, shortText } from './common';

export const TERM_TYPES = ['Spring', 'Summer', 'Fall', 'Winter'] as const;
export type TermType = (typeof TERM_TYPES)[number];

/** Forward-only lifecycle. Index = order; a transition is legal only to the next state. */
export const TERM_STATUSES = [
  'Planned',
  'RegistrationOpen',
  'AddDrop',
  'InProgress',
  'Closed',
] as const;
export type TermStatus = (typeof TERM_STATUSES)[number];

const fields = {
  name: shortText,
  year: z.number().int().min(2000).max(2100),
  type: z.enum(TERM_TYPES),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  registrationStart: z.coerce.date(),
  registrationEnd: z.coerce.date(),
  addDropStart: z.coerce.date(),
  addDropEnd: z.coerce.date(),
};

export const termCreateSchema = z
  .object(fields)
  .strict()
  .refine((d) => d.startDate < d.endDate, {
    message: 'startDate must be before endDate',
    path: ['endDate'],
  })
  .refine((d) => d.registrationStart < d.registrationEnd, {
    message: 'registrationStart must be before registrationEnd',
    path: ['registrationEnd'],
  })
  .refine((d) => d.addDropStart < d.addDropEnd, {
    message: 'addDropStart must be before addDropEnd',
    path: ['addDropEnd'],
  });

export const termUpdateSchema = z
  .object({
    name: shortText,
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    registrationStart: z.coerce.date(),
    registrationEnd: z.coerce.date(),
    addDropStart: z.coerce.date(),
    addDropEnd: z.coerce.date(),
  })
  .partial()
  .strict();

export const termStatusChangeSchema = z
  .object({ status: z.enum(TERM_STATUSES), reason: longText.optional() })
  .strict();

export const termViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  year: z.number(),
  type: z.enum(TERM_TYPES),
  status: z.enum(TERM_STATUSES),
  startDate: isoDate,
  endDate: isoDate,
  registrationStart: isoDate,
  registrationEnd: isoDate,
  addDropStart: isoDate,
  addDropEnd: isoDate,
  createdAt: isoDate,
});

export type TermCreate = z.infer<typeof termCreateSchema>;
export type TermUpdate = z.infer<typeof termUpdateSchema>;
export type TermStatusChange = z.infer<typeof termStatusChangeSchema>;
export type TermView = z.infer<typeof termViewSchema>;

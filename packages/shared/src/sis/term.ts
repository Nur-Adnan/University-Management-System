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

/** The cross-field date orderings a coherent term calendar must satisfy: earlier < later. */
const DATE_ORDERINGS = [
  ['startDate', 'endDate'],
  ['registrationStart', 'registrationEnd'],
  ['addDropStart', 'addDropEnd'],
] as const;

type TermDateField = (typeof DATE_ORDERINGS)[number][number];

/**
 * First cross-field date-ordering violation in a (possibly partial) set of term dates, or null.
 * A pair is checked only when both endpoints are present, so it validates a full create and a
 * partial patch merged onto stored values alike (a single-field patch can still invert an ordering
 * against the untouched stored value — the service runs this on the merged result). Single source of
 * truth shared by `termCreateSchema` and `TermService.update`.
 */
export function termDateOrderingError(d: Partial<Record<TermDateField, Date>>): string | null {
  for (const [earlier, later] of DATE_ORDERINGS) {
    const a = d[earlier];
    const b = d[later];
    if (a && b && !(a < b)) return `${earlier} must be before ${later}`;
  }
  return null;
}

export const termCreateSchema = z
  .object(fields)
  .strict()
  .superRefine((d, ctx) => {
    for (const [earlier, later] of DATE_ORDERINGS) {
      if (!(d[earlier] < d[later])) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${earlier} must be before ${later}`,
          path: [later],
        });
      }
    }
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

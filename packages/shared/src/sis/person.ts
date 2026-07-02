import { z } from 'zod';
import { isoDate, shortText } from './common';

export const GENDERS = ['male', 'female', 'other', 'undisclosed'] as const;
export type Gender = (typeof GENDERS)[number];

const fields = {
  fullName: shortText,
  dateOfBirth: z.coerce.date().optional(),
  gender: z.enum(GENDERS).optional(),
  // Sensitive PII: never logged (redacted in audit). Optional, unique-per-tenant when present.
  nationalId: z.string().trim().min(3).max(40).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  phone: z.string().trim().min(3).max(30).optional(),
  address: z.string().trim().max(300).optional(),
};

export const personCreateSchema = z.object(fields).strict();
export const personUpdateSchema = z.object(fields).partial().strict();

// List rows never include nationalId; the detail view returns it masked.
export const personViewSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  gender: z.enum(GENDERS).optional(),
  dateOfBirth: isoDate.optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  hasNationalId: z.boolean(),
  createdAt: isoDate,
});

export type PersonCreate = z.infer<typeof personCreateSchema>;
export type PersonUpdate = z.infer<typeof personUpdateSchema>;
export type PersonView = z.infer<typeof personViewSchema>;

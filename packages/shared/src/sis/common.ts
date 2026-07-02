import { z } from 'zod';

/** A serialized Mongo ObjectId (24 hex chars). Reference fields validate shape, not existence. */
export const objectIdSchema = z.string().regex(/^[0-9a-f]{24}$/i, 'must be a valid id');

/** A human/business code: uppercased, alphanumeric + dashes. Used for faculty/dept/course codes. */
export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(1)
  .max(24)
  .regex(/^[A-Z0-9][A-Z0-9-]*$/, 'code must be uppercase letters, digits or dashes');

export const shortText = z.string().trim().min(1).max(200);
export const longText = z.string().trim().max(2000);

/** ISO datetime string, as returned in API responses (Date -> toISOString). */
export const isoDate = z.string();

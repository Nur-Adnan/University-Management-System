import { z } from 'zod';
import { ROLES } from './constants';
import { PERMISSIONS } from './permissions';

/** Contract for GET /me — the authenticated user's resolved domain identity. */
export const meResponseSchema = z.object({
  id: z.string(),
  email: z.email(),
  roles: z.array(z.enum(ROLES)),
  permissions: z.array(z.enum(PERMISSIONS)),
  campusId: z.string().nullable(),
  status: z.enum(['active', 'invited', 'suspended', 'disabled']),
});

export type MeResponse = z.infer<typeof meResponseSchema>;

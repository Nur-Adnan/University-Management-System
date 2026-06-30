import { z } from 'zod';

/** Contract for GET /health. Shared so the web app and tests stay in sync with the API. */
export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  uptime: z.number(),
  timestamp: z.string(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

import { z } from 'zod';

// Only NEXT_PUBLIC_* vars reach the browser. Validate at module load so a misconfigured
// build fails fast instead of shipping an app pointed at the wrong API.
const clientEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().min(1).default('http://localhost:4000'),
});

export const env = clientEnvSchema.parse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;

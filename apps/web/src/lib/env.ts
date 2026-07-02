import { z } from 'zod';

// Only NEXT_PUBLIC_* vars reach the browser. Validated at module load so a misconfigured build
// fails fast. Supabase vars default to '' so the app builds/boots without credentials wired.
const clientEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().min(1).default('http://localhost:4000'),
  NEXT_PUBLIC_SUPABASE_URL: z.string().default(''),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().default(''),
});

export const env = clientEnvSchema.parse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
});

/** True only when Supabase credentials are present; gates the auth UI gracefully. */
export const isSupabaseConfigured =
  env.NEXT_PUBLIC_SUPABASE_URL.length > 0 && env.NEXT_PUBLIC_SUPABASE_ANON_KEY.length > 0;

export type ClientEnv = z.infer<typeof clientEnvSchema>;

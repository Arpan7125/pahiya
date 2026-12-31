import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DEMO_MODE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  MONGODB_URI: z.string().optional(),
  OSRM_URL: z.url().default('https://router.project-osrm.org'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
}).refine((env) => env.DEMO_MODE || env.MONGODB_URI, { message: 'Set MONGODB_URI, or DEMO_MODE=true to run without a database.' });

export function readConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) throw new Error(`Settings are wrong. ${z.prettifyError(result.error)}`);
  return result.data;
}

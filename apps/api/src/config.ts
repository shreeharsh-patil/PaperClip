import { z } from 'zod';

const configSchema = z.object({
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.string().regex(/^\d{1,5}$/).default('3001').transform(Number).pipe(
    z.number().int().min(1).max(65535),
  ),
});

export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  return configSchema.parse({ HOST: env.HOST, PORT: env.PORT });
}

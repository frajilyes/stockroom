import 'dotenv/config';

function required(name: string, fallback?: string) {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? process.env.API_PORT ?? 3001),
  databaseUrl: required('DATABASE_URL'),
  redisUrl: process.env.REDIS_URL ?? null,
  jwtSecret: required(
    'JWT_SECRET',
    process.env.NODE_ENV === 'production' ? undefined : 'dev-secret-change-me',
  ),
  tokenTtl: process.env.JWT_TTL ?? '8h',
  isProduction: process.env.NODE_ENV === 'production',
  runWorkerInApi: process.env.RUN_WORKER_IN_API === 'true' && Boolean(process.env.REDIS_URL),
};

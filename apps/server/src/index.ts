import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { buildApp } from './app';
import { PrismaStorage } from './services/prismaStorage';
import { cultivationPolicyFromEnv } from './services/cultivationPolicy';
import { RedisSyncLock } from './services/redisLock';
async function main() {
  const secret = process.env.JWT_SECRET;
  if (!secret || !process.env.DATABASE_URL || !process.env.REDIS_URL)
    throw new Error('DATABASE_URL, REDIS_URL and JWT_SECRET are required');
  const cultivation = cultivationPolicyFromEnv(process.env);
  const db = new PrismaClient(),
    redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  await db.$connect();
  await redis.ping();
  const app = await buildApp({
    storage: new PrismaStorage(db),
    locks: new RedisSyncLock(redis),
    jwtSecret: secret,
    cultivation,
    redis,
    logger: true,
    corsOrigins: process.env.CORS_ORIGINS?.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    // Only trust the single private Nginx hop when explicitly configured.
    trustProxy: process.env.TRUST_PROXY === '1' ? 1 : undefined,
  });
  app.addHook('onClose', async () => {
    await db.$disconnect();
    redis.disconnect();
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => void app.close());
  await app.listen({
    port: Number(process.env.PORT ?? 3000),
    host: process.env.HOST ?? '127.0.0.1',
  });
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : 'Server failed');
  process.exit(1);
});

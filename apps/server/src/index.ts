import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { buildApp } from './app';
import { PrismaStorage } from './services/prismaStorage';
import { RedisSyncLock } from './services/redisLock';
async function main() {
  const secret = process.env.JWT_SECRET;
  if (!secret || !process.env.DATABASE_URL || !process.env.REDIS_URL)
    throw new Error('DATABASE_URL, REDIS_URL and JWT_SECRET are required');
  const db = new PrismaClient(),
    redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  await db.$connect();
  await redis.ping();
  const app = await buildApp({
    storage: new PrismaStorage(db),
    locks: new RedisSyncLock(redis),
    jwtSecret: secret,
    redis,
    logger: true,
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

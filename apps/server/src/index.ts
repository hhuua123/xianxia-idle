import { fromEnv } from './ops/settings';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { buildApp, DEFAULT_REGISTER_LIMITS } from './app';
import { PrismaStorage } from './services/prismaStorage';
import { cultivationPolicyFromEnv } from './services/cultivationPolicy';
import { RedisSyncLock } from './services/redisLock';
function positiveInt(raw: string | undefined, fallback: number) {
  const value = Number(raw);
  return raw !== undefined && Number.isSafeInteger(value) && value > 0 ? value : fallback;
}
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
    operations: fromEnv(db, process.env),
    storage: new PrismaStorage(db),
    locks: new RedisSyncLock(redis),
    jwtSecret: secret,
    cultivation,
    requireGameRules: process.env.REQUIRE_GAME_RULES === '1',
    registerLimits: {
      // 生产默认开启；开发与 e2e 在 .env 里写 REGISTER_LIMITS_ENABLED=false。
      enabled: process.env.REGISTER_LIMITS_ENABLED !== 'false',
      devicePerLifetime: positiveInt(process.env.REGISTER_DEVICE_LIMIT, DEFAULT_REGISTER_LIMITS.devicePerLifetime),
      ipPerDay: positiveInt(process.env.REGISTER_IP_DAILY_LIMIT, DEFAULT_REGISTER_LIMITS.ipPerDay),
    },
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

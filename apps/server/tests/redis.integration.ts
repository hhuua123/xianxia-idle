import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { RedisSyncLock } from '../src/services/redisLock';

async function main() {
  if (!process.env.REDIS_TEST_URL)
    throw new Error('Set REDIS_TEST_URL to an isolated test Redis');
  const redis = new Redis(process.env.REDIS_TEST_URL, { maxRetriesPerRequest: 1 });
  const locks = new RedisSyncLock(redis, 1000);
  const user = `integration-${randomUUID()}`;
  const key = `lock:sync:${user}`;
  try {
    const first = await locks.acquire(user);
    assert.ok(first);
    assert.equal(await locks.acquire(user), null);
    assert.ok((await redis.pttl(key)) > 0);
    await locks.release(user, 'not-the-owner');
    assert.equal(await redis.get(key), first);
    // Force expiration without waiting for wall time; a new worker now owns the lease.
    await redis.pexpire(key, 0);
    const second = await locks.acquire(user);
    assert.ok(second);
    assert.notEqual(second, first);
    await locks.release(user, first);
    assert.equal(await redis.get(key), second);
    await locks.release(user, second);
    assert.equal(await redis.exists(key), 0);
    console.log('PASS Redis NX / TTL / stale owner / safe release');
  } finally {
    await redis.del(key);
    redis.disconnect();
  }
}
void main();

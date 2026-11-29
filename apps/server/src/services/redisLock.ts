import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import type { SyncLock } from './storage';
export class RedisSyncLock implements SyncLock {
  constructor(
    private redis: Redis,
    private ttlMs = 30000,
  ) {}
  async acquire(userId: string) {
    const token = randomUUID();
    return (await this.redis.set(
      `lock:sync:${userId}`,
      token,
      'PX',
      this.ttlMs,
      'NX',
    )) === 'OK'
      ? token
      : null;
  }
  async release(userId: string, token: string) {
    await this.redis.eval(
      "if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end",
      1,
      `lock:sync:${userId}`,
      token,
    );
  }
}

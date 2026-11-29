import { describe, expect, it } from 'vitest';
import {
  deterministicChance,
  deterministicUniform,
  hashSeedWithNonce,
} from '../engine/prng';

describe('确定性 PRNG（seed + nonce，严禁 Math.random）', () => {
  it('相同 (seed, nonce) 永远得到相同结果：服务端可精确复现重放', () => {
    for (const nonce of [0, 1, 7, 42, 999, 123456]) {
      expect(deterministicUniform(12345, nonce)).toBe(deterministicUniform(12345, nonce));
    }
  });

  it('不同 nonce 产生不同的随机流，前 1000 个值几乎无碰撞', () => {
    const seen = new Set<number>();
    for (let nonce = 0; nonce < 1000; nonce += 1) {
      seen.add(deterministicUniform(777, nonce));
    }
    expect(seen.size).toBeGreaterThanOrEqual(990);
  });

  it('不同 seed 对同一 nonce 产生不同结果', () => {
    const values = new Set<number>();
    for (let seed = 0; seed < 100; seed += 1) {
      values.add(deterministicUniform(seed, 42));
    }
    expect(values.size).toBeGreaterThanOrEqual(95);
  });

  it('输出始终落在 [0, 1) 区间', () => {
    for (let nonce = 0; nonce < 5000; nonce += 1) {
      const u = deterministicUniform(42, nonce);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
    }
  });

  it('大样本分布近似均匀（均值与十分桶均无偏）', () => {
    const N = 10000;
    let sum = 0;
    const buckets = new Array<number>(10).fill(0);
    for (let nonce = 0; nonce < N; nonce += 1) {
      const u = deterministicUniform(2024, nonce);
      sum += u;
      buckets[Math.floor(u * 10)] += 1;
    }
    expect(sum / N).toBeGreaterThan(0.45);
    expect(sum / N).toBeLessThan(0.55);
    for (const count of buckets) {
      expect(count).toBeGreaterThan(800);
      expect(count).toBeLessThan(1200);
    }
  });

  it('deterministicChance 边界：概率 0 恒失败，概率 1 恒成功', () => {
    for (let nonce = 0; nonce < 100; nonce += 1) {
      expect(deterministicChance(9, nonce, 0)).toBe(false);
      expect(deterministicChance(9, nonce, 1)).toBe(true);
    }
  });

  it('hashSeedWithNonce 返回 32 位无符号整数', () => {
    const samples: Array<[number, number]> = [
      [0, 0],
      [1, 2],
      [4294967295, 123456],
      [2024, 987654321],
    ];
    for (const [seed, nonce] of samples) {
      const h = hashSeedWithNonce(seed, nonce);
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(4294967295);
    }
  });
});

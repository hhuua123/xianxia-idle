import { describe, expect, it } from 'vitest';
import {
  RNG_PARAM_MAX,
  deterministicChance,
  deterministicUniform,
  hashSeedWithNonce,
  isValidRngParam,
} from '../engine/prng';

/** 32 位整数的置位数（汉明重量） */
function popcount(value: number): number {
  let count = 0;
  let bits = value >>> 0;
  while (bits !== 0) {
    count += bits & 1;
    bits >>>= 1;
  }
  return count;
}

describe('确定性 PRNG：重放一致性与取值范围', () => {
  it('相同 (seed, nonce) 永远得到相同结果：服务端可精确复现重放', () => {
    for (const nonce of [0, 1, 7, 42, 999, 123456]) {
      expect(deterministicUniform(12345, nonce)).toBe(deterministicUniform(12345, nonce));
      expect(hashSeedWithNonce(777, nonce)).toBe(hashSeedWithNonce(777, nonce));
    }
  });

  it('调用顺序与调用历史不影响输出（无状态纯函数）', () => {
    const forward = [deterministicUniform(2024, 0), deterministicUniform(2024, 1)];
    // 乱序、重复、交叉调用后重新求值，结果不变
    deterministicUniform(999, 5);
    expect(deterministicUniform(2024, 1)).toBe(forward[1]);
    expect(deterministicUniform(2024, 0)).toBe(forward[0]);
  });

  it('固定输入输出向量（黄金值回归：算法被无意改动时立即失败）', () => {
    expect(hashSeedWithNonce(42, 0)).toBe(3612297920);
    expect(hashSeedWithNonce(42, 1)).toBe(460393950);
    expect(hashSeedWithNonce(42, 2)).toBe(890452196);
    expect(hashSeedWithNonce(42, 3)).toBe(2913819625);
    expect(hashSeedWithNonce(0, 0)).toBe(3553795876);
    expect(hashSeedWithNonce(1, 1)).toBe(518083216);
    expect(hashSeedWithNonce(7, 7)).toBe(754927765);
    expect(hashSeedWithNonce(13, 13)).toBe(93078610);
    expect(hashSeedWithNonce(2024, 2024)).toBe(4174855709);

    expect(deterministicUniform(42, 0)).toBe(0.8410536497831345);
    expect(deterministicUniform(42, 1)).toBe(0.10719381971284747);
    expect(deterministicUniform(42, 2)).toBe(0.20732455793768167);
    expect(deterministicUniform(0, 0)).toBe(0.8274325812235475);
  });

  it('输出始终为 32 位无符号整数，uniform 落在 [0, 1)', () => {
    for (let nonce = 0; nonce < 5000; nonce += 1) {
      const h = hashSeedWithNonce(42, nonce);
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(RNG_PARAM_MAX);
      const u = deterministicUniform(42, nonce);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
    }
  });

  it('不同 nonce 产生不同随机流，前 1000 个值几乎无碰撞', () => {
    const seen = new Set<number>();
    for (let nonce = 0; nonce < 1000; nonce += 1) {
      seen.add(deterministicUniform(777, nonce));
    }
    expect(seen.size).toBeGreaterThanOrEqual(990);
  });

  it('deterministicChance 边界：概率 0 恒 false，概率 1 恒 true', () => {
    for (let nonce = 0; nonce < 100; nonce += 1) {
      expect(deterministicChance(9, nonce, 0)).toBe(false);
      expect(deterministicChance(9, nonce, 1)).toBe(true);
    }
  });
});

describe('确定性 PRNG：分布辅助检验（不构成安全设计依据）', () => {
  it('大样本分布近似均匀（均值与十分桶无偏）', () => {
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
});

describe('确定性 PRNG：已修复缺陷的回归锁定（审核问题 2）', () => {
  it('seed === nonce 不再恒为零（旧 XOR 方案平凡碰撞缺陷）', () => {
    const samples = [0, 1, 7, 13, 42, 2024, RNG_PARAM_MAX];
    for (const s of samples) {
      expect(hashSeedWithNonce(s, s)).not.toBe(0);
    }
    // 且不同 seed 的 (s, s) 输出互不相同
    const values = new Set(samples.map((s) => hashSeedWithNonce(s, s)));
    expect(values.size).toBe(samples.length);
  });

  it('输出不可分解为 f(seed) ⊕ g(nonce)（旧 XOR 方案可分离缺陷）', () => {
    // 若可分离，任意两 seed 对同一 nonce 对的异或差必然完全相同；
    // 新方案下该差值随 seed 雪崩变化。
    const pairs: Array<[number, number]> = [
      [0, 1],
      [2, 3],
      [4, 5],
      [10, 999],
      [123, 456],
    ];
    for (const [a, b] of pairs) {
      const diffSeed1 = (hashSeedWithNonce(1, a) ^ hashSeedWithNonce(1, b)) >>> 0;
      const diffSeed2 = (hashSeedWithNonce(2, a) ^ hashSeedWithNonce(2, b)) >>> 0;
      expect(diffSeed1).not.toBe(diffSeed2);
    }
  });

  it('avalanche：相邻 seed / 相邻 nonce 的输出位翻转接近半数', () => {
    // 置位差均值应接近 16（32 位的一半）；取 [14, 18] 为确定性采样界。
    let seedSum = 0;
    let nonceSum = 0;
    const N = 200;
    for (let i = 0; i < N; i += 1) {
      seedSum += popcount(hashSeedWithNonce(i, 7) ^ hashSeedWithNonce(i + 1, 7));
      nonceSum += popcount(hashSeedWithNonce(42, i) ^ hashSeedWithNonce(42, i + 1));
    }
    expect(seedSum / N).toBeGreaterThan(14);
    expect(seedSum / N).toBeLessThan(18);
    expect(nonceSum / N).toBeGreaterThan(14);
    expect(nonceSum / N).toBeLessThan(18);
  });
});

describe('isValidRngParam：随机参数合法性校验（审核问题 1）', () => {
  it('接受 [0, 2^32-1] 内的整数（零值合法，不得误伤）', () => {
    for (const value of [0, 1, 42, 999999, RNG_PARAM_MAX]) {
      expect(isValidRngParam(value)).toBe(true);
    }
  });

  it('拒绝非整数、负数、越界、非有限与非数值', () => {
    const bad: unknown[] = [
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      RNG_PARAM_MAX + 1,
      '42',
      null,
      undefined,
      {},
    ];
    for (const value of bad) {
      expect(isValidRngParam(value)).toBe(false);
    }
  });
});

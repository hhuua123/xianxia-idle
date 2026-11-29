import { describe, expect, it } from 'vitest';
import {
  RNG_KEY_PART_MAX,
  halfSipHash24,
  isValidAuthoritativeRoll,
  isValidRngKeyPart,
  keyedChance,
  keyedHash32,
  keyedUniform,
} from '../engine/prng';

/**
 * veorq/SipHash 官方测试向量（vectors_hsip32，CC0 公共领域）。
 * 密钥字节 00 01 02 ... 0f → k0 = 0x03020100, k1 = 0x07060504；
 * 输入为字节序列 00 01 02 ...（长度 0..63），输出 4 字节小端转 uint32。
 */
const OFFICIAL_KEY_LOW = 0x03020100;
const OFFICIAL_KEY_HIGH = 0x07060504;
const OFFICIAL_VECTORS: readonly number[] = [
  0x5b9f35a9, 0xb85a4727, 0x03a662fa, 0x04e7fe8a, 0x89466e2a, 0x69b6fac5,
  0x23fc6358, 0xc563cf8b, 0x8f84b8d0, 0x79e706f8, 0x3479b094, 0x50300808,
  0x2f87f057, 0xff63e677, 0x7cf8ffd6, 0x972bfe74, 0x84acb5d9, 0x5b6474c4,
  0x9b8d5b46, 0x87e3ef7b, 0x45104de3, 0xb3623f61, 0xfe67f370, 0xbdb8ade6,
  0x630c4027, 0x75787826, 0x5f7b564f, 0x69e6b03a, 0x004064b0, 0xb40f67ff,
  0x8b339e50, 0x1a9f585d, 0x1221e7fe, 0x59327533, 0x8c4f436a, 0x29b728fe,
  0xecc65ce7, 0x548d7e69, 0x0f8b6863, 0xb4620b65, 0x4018bcb6, 0x0545075d,
  0x2efd4224, 0x3a86b77b, 0x48d50577, 0xb10852d7, 0xc899d4b6, 0x2e209208,
  0xe32ce169, 0xe580b58d, 0xc6649736, 0x04026e01, 0xd4f3853b, 0xbe66dbfe,
  0x3a2a691e, 0xc08489c6, 0x40b9c5a5, 0x8ce8e99b, 0x4081bc7d, 0xc58e077c,
  0x736ce7d4, 0xb9cb8f42, 0x7a9983bd, 0x744aea59,
];

/** 置位数（汉明重量） */
function popcount(value: number): number {
  let count = 0;
  let bits = value >>> 0;
  while (bits !== 0) {
    count += bits & 1;
    bits >>>= 1;
  }
  return count;
}

describe('HalfSipHash-2-4：官方参考实现逐字节一致', () => {
  it('全部 64 条官方向量通过（密钥 000102...0f，输入 00 01 02 ...）', () => {
    for (let len = 0; len < OFFICIAL_VECTORS.length; len += 1) {
      const message = Array.from({ length: len }, (_, i) => i);
      const output = halfSipHash24(OFFICIAL_KEY_LOW, OFFICIAL_KEY_HIGH, message);
      expect(output, `官方向量 len=${len}`).toBe(OFFICIAL_VECTORS[len]);
    }
  });

  it('覆盖空输入、1–3 字节尾块、字对齐与长输入的边界组合', () => {
    // 0：空；1/2/3：尾块三档；4：单字对齐；7：一字+尾块；8：双字；63：15 字+尾块
    for (const len of [0, 1, 2, 3, 4, 7, 8, 63]) {
      const message = Array.from({ length: len }, (_, i) => i);
      expect(halfSipHash24(OFFICIAL_KEY_LOW, OFFICIAL_KEY_HIGH, message)).toBe(
        OFFICIAL_VECTORS[len],
      );
    }
  });

  it('非法密钥 / 非法 nonce / 非法字节序列直接抛错', () => {
    expect(() => halfSipHash24(-1, 0, [])).toThrow(/密钥/);
    expect(() => halfSipHash24(0, 1.5, [])).toThrow(/密钥/);
    expect(() => halfSipHash24(0, 0, [256])).toThrow(/字节/);
    expect(() => keyedHash32(0, 0, -1)).toThrow(/nonce/);
    expect(() => keyedHash32(0, 0, 0.5)).toThrow(/nonce/);
    expect(() => keyedHash32(0, 0, RNG_KEY_PART_MAX + 1)).toThrow(/nonce/);
  });
});

describe('keyedUniform：重放一致性与黄金值', () => {
  it('固定输入输出向量（黄金值回归：算法被无意改动时立即失败）', () => {
    // len=4 官方向量即 nonce=0x03020100 的 keyedHash32 输出，两条接口交叉一致
    expect(keyedHash32(OFFICIAL_KEY_LOW, OFFICIAL_KEY_HIGH, 0x03020100)).toBe(0x89466e2a);
    expect(keyedHash32(42, 4242, 0)).toBe(0x0e49ec5a);
    expect(keyedHash32(42, 4242, 1)).toBe(0xc12d3479);
    expect(keyedHash32(42, 4242, 2)).toBe(0x76a366b7);
    expect(keyedHash32(0, 0, 0)).toBe(0xcbd1e1fb);
    expect(keyedHash32(7, 13, 0)).toBe(0xff2c3392);
    expect(keyedHash32(7, 13, 1)).toBe(0xf6f483e5);

    expect(keyedUniform(42, 4242, 0)).toBe(0.05581547925248742);
    expect(keyedUniform(42, 4242, 1)).toBe(0.7545960231218487);
  });

  it('相同 (key, nonce) 永远得到相同结果：服务端可精确复现重放', () => {
    for (const nonce of [0, 1, 7, 42, 999, 123456]) {
      expect(keyedUniform(12345, 67890, nonce)).toBe(keyedUniform(12345, 67890, nonce));
      expect(keyedHash32(777, 888, nonce)).toBe(keyedHash32(777, 888, nonce));
    }
  });

  it('调用顺序与调用历史不影响输出（无状态纯函数）', () => {
    const forward = [keyedUniform(2024, 1, 0), keyedUniform(2024, 1, 1)];
    keyedUniform(999, 5, 5); // 交叉调用
    expect(keyedUniform(2024, 1, 1)).toBe(forward[1]);
    expect(keyedUniform(2024, 1, 0)).toBe(forward[0]);
  });

  it('输出为 uint32 / uniform 落在 [0, 1)', () => {
    for (let nonce = 0; nonce < 5000; nonce += 1) {
      const h = keyedHash32(42, 4242, nonce);
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(RNG_KEY_PART_MAX);
      const u = keyedUniform(42, 4242, nonce);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
    }
  });

  it('不同 nonce / 不同密钥产生不同的流', () => {
    const byNonce = new Set<number>();
    for (let nonce = 0; nonce < 1000; nonce += 1) {
      byNonce.add(keyedUniform(777, 888, nonce));
    }
    expect(byNonce.size).toBeGreaterThanOrEqual(990);

    const byKey = new Set<number>();
    for (let keyPart = 0; keyPart < 100; keyPart += 1) {
      byKey.add(keyedUniform(keyPart, 42, 7));
    }
    expect(byKey.size).toBeGreaterThanOrEqual(95);
  });

  it('keyedChance 边界：概率 0 恒 false，概率 1 恒 true', () => {
    for (let nonce = 0; nonce < 100; nonce += 1) {
      expect(keyedChance(9, 9, nonce, 0)).toBe(false);
      expect(keyedChance(9, 9, nonce, 1)).toBe(true);
    }
  });
});

describe('已修复缺陷的回归锁定（复审 R1：旧方案可由一次输出逆推种子）', () => {
  /**
   * 复审附录发布的旧方案逆推攻击：mix32 双射链可由一次完整输出 + nonce
   * 精确复原 32-bit 种子并预测全部后续输出。以下原样移植该攻击代码，
   * 并断言它对 HalfSipHash 输出完全失效：既无法复原密钥低半，
   * 也无法预测下一 nonce 的输出。
   */
  function inverseOdd32(a: number): number {
    let x = 1;
    for (let i = 0; i < 5; i += 1) x = Math.imul(x, 2 - Math.imul(a, x));
    return x >>> 0;
  }

  function unmix(v: number): number {
    let u = (v ^ (v >>> 16)) >>> 0;
    u = Math.imul(u, inverseOdd32(0xc2b2ae35));
    u = (u ^ (u >>> 13) ^ (u >>> 26)) >>> 0;
    u = Math.imul(u, inverseOdd32(0x85ebca6b));
    return (u ^ (u >>> 16)) >>> 0;
  }

  it('复审附录逆推攻击无法复原密钥、无法预测后续输出', () => {
    const golden = 0x9e3779b9;
    const samples: Array<[number, number, number]> = [
      [42, 4242, 0],
      [7, 13, 0],
      [0, 0, 0],
    ];
    for (const [keyLow, keyHigh, nonce] of samples) {
      const observed = keyedHash32(keyLow, keyHigh, nonce);
      const recovered =
        (unmix((unmix(observed) - Math.imul(1, golden)) >>> 0) - golden) >>> 0;
      // 攻击复原的“种子”不等于真实密钥低半
      expect(recovered).not.toBe(keyLow);
      // 用复原值预测下一 nonce 的输出必然失败
      const predicted = keyedHash32(recovered, keyHigh, nonce + 1);
      const actual = keyedHash32(keyLow, keyHigh, nonce + 1);
      expect(predicted).not.toBe(actual);
    }
  });

  it('avalanche：相邻密钥 / 相邻 nonce 的输出位翻转接近半数', () => {
    let keySum = 0;
    let nonceSum = 0;
    const N = 200;
    for (let i = 0; i < N; i += 1) {
      keySum += popcount(keyedHash32(i, 7, 3) ^ keyedHash32(i + 1, 7, 3));
      nonceSum += popcount(keyedHash32(42, 4242, i) ^ keyedHash32(42, 4242, i + 1));
    }
    expect(keySum / N).toBeGreaterThan(14);
    expect(keySum / N).toBeLessThan(18);
    expect(nonceSum / N).toBeGreaterThan(14);
    expect(nonceSum / N).toBeLessThan(18);
  });
});

describe('分布辅助检验（不构成安全设计依据，安全依据为 HalfSipHash PRF）', () => {
  it('大样本分布近似均匀（均值与十分桶无偏）', () => {
    const N = 10000;
    let sum = 0;
    const buckets = new Array<number>(10).fill(0);
    for (let nonce = 0; nonce < N; nonce += 1) {
      const u = keyedUniform(2024, 1024, nonce);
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

describe('随机参数合法性校验', () => {
  it('isValidRngKeyPart：接受 [0, 2^32-1] 整数（零值合法），拒绝其他', () => {
    for (const value of [0, 1, 42, RNG_KEY_PART_MAX]) {
      expect(isValidRngKeyPart(value)).toBe(true);
    }
    const bad: unknown[] = [
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      RNG_KEY_PART_MAX + 1,
      '42',
      null,
      undefined,
      {},
    ];
    for (const value of bad) {
      expect(isValidRngKeyPart(value)).toBe(false);
    }
  });

  it('isValidAuthoritativeRoll：接受有限 [0,1)，拒绝缺失边界与非法值', () => {
    for (const value of [0, 0.5, 0.9999999999999999]) {
      expect(isValidAuthoritativeRoll(value)).toBe(true);
    }
    const bad: unknown[] = [
      -0.0001,
      1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '0.5',
      null,
      undefined,
      {},
    ];
    for (const value of bad) {
      expect(isValidAuthoritativeRoll(value)).toBe(false);
    }
  });
});

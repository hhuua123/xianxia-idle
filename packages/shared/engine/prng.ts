/**
 * 确定性伪随机数生成器（Deterministic PRNG）。
 *
 * 服务端防作弊协议的核心：一切概率操作（渡劫、切石、炼丹、奇遇）
 * 均由「服务端私有种子 seed + 操作序号 nonce」完全决定，
 * 同一组合永远复现同一结果，用于客户端操作重放与审计。
 * 严禁在此调用 Math.random() 或读取任何运行时状态。
 */

/** splitmix32 风格的单值雪崩混淆（avalanche mixing） */
function mix32(value: number): number {
  let h = value >>> 0;
  h = (h + 0x9e3779b9) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** 将种子与操作序号混合为 32 位无符号整数（同一组合永远得到同一结果） */
export function hashSeedWithNonce(seed: number, nonce: number): number {
  return (mix32(seed) ^ mix32(nonce)) >>> 0;
}

/** 确定性均匀分布随机数，取值 [0, 1) */
export function deterministicUniform(seed: number, nonce: number): number {
  return hashSeedWithNonce(seed, nonce) / 4294967296;
}

/** 确定性概率判定：uniform < probability */
export function deterministicChance(seed: number, nonce: number, probability: number): boolean {
  return deterministicUniform(seed, nonce) < probability;
}

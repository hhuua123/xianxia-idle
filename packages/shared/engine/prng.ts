/**
 * 确定性随机基座（复审整改 R1 重写）。
 *
 * ## 权威随机契约 v2
 *
 * 高价值概率操作（大境界渡劫，及后续切石、炼丹、秘境遭遇）的随机来源
 * 只能在**服务端边界**产生，纯引擎只接收并校验结果值：
 *
 * - 引擎接口接收 `authoritativeRoll ∈ [0, 1)`，由同步服务生成并持久化于
 *   `action_logs` 供重放校验；**严禁采信客户端 payload 携带的任何随机值**。
 * - roll 的产生方式二选一（均为服务端行为）：
 *   a. CSPRNG 直接生成；
 *   b. 以服务端私有 64-bit 密钥 + 严格递增操作序号，经本模块
 *      `keyedUniform`（HalfSipHash-2-4）确定性派生，并将派生值落盘重放。
 *   方式 b 与 docs/architecture.md §4.4 的「私有种子 + 操作序号」协议一致。
 *
 * ## 为什么是 HalfSipHash-2-4
 *
 * 旧方案（mix32 双射链）被复审实证可由**一次完整输出 + nonce 精确逆推
 * 私有种子**（双射可逆），本模块整体替换为 HalfSipHash-2-4：
 * - Aumasson & Bernstein 2012 年发表的公开 keyed PRF（SipHash 家族的
 *   32-bit 变体），Linux 内核、Python、Rust 等以同类构造对抗哈希洪水；
 * - 64-bit 密钥空间：据 SipHash 设计文献（INDOCRYPT 2012）与后续公开
 *   密码分析，尚无优于穷举 64-bit 密钥的恢复方法发表——这是本工程
 *   依赖的**公开研究结论与安全假设**，而非无条件的安全断言；
 *   对比旧方案：32-bit 单输出即可完全复原种子；
 * - 本实现逐字节对齐 veorq/SipHash 官方参考 C 代码，并由全部 64 条
 *   官方测试向量锁定（见 tests/prng.test.ts）。
 *
 * ## 适用边界（如实声明）
 *
 * - HalfSipHash 是 PRF 而非理想 CSPRNG：穷举 2^s 个密钥的命中概率为
 *   2^(s-64)。该强度适配本游戏威胁模型（防玩家作弊，而非对抗
 *   资源充足的国家级攻击者）；若威胁模型升级，应改用服务端 CSPRNG
 *   直接生成 roll（契约已兼容，无需改引擎）。
 * - 引擎保持零 DOM / 零 Node 依赖、无 Math.random、无 Date.now，
 *   同一 (key, nonce) 在任何环境永远复现同一输出。
 */

/** 每半密钥为 uint32；两半组合的密钥空间为 2^64 */
export const RNG_KEY_PART_MAX = 4294967295;

/**
 * 校验 HalfSipHash 密钥分片 / nonce 合法性：
 * 必须为 [0, 2^32-1] 内的整数。
 */
export function isValidRngKeyPart(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= RNG_KEY_PART_MAX
  );
}

/**
 * 校验服务端权威随机值的合法性：
 * 必须为有限实数且落在 [0, 1)。渡劫路径缺失或非法一律拒绝受理，
 * 严禁静默回退（缺失回退零值 = 必定成功，属于防作弊红线）。
 */
export function isValidAuthoritativeRoll(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value < 1
  );
}

/** 32 位循环左移 */
function rotl32(x: number, b: number): number {
  return (((x << b) | (x >>> (32 - b))) >>> 0);
}

/**
 * HalfSipHash-2-4 单轮（逐行对齐官方 SIPROUND 宏）。
 * 返回新状态数组，保持纯函数风格。
 */
function sipRound(state: readonly [number, number, number, number]): [
  number,
  number,
  number,
  number,
] {
  let [v0, v1, v2, v3] = state;
  v0 = (v0 + v1) >>> 0;
  v1 = rotl32(v1, 5);
  v1 = (v1 ^ v0) >>> 0;
  v0 = rotl32(v0, 16);
  v2 = (v2 + v3) >>> 0;
  v3 = rotl32(v3, 8);
  v3 = (v3 ^ v2) >>> 0;
  v0 = (v0 + v3) >>> 0;
  v3 = rotl32(v3, 7);
  v3 = (v3 ^ v0) >>> 0;
  v2 = (v2 + v1) >>> 0;
  v1 = rotl32(v1, 13);
  v1 = (v1 ^ v2) >>> 0;
  v2 = rotl32(v2, 16);
  return [v0, v1, v2, v3];
}

/**
 * HalfSipHash-2-4-32：64-bit 密钥、32-bit 输出的 keyed PRF。
 * 逐字节移植自 veorq/SipHash 官方参考 C 实现（CC0 公共领域），
 * message 为 0..255 的字节序列（长度任意）。
 */
export function halfSipHash24(
  keyLow: number,
  keyHigh: number,
  message: readonly number[],
): number {
  if (!isValidRngKeyPart(keyLow) || !isValidRngKeyPart(keyHigh)) {
    throw new Error('[prng] HalfSipHash 密钥分片必须为 [0, 2^32-1] 内的整数');
  }
  let v0 = 0;
  let v1 = 0;
  let v2 = 0x6c796765;
  let v3 = 0x74656462;
  const k0 = keyLow >>> 0;
  const k1 = keyHigh >>> 0;

  v3 = (v3 ^ k1) >>> 0;
  v2 = (v2 ^ k0) >>> 0;
  v1 = (v1 ^ k1) >>> 0;
  v0 = (v0 ^ k0) >>> 0;

  let state: [number, number, number, number] = [v0, v1, v2, v3];

  const len = message.length;
  let offset = 0;
  for (; offset + 4 <= len; offset += 4) {
    const b0 = message[offset];
    const b1 = message[offset + 1];
    const b2 = message[offset + 2];
    const b3 = message[offset + 3];
    if (
      !Number.isInteger(b0) || b0 < 0 || b0 > 255 ||
      !Number.isInteger(b1) || b1 < 0 || b1 > 255 ||
      !Number.isInteger(b2) || b2 < 0 || b2 > 255 ||
      !Number.isInteger(b3) || b3 < 0 || b3 > 255
    ) {
      throw new Error('[prng] message 必须为 0..255 的字节序列');
    }
    const m = (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
    state = [state[0], state[1], state[2], (state[3] ^ m) >>> 0];
    state = sipRound(sipRound(state)); // cROUNDS = 2
    state = [(state[0] ^ m) >>> 0, state[1], state[2], state[3]];
  }

  // 末块：长度置于最高字节，剩余字节小端拼接（对齐官方 switch(left) 语义）
  const left = len - offset; // 0..3
  let b = (len << 24) >>> 0;
  if (left === 3) {
    const b2 = message[offset + 2];
    if (!Number.isInteger(b2) || b2 < 0 || b2 > 255) {
      throw new Error('[prng] message 必须为 0..255 的字节序列');
    }
    b = (b | (b2 << 16)) >>> 0;
  }
  if (left >= 2) {
    const b1 = message[offset + 1];
    if (!Number.isInteger(b1) || b1 < 0 || b1 > 255) {
      throw new Error('[prng] message 必须为 0..255 的字节序列');
    }
    b = (b | (b1 << 8)) >>> 0;
  }
  if (left >= 1) {
    const b0 = message[offset];
    if (!Number.isInteger(b0) || b0 < 0 || b0 > 255) {
      throw new Error('[prng] message 必须为 0..255 的字节序列');
    }
    b = (b | b0) >>> 0;
  }

  state = [state[0], state[1], state[2], (state[3] ^ b) >>> 0];
  state = sipRound(sipRound(state));
  state = [(state[0] ^ b) >>> 0, state[1], state[2], state[3]];
  state = [state[0], state[1], (state[2] ^ 0xff) >>> 0, state[3]]; // outlen = 4
  state = sipRound(sipRound(sipRound(sipRound(state)))); // dROUNDS = 4

  return (state[1] ^ state[3]) >>> 0;
}

/** nonce（uint32）以 4 字节小端作为消息 */
export function keyedHash32(keyLow: number, keyHigh: number, nonce: number): number {
  if (!isValidRngKeyPart(nonce)) {
    throw new Error('[prng] nonce 必须为 [0, 2^32-1] 内的整数');
  }
  return halfSipHash24(keyLow, keyHigh, [
    nonce & 0xff,
    (nonce >>> 8) & 0xff,
    (nonce >>> 16) & 0xff,
    (nonce >>> 24) & 0xff,
  ]);
}

/** 确定性均匀分布随机数，取值 [0, 1)；同一 (key, nonce) 永远复现同一输出 */
export function keyedUniform(keyLow: number, keyHigh: number, nonce: number): number {
  return keyedHash32(keyLow, keyHigh, nonce) / 4294967296;
}

/** 确定性概率判定：uniform < probability */
export function keyedChance(
  keyLow: number,
  keyHigh: number,
  nonce: number,
  probability: number,
): boolean {
  return keyedUniform(keyLow, keyHigh, nonce) < probability;
}

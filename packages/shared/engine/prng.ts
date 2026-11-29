/**
 * 确定性伪随机数（Deterministic PRNG）—— 服务端防作弊协议的随机结算基座。
 *
 * ## 权威随机契约
 *
 * - `seed`：服务端创建存档时生成的【私有】uint32 种子，仅存于服务端
 *   saves 表的 rng_seed 字段，不进入任何客户端可见状态。
 * - `nonce`：严格递增的操作序号（uint32），每个高价值操作消耗一个，
 *   随操作流水持久化；服务端重放校验时逐条复用同一 nonce。
 * - 重放一致性：任意 (seed, nonce) 组合在任何环境、任何调用顺序下
 *   求值结果完全相同，服务端据此重放 clientActions 并校验上报结果。
 * - 原始 roll 值（uint32 / uniform）永不下发客户端，客户端只见到
 *   由它推导的离散结果（渡劫成败、掉落档位）。
 *
 * ## 安全边界（如实声明，不以统计检验代替安全设计）
 *
 * 本模块是「确定性重放工具」而非密码学安全随机源：输出为 32 位混合值，
 * 单个输出熵上限 32 位，且混合链为双射（已知完整输出与 nonce 理论上可
 * 逆推种子）。防作弊的权威性来自三重约束——seed 私有、nonce 服务端管控、
 * 结果由服务端重放裁定——而非算法本身的计算强度。
 *
 * ## 已修复缺陷（由回归测试锁定）
 *
 * 旧方案 out = mix(seed) ⊕ mix(nonce) 是可分离映射：
 * 1. 已知任意一次输出即可在不推知 seed 的情况下还原整个 nonce 流
 *    （out(n) ⊕ out(m) ≡ mix(n) ⊕ mix(m)，与 seed 无关）；
 * 2. seed === nonce 时输出恒为零。
 *
 * 新方案将 nonce 以黄金比率步长【加法注入】seed 的一次雪崩态后再全量雪崩：
 * 输出无法分解为 f(seed) ⊕ g(nonce)，(seed, nonce) 亦无平凡碰撞对。
 *
 * ## Phase 4 强化路径（接口调整方案，本次不实现）
 *
 * 若需进一步抬高伪造门槛，将「生成随机值」上移至服务端：由 CSPRNG
 * 生成 roll ∈ [0,1) 写入操作流水，attemptRealmBreakthrough 等接口改为
 * 接收 { authoritativeRoll } 而非 { seed, nonce }。影响评估：
 * PlayerState 结构不变；客户端本就禁止本地预演概率结果，无行为损失；
 * 重放方式由「重算」变为「按流水核对」，action_logs 需增加 roll 列。
 */

/** uint32 上界：seed 与 nonce 的合法取值域均为 [0, RNG_PARAM_MAX] 的整数 */
export const RNG_PARAM_MAX = 4294967295;

/** 黄金比率常数（32 位） */
const GOLDEN = 0x9e3779b9;

/**
 * 校验随机参数合法性：必须为 [0, 2^32-1] 内的整数。
 * 渡劫等权威随机路径必须显式携带合法参数，缺失或非法一律拒绝受理，
 * 严禁静默回退到零值导致必定成功。
 */
export function isValidRngParam(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= RNG_PARAM_MAX
  );
}

/** splitmix32 终结器：单值全量雪崩（双射混淆） */
function mix32(value: number): number {
  let h = value >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * 将「私有种子 + 操作序号」混合为 32 位无符号整数。
 * 结构：seed 一次雪崩 → nonce 以黄金比率步长加法注入 → 二次全量雪崩。
 * 同一 (seed, nonce) 永远复现同一输出；输出不可分离、无平凡碰撞对。
 */
export function hashSeedWithNonce(seed: number, nonce: number): number {
  let h = ((seed >>> 0) + GOLDEN) >>> 0;
  h = mix32(h);
  h = (h + Math.imul((nonce >>> 0) + 1, GOLDEN)) >>> 0;
  h = mix32(h);
  return h >>> 0;
}

/** 确定性均匀分布随机数，取值 [0, 1) */
export function deterministicUniform(seed: number, nonce: number): number {
  return hashSeedWithNonce(seed, nonce) / 4294967296;
}

/** 确定性概率判定：uniform < probability */
export function deterministicChance(seed: number, nonce: number, probability: number): boolean {
  return deterministicUniform(seed, nonce) < probability;
}

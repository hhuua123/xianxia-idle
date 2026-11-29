# Phase 1 / Ticket 1.1 复审报告

## 最终结论：REQUEST_CHANGES

- 审核日期：2026-11-29（Asia/Singapore）。
- 审核分支：`feat/phase1-t1-core-engine`。
- 审核提交：`e5321a66183df6e0963f0482cc84c8ed2ce43385`。
- 整改对比基线：`40da8ff`；项目主线基线：`0412a3e`。
- 已通过 `git ls-remote` 核实审核时本地 HEAD 与远端同名分支一致。
- 依据：`AGENTS.md`、`docs/phase1-ticket1.1-review-fixes.md`、`docs/architecture.md`、`docs/GDD.md`、`docs/acceptance.md`。

**7 项整改中，4 项通过，3 项未完整修复。现有 96 个测试全部通过，但补充复验发现随机算法仍可逆、分批结算仍影响晋层，以及配置校验遗漏。暂不建议合并本 Ticket。**

本报告仅验收 Ticket 1.1 的七项整改，不代表 Phase 1 全部功能或生产防作弊验收。未修改业务代码、测试或配置，未提交、推送、合并。

## 一、逐项复验

| 编号 | 整改项 | 结论 | 实际核查结果 |
| --- | --- | --- | --- |
| 1 | 缺失随机参数时拒绝渡劫 | PASS | `breakthrough.ts:186–198` 校验缺失及非法参数，已移除默认零值。省略参数实测返回 `missing_rng_params`；凡人直通仍支持省略。相关测试覆盖缺 seed、缺 nonce、非整数、负数、非有限值、越界与合法零值。 |
| 2 | 修复可预测随机混合算法 | REQUEST_CHANGES | 已消除旧 XOR 结构及相同 seed/nonce 恒零问题，并补充固定向量；但新混合链仍可由一次完整输出和 nonce 直接逆推 seed，再计算后续输出，见 R1。把强化方案写成 Phase 4 注释不等于完成当前整改。 |
| 3 | 精确满层及分批结算一致性 | REQUEST_CHANGES | 单次 1440 秒复现已修复，相对时间分段也已落地；但每个 tick 单独舍入丢失余量，288 次 5 秒仍未晋层，与一次 1440 秒不同，见 R2。 |
| 4 | 每阶段层数移入 JSON | PASS | 六个境界均有 `layersPerPeriod`，tick 与破境判断读取当前境界配置；测试验证锻体/练气/筑基 30 层、金丹/元婴 50 层。 |
| 5 | 关键断言不可跳过及输入不变性 | PASS | `expectTribulationDetail` 无条件断言类型，错误时抛错；增加深冻结输入，分别覆盖中阶段成功、凡人直通、渡劫成功/失败、服丹成功及拒绝路径。原有断言结构问题已修复；本次新发现的回归仍须补测。 |
| 6 | 非有限时间参数 | PASS | `tickEngine.ts:59–63` 在计算前拒绝 `NaN`、`Infinity`、`-Infinity`，补充调用均验证抛错；有限负数仍归零，正常超长时间仍封顶。 |
| 7 | 配置校验与深只读/冻结 | REQUEST_CHANGES | 已增加 unknown 收窄、范围/引用校验、只读字段和深冻结，相关测试通过；但多节点环导致遍历不终止，缺失锻体渡劫配置仍被接受，见 R3、R4。 |

## 二、实际运行的检查

### 仓库检查

```bash
pnpm typecheck
pnpm test
```

运行结果：

- `typecheck`：shared、web、server 三个包全部通过。
- Vitest：4 个文件、96 个测试全部通过。
  - `realmsConfig.test.ts`：28 个。
  - `tickEngine.test.ts`：21 个。
  - `breakthrough.test.ts`：35 个。
  - `prng.test.ts`：12 个。
- 静态检查未发现引擎实际调用 `Math.random()`、`Date.now()`，未发现 DOM/Node 依赖或生产代码滥用 `any`。注释中提及这些词不算违规调用。
- `worldLayer`、`reincarnationCount`、`version`、`CombatRuleHook` 保留。
- 现有测试继续覆盖 72h→24h/12 年、阶段停步、失败加成最高 +30%、渡劫成功重置、延寿丹同境界与次数限制。

### 补充运行时复验

通过 server 包现有 `tsx` 执行只读验证脚本，直接调用当前共享引擎；未将临时验证改写为仓库测试。

| 检查 | 结果 |
| --- | --- |
| 满修为渡劫省略 options | 返回 `missing_rng_params`，符合预期。 |
| `NaN`、正负无穷时间 | 全部拒绝，符合预期。 |
| 一次 1440 秒 | 练气第 2 层、修为 0。 |
| 同一初态累计 288 次 5 秒 | 练气第 1 层、修为 `19.999999872`，不符合预期。 |
| PRNG 一次输出逆推 | 由输出 `3612297920` 和 nonce 0 恢复 seed 42，预测 nonce 1 输出 `460393950`，与实际完全一致。 |
| 删除锻体 `tribulation` 字段 | `validateRealmsFile` 和 `validatePillsFile` 均接受，渡劫配置被转换为 null。 |
| 将练气 `nextRealmId` 改为 body | 形成 body→qi→body 环；验证器未拒绝，审查脚本在第 101 次查找时主动中止，见 R3 的验证边界说明。 |

## 三、阻断问题与修改要求

### R1 [P1] 随机算法仍可由一次输出恢复私有种子

- 对应原整改项：2。
- 位置：`packages/shared/engine/prng.ts:62–82`，重点为 `hashSeedWithNonce` 第 77–82 行。
- 新算法由可逆的右移异或、奇数乘法、加法组成；将 XOR 改为加法并在末尾增加混淆，没有消除单输出可预测后续序列的问题。
- 复验：`hashSeedWithNonce(42, 0) = 3612297920`。仅使用该输出、nonce 0 和公开算法常数即可反推出 42，再计算出下一输出 `460393950`，与真实值一致。
- 当前源码注释已承认双射可逆，同时声明 roll 不下发。隐藏 roll 是后续集成约束，不能作为本次算法缺陷已修复的依据。当前没有概率业务 API，本报告不声称已验证客户端可实施攻击。

修改要求：

1. 完成本次要求的随机接口或算法修复，不再以“不可分离”替代不可预测性，也不要仅调整常数或再叠加普通混淆。
2. 可以将权威随机生成明确放在服务端边界，纯引擎接收并校验权威随机值；明确该值只能由服务端产生并持久化用于重放，不能取自客户端操作 payload。此方案不要求本 Ticket 实现完整同步服务。
3. 若继续由私有种子确定性派生，选择有明确安全依据的方案及足够的密钥空间，继续满足共享引擎零 DOM/Node 依赖的约束。
4. 保留缺失/非法随机输入拒绝、固定向量和重放测试，并更新随机契约及适用边界说明。普通分布、雪崩或 XOR 差异测试不能证明预测漏洞已修复。

### R2 [P2] 每 tick 舍入导致同样时长产生不同晋层结果

- 对应原整改项：3。
- 位置：`packages/shared/engine/tickEngine.ts:97–118`；`packages/shared/engine/precision.ts:15–16`。
- 初态：16 岁、练气前期第 1 层、修为 0、寿元基础值 130、无伤。
- 一次结算 1440 秒：第 2 层，修为 0。
- 同一初态分 288 次结算 5 秒：第 1 层，修为 `19.999999872`。
- 原因：每次收益先舍入到 1e-9，舍入余量未保留，随后状态再舍入。误差累计后改变离散的晋层结果；不能仅把数值断言放宽到 `toBeCloseTo(..., 7)` 就认为一致性通过。

修改要求：

1. 使用能保留累计余量的统一数值/时间表示，例如有明确单位的累计时间或定点余数方案，避免每 tick 丢弃收益余量。
2. 自动晋层、满层判定、手动破境使用同一精度契约；不要通过扩大 epsilon 掩盖累计误差。
3. 增加 `288 × 5s` 与 `1440s` 的回归，严格比较 layer、periodIndex 和破境可用状态；覆盖其他不等长分批、恰好跨阶段满修为、重伤/衰朽边界。
4. 不要求超过单次离线上限的任意分批与超长整批相同；一致性验证需明确累计时长和封顶语义。

### R3 [P2] 境界链校验遇到多节点环无法终止

- 对应原整改项：7。
- 位置：`packages/shared/engine/config.ts:322–330`。
- 复现：克隆合法配置，仅将 qi 的 `nextRealmId` 改成 `body`。各字段合法、不是自引用，但链变为 mortal→body→qi→body→qi…。
- `while (cursor !== undefined)` 内没有 visited 集合或遍历次数上限，且检查位于循环之后，永远无法到达错误分支。
- 配置在模块导入时校验，若这样的配置进入仓库，会阻塞共享包加载，并持续增长 `chain` 数组。
- 验证边界：为避免真实死循环耗尽资源，审查脚本在独立 tsx 进程内给 `Array.prototype.find` 临时加了 100 次上限；第 101 次由审查保护抛错，而不是校验器主动拒绝。脚本随后恢复原方法，仓库代码未改动。

修改要求：

1. 遍历前或遍历中维护已访问 ID，重复访问立即抛出明确的环错误；可辅以境界数量上限。
2. 校验终点确为元婴及所需链路完整性，不依赖循环结束后才检查是否成环。
3. 补充双节点环、长环、回到起点、链路中断等测试。不要直接把未修复的无限循环写成普通同步测试导致 Vitest 挂死。

### R4 [P2] 缺失必需渡劫配置被默认为免渡劫

- 对应原整改项：7。
- 位置：`packages/shared/engine/config.ts:292–310`；下游行为见 `packages/shared/engine/breakthrough.ts:59–61`。
- 复现：从真实配置副本删除 `realms[1].tribulation`（锻体）。`validateRealmsFile` 将缺失值当 null，`validatePillsFile` 也通过，因为当前没有目标为练气的破境丹要求其前驱渡劫。
- 下游使用 `tribulation === null` 选择 `realm-instant`，因此配置误删会把锻体→练气从概率渡劫变成必定成功的直通，而不是尽早报错。

修改要求：

1. 区分必需字段缺失与显式 null。
2. 按当前契约明确：凡人直通与版本终点可为 null；锻体、练气、筑基、金丹必须有合法渡劫配置。
3. 如希望免渡劫行为本身数据驱动，定义显式突破模式并校验模式与配置一致，不要把缺失配置当作业务模式。
4. 补测缺字段、非法 null、合法凡人直通及合法终点，确保错误配置在包加载前置校验中被拒绝。

## 四、下一轮交付清单

- 修复 R1–R4，分别对应尚未通过的第 2、3、7 项。
- 保持第 1、4、5、6 项及已通过业务规则不回退。
- 为本报告反例添加能在错误实现上失败的回归测试；不得仅改断言精度、更新随机黄金值或删除用例。
- 重新运行 `pnpm typecheck` 和 `pnpm test`，提供实际结果。
- 提供随机方案说明、精度契约以及配置错误处理说明，标明修改文件和测试。
- 不自行合并或发布，提交后再次申请复审。

## 附录：PRNG 逆推复验核心代码

在能导入 `@xianxia/shared` 的现有 tsx 环境运行。该代码仅演示当前算法的可逆性，不涉及线上访问。

```ts
import { hashSeedWithNonce } from '@xianxia/shared';

function inverseOdd32(a: number): number {
  let x = 1;
  for (let i = 0; i < 5; i++) x = Math.imul(x, 2 - Math.imul(a, x));
  return x >>> 0;
}

function unmix(v: number): number {
  v = (v ^ (v >>> 16)) >>> 0;
  v = Math.imul(v, inverseOdd32(0xc2b2ae35));
  v = (v ^ (v >>> 13) ^ (v >>> 26)) >>> 0;
  v = Math.imul(v, inverseOdd32(0x85ebca6b));
  return (v ^ (v >>> 16)) >>> 0;
}

const observed = 3612297920; // 已知 nonce 0 对应的一次输出
const golden = 0x9e3779b9;
const recovered = (unmix((unmix(observed) - Math.imul(1, golden)) >>> 0) - golden) >>> 0;
console.log(recovered); // 42
console.log(hashSeedWithNonce(recovered, 1)); // 460393950
```

# Phase 1 / Ticket 1.1 再次复审报告

## 最终结论：REQUEST_CHANGES

- 审核日期：2026-11-29（Asia/Singapore）。
- 分支：`feat/phase1-t1-core-engine`。
- 审核提交：`8c1dbed34bd43b5779c5725e301b78214f1da503`。
- 本轮对比基线：`e5321a66183df6e0963f0482cc84c8ed2ce43385`。
- 已通过 `git ls-remote` 核实本地 HEAD 与远端同名分支一致。
- 审核依据：`AGENTS.md`、上一轮报告 `docs/phase1-ticket1.1-re-review-e5321a6.md`、原整改清单及项目架构、GDD、验收规范。

**R1、R3、R4 通过；R2 部分修复但仍不通过。类型检查和现有 119 个测试全部通过，补充验证发现小数秒分批结算仍会丢弃余量，并改变破境资格。**

本轮仅审核 R1–R4 及相关回归，不代表完整 Phase 1、生产随机服务或部署验收。未修改业务代码、配置或测试，未提交、推送、合并。

## 一、逐项结论

| 问题 | 结论 | 证据与边界 |
| --- | --- | --- |
| R1：随机算法可由一次输出恢复种子 | PASS（本 Ticket 范围） | 旧可逆 mix32 链已删除。渡劫改为显式接收 `authoritativeRoll`，校验有限值和 `[0,1)`，缺失/非法值拒绝，凡人直通仍可省略；来源契约明确只能由服务端产生及持久化，不能采信客户端 payload。新增 HalfSipHash 实现及测试，独立核对上游 64 条向量全部一致。此结论不等于未来服务端接入已完成安全验收。 |
| R2：分批结算影响晋层与破境 | REQUEST_CHANGES | 已改为整数 `cultivationMicro`；原 `288 × 5s` 与 `1440s` 反例通过，多个整数秒分批测试通过。但接口仍接受任意有限实数秒，每次 `Math.round` 仍会丢失小数秒收益余量，60 次 `1/60s` 与 1 秒整批得到不同破境状态。详见唯一阻断项 R2-续。 |
| R3：环形境界链校验不终止 | PASS | `config.ts:373–395` 增加 visited 集合和步数上限，补充双节点环、长环、回到起点及链路中断测试。直接调用原 body→qi→body 反例立即抛出“在 body 处成环”，本轮无需审查保护或超时中止。 |
| R4：缺失渡劫配置变成免渡劫 | PASS | `config.ts:296–370` 检查必需字段及突破模式：中部境界必须存在渡劫对象，凡人和终点要求相应 null。原“删除锻体 tribulation”反例立即抛出字段缺失；测试覆盖显式 null、缺字段、凡人非法渡劫及合法终点。 |

## 二、实际执行的验证

### 1. 类型检查与仓库测试

```bash
pnpm typecheck
pnpm test
```

- shared、web、server 三个包的类型检查全部通过。
- Vitest：4 个测试文件、119 个测试全部通过。
  - 配置：45 个。
  - 破境：36 个。
  - 时间引擎：24 个。
  - 随机：14 个。
- 测试继续覆盖 72h→24h/12 年、阶段停步、保底最高 +30%、成功重置、延寿丹品阶及次数、冻结输入不变性。
- 缺失随机值、`NaN`、正无穷、负值和 1 均补充调用验证拒绝。
- 静态检查未发现实际调用 `Math.random()`、`Date.now()`，未发现引擎引入 DOM/Node 依赖或生产代码滥用 `any`。类型扩展字段及 `CombatRuleHook` 保留。

### 2. 独立核对随机测试向量

从 [veorq/SipHash 上游 vectors.h](https://raw.githubusercontent.com/veorq/SipHash/master/vectors.h) 读取 `vectors_hsip32[64][4]`，按小端转换为 uint32，与本地 `packages/shared/tests/prng.test.ts` 的全部 64 个常量逐一比较：

```text
upstream_vectors: 64
local_vectors: 64
all_match: true
```

本地测试进一步验证这 64 个向量与实际函数输出一致。向量一致性证明参考输出符合，不单独构成完整密码学安全或未来服务端集成的证明。

### 3. 补充运行时复验结果

通过现有 server 包的 tsx 环境直接导入当前共享包，未修改仓库测试。

| 验证 | 结果 |
| --- | --- |
| 原整数秒反例：288 次 5 秒与一次 1440 秒 | 均得到练气前期第 2 层、微修为 0。 |
| 删除锻体 tribulation | 抛出 `realms[1].tribulation 字段缺失`。 |
| qi.nextRealmId 改为 body | 抛出 `nextRealmId 链在 body 处成环`。 |
| 满修为渡劫省略 roll | 返回 `missing_rng_params`。 |
| roll 为 NaN / Infinity / -1 / 1 | 均返回 `invalid_rng_params`。 |
| 满层前差 800 微修为，一次结算 1 秒 | 微修为 1152000，可手动破境。 |
| 同一初态分 60 次结算 1/60 秒 | 微修为 1151980，不可破境。 |

## 三、阻断项：R2-续 [P2] 小数秒分批仍丢弃收益余量

### 位置

- `packages/shared/engine/tickEngine.ts:58–65`：入参仅校验有限值，公开契约为有限实数，没有整数秒限制。
- `packages/shared/engine/tickEngine.ts:99–102`：每次分段收益仍直接 `Math.round(gainPerSecondMicro * (to - from))`，未保存不足一微修为的余量。
- `packages/shared/engine/precision.ts:7–25`：精度说明仅论证整数秒情形，无法覆盖接口实际接受的小数秒输入。

### 复现与影响

初始状态：16 岁、练气前期第 10 层、无伤、基础寿元 130，当前微修为为 `1152000 - 800`。

练气每秒收益为 800 微修为：

- 一次 1 秒：获得 800，达到 1152000，`getBreakthroughStatus` 返回 `{ ready: true, kind: 'mid-stage' }`。
- 60 次 `1/60` 秒：每次 `800/60` 被舍入成 13，累计只获得 780，最终 1151980，返回 `{ ready: false, kind: 'none', reason: 'cultivation_not_full' }`。

这是离散业务状态的差异，而不只是显示小数不同。当前接口允许前端本地推演传入小数秒；相同总时长可因调用频率不同而得到不同收益。更细粒度输入还可能被逐次舍入为零或放大。现有新增用例全部依赖整数秒，未覆盖这条路径。

### 修复要求

1. 明确并实现可执行的时间精度契约：不要在文档声称接受实数秒、实现却只在整数秒下保证一致性。
2. 若继续支持小数秒，应保留尚未入账的时间/收益余量，或基于累计时间计算增量，避免每次调用独立舍入丢失余量。边界事件也必须遵守同一契约。
3. 若决定仅允许离散整数时间单位，必须在引擎入口明确拒绝不支持的输入，并明确调用方如何累计不足一单位的时间；不能仅对每次输入截断、四舍五入或静默丢弃。调整调用契约时记录影响。
4. 增加以下回归：60 次 `1/60s` 对一次 `1s`、不等长小数秒分批、自动晋层边界、手动破境边界，以及重伤/衰朽分段。根据最终接口契约断言结果一致，或断言不支持的输入被明确拒绝。
5. 严格比较 layer、periodIndex、cultivationMicro 和 `getBreakthroughStatus`，不能放宽近似断言来掩盖晋层/破境差异。

### 可直接复现的代码

在现有 server 包 tsx 环境中运行：

```ts
import {
  createInitialPlayerState,
  applyTimeTick,
  expPerLayerMicro,
  getRealmConfig,
  getBreakthroughStatus,
} from '@xianxia/shared';

const cap = expPerLayerMicro(getRealmConfig('qi'));
const initial = {
  ...createInitialPlayerState(),
  realm: {
    realmId: 'qi' as const,
    periodIndex: 0,
    layer: 10,
    cultivationMicro: cap - 800,
  },
  lifespan: { base: 130, bonusYears: 0 },
};

const whole = applyTimeTick(initial, 1).nextState;
let split = initial;
for (let i = 0; i < 60; i++) {
  split = applyTimeTick(split, 1 / 60).nextState;
}

console.log(whole.realm, getBreakthroughStatus(whole));
console.log(split.realm, getBreakthroughStatus(split));
```

## 四、非阻断说明与后续接入边界

- R1 已按上一轮允许的“服务端产生随机值、纯引擎消费”方案整改。未来同步服务必须保证 roll 来源和操作流水持久化，不得直接转发客户端 roll。当前没有该业务 API，本轮不把尚未实施的集成当作已验证完成。
- `prng.ts:24–32` 关于“任意有限个输出不存在优于 2^64 的恢复方法”“强度绰绰有余”的表述过于绝对，建议改为有出处的安全假设与适用限制；本轮不以这些注释作为通过依据。
- 修为字段从 `cultivation` 变为 `cultivationMicro`，相关工厂、引擎、测试已同步，三个包类型检查通过。当前范围未发现已落地的持久化存档消费者；未来导入旧格式数据时需要显式转换，不能把旧单位直接当微修为。

## 五、下一轮交付

本轮只剩 R2-续 阻断。修复并补充测试，保留已通过的 R1、R3、R4 以及此前七项整改成果；重新运行 `pnpm typecheck`、`pnpm test` 后申请复审。不要仅更新注释、扩大舍入容差或删除反例。不要自行合并或发布。

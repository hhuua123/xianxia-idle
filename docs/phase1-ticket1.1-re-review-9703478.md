# Phase 1 / Ticket 1.1 复审：整数秒契约与调用方累计器

## 最终结论：REQUEST_CHANGES

- 日期：2026-11-29（Asia/Singapore）。
- 分支：`feat/phase1-t1-core-engine`。
- 审核提交：`9703478f1605241e257d112cb6329b64bcb12c26`。
- 对比基线：`8c1dbed34bd43b5779c5725e301b78214f1da503`。
- 本地 HEAD 与远端同名分支已通过 `git ls-remote` 核实一致。
- 依据：项目 `AGENTS.md`、上一轮 `docs/phase1-ticket1.1-re-review-8c1dbed.md` 的 R2-续，以及项目时间、离线和破境规则。

整数秒引擎契约已经落实，原小数秒逐 tick 修为舍入路径已封闭。现有类型检查和 129 个测试全部通过；但新配套累计器仍存在整秒边界误判，R2 尚未完全关闭。仅剩下述一项 P2 阻断。

本轮未修改业务代码、测试或配置，未提交、推送或合并；其他协作者未跟踪的文件保持不动。

## 一、验证结果

执行命令：

```bash
pnpm typecheck
pnpm test
```

- shared、web、server 三个包类型检查全部通过。
- Vitest：4 个文件、129 个测试全部通过。
  - `realmsConfig.test.ts`：45 个。
  - `breakthrough.test.ts`：36 个。
  - `tickEngine.test.ts`：34 个。
  - `prng.test.ts`：14 个。

| 项目 | 结果 |
| --- | --- |
| 直接向 applyTimeTick 传入小数秒 | 明确拒绝，补充验证 0.1、1/60 均抛错。 |
| NaN / Infinity | 明确拒绝，未回退。 |
| 60 次 1/60 秒经累计器结算 | 实测入账 1 秒，pending 为约 1.33e-15 秒，达到预期破境状态。 |
| 64 次 1/64 秒经累计器结算 | 实测入账 1 秒、余量 0，达到预期破境状态。 |
| 100 次 0.01 秒经累计器结算 | 实测入账 1 秒、仅剩浮点尘埃，达到预期破境状态。 |
| 10 次 0.1 秒经累计器结算 | **失败：入账 0 秒、余量 0.9999999999999999，尚不可破境。** |
| 原 288×5s 与 1440s 整批 | 仓库严格回归测试通过。 |
| 重伤、衰朽、72h 离线封顶、晋层及阶段停步 | 相关测试通过。 |
| R1、R3、R4 | 本轮未修改已通过的关键实现；随机接口/向量、配置防环、必需渡劫配置相关回归全部通过，保持上一轮结论。 |

通过整数秒接口拒绝不支持的小数输入，是上一轮允许的整改方案。本轮问题在其配套累计器，不能靠“引擎已拒绝小数”解释为完成整个调用链整改。

## 二、唯一阻断项：R2-累计器 [P2]

### 文件与位置

- `packages/shared/engine/tickEngine.ts:190–202`。
- 具体逻辑：第 200 行直接浮点加法，第 201 行对结果 `Math.floor`。
- 回归测试文件：`packages/shared/tests/tickEngine.test.ts` 中的调用方累计器和整数秒契约测试。

### 原因与复现

`accumulateWholeSeconds` 用一个普通浮点数保存余量，连续十次加 0.1 后得到 `0.9999999999999999`，随后 floor 为 0。单次传入 1 则立即入账 1 秒。

使用相同有效初态：16 岁、练气前期第 10 层、无伤、基础寿元 130，距离满修为还差 800 微修为（1 秒收益）：

| 调用方式 | 已入账秒数 | 余量 | 最终微修为 | 破境状态 |
| --- | --- | --- | --- | --- |
| 一次 1 秒 | 1 | 0 | 1152000 | ready=true，mid-stage |
| 10 次 0.1 秒，按累计器示例调用引擎 | 0 | 0.9999999999999999 | 1151200 | ready=false，cultivation_not_full |

影响是本应在同一整秒边界生效的修为与破境资格受分批方式影响。**本轮没有证据表明余量永久丢失**：它仍在 pending 中，下次增量可触发入账；准确的问题是整秒入账被延迟，离散业务状态不同。

现有测试选用二进制精确的 1/64、0.5、0.25 验证严格结果；1/60 测试仅近似验证总时间守恒。它们无法证明常见十进制分批在整秒边界也能正确入账。

### 修改方式

建议优先采用有明确单位的整数时间源，避免在调用方不断相加二进制浮点秒：

1. 定义调用方支持的时间单位和精度，例如整数毫秒或微秒，以及合法安全整数范围。
2. 基于同一时间源的累计时间或绝对时间戳计算已到达的整秒数，再减去已经入账的秒数；不足一秒的部分继续保留。不要分别把每帧 delta 转换后四舍五入，重新制造累计漂移。
3. 如果保留当前实数秒累计器接口，需要实现并说明补偿求和/余量表示及整秒边界归一化规则，保证其实际支持的输入域。不要仅换一个恰好通过的分批样例，也不要用过大的固定 epsilon 提前发放真实不足的时间。
4. 同步修订 `WholeSecondsSplit`、示例、导出类型和精度契约。接口调整本身可以接受，但必须给调用方可执行、不会丢弃余量的使用方式。
5. 保持引擎整数秒校验、24 小时封顶和既有业务规则不回退。

### 必须补充的测试

- 10 次 0.1 秒对应的输入表示，与一次 1 秒，在累计器到引擎的完整路径上严格比较入账秒数、修为和破境状态。
- 非等长十进制分批，例如 0.1+0.2+0.7 秒，与一次 1 秒。
- 真实略小于 1 秒不能提前入账；超过 1 秒的合法余量必须保留。
- 连续多个整秒边界，累计入账与余量保持一致，不只测试第一个边界。
- 自动晋层、手动破境、重伤/衰朽边界的完整调用路径回归。

若改成整数时间单位，以上测试应使用精确等价的整数输入，并明确拒绝不支持的输入，不能将错误结果写成预期。关键业务状态必须严格断言，不能只断言 `whole + pending` 与总时间近似相等。

### 本轮实际复现核心代码

在现有 server 包的 tsx 环境执行，直接导入当前共享包：

```ts
import {
  createInitialPlayerState,
  applyTimeTick,
  accumulateWholeSeconds,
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

let pending = 0;
let total = 0;
let state = initial;
for (let i = 0; i < 10; i++) {
  const result = accumulateWholeSeconds(pending, 0.1);
  pending = result.pendingSeconds;
  total += result.wholeSeconds;
  if (result.wholeSeconds > 0) {
    state = applyTimeTick(state, result.wholeSeconds).nextState;
  }
}
const whole = applyTimeTick(initial, 1).nextState;
console.log(total, pending, state.realm, getBreakthroughStatus(state));
console.log(whole.realm, getBreakthroughStatus(whole));
```

## 三、非阻断测试质量建议

新增的“差 3600 秒满层”用例用 `QI_EXP_MICRO - 800 * 3600` 构造了负修为初态（1152000 - 2880000 = -1728000），且 1800+1800 并非不等长分批。建议改为合法非负初态及真实不等长分批，例如差 1000 秒、400+600 秒，并严格校验阶段边界。该建议不另计阻断项。

## 四、下一步

修复累计器整秒边界并补充完整路径回归，重新运行 `pnpm typecheck`、`pnpm test` 后申请复审。本轮不要求扩展新功能或重新设计已通过的随机与配置模块；不要自行合并或发布。

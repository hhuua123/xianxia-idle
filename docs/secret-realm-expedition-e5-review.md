# 三段开荒 E5 补齐与 E1–E4 开发复查

日期：2026-12-06。性质：本执行会话的开发自测与代码复查，不是独立最终 PASS。

## 现场与范围

- 分支：`codex/monster-drop-icons`，未切分支、未合并 main、未推送、未部署。
- E1–E4 复查基线：`b62f0ba51a6ee0434392eac81a58de29d457aaf6`。
- 接手 HEAD：`237b4b4fa8adf02249d8520438324cbbc36c025c`。
- Claude 来源：E1 `87f95c7`、E2 `53327ca`、E3 `95e3bf3`、E4 `237b4b4`。
- 接手时已有七个未提交文件：`.claude/launch.json`、`apps/server/tests/browserServer.ts`、四个浏览器测试 `battleNumbers/gongfaArena/onlineSync/serverSwitch.spec.ts`、`docs/一些设计的随笔/灵根和洞府设计V2.md`。保留它们；提交仅含本轮改动。`browserServer.ts` 仅新增专用 E5 账号，原有渡劫夹具修改不纳入本轮提交。
- 用户日常 `localhost:5190` 存档未读取、未修改。浏览器验证使用隔离的 5184/3184 和测试账号。

## 本轮新增验证

| 层 | 文件 | 验证内容 |
| --- | --- | --- |
| shared | `packages/shared/tests/expeditionRegression.test.ts` | 跨日与 JSON 重载保持残血/零灵力/待决链/已领宝箱；满包时扣费与链奖励原子回滚，腾位后只领一次；换装后按比例开战 |
| server | `apps/server/tests/expeditionHttp.test.ts` | Fastify 实际监听随机端口，以 fetch 走真实认证与 HTTP；从0到50，每步精力/次数/落库；15/30精英、50Boss；三节链；宝箱防重领；重复请求无重复消费；非法整批回滚；回城保留资产 |
| Web | `apps/web/e2e/mapExplore.spec.ts` | 新增375/1280连续50步，三节链、三宝箱、阶段刷新、日限拦截、模拟跨日后扫荡；过程不赋进度、不补精力 |
| Web在线 | `apps/web/e2e/expeditionOnline.spec.ts` | 独立云端账号，从49步守关实际提交HTTP，旅行与守关一起重放；服务端战报、扣精力、领奖、刷新不重复 |

全流程使用显式元婴强角色测试夹具，验证流程和事务，不据此声称推荐境界开荒难度达标。在线夹具使用内存持久层；未验证真实 PostgreSQL/Redis 部署。本轮未改事务、锁或存储实现。

## 实际命令与结果

工作目录：`/Users/hhuua/Documents/hhuua_Game/xianxia-idle`。Node `v23.11.0`；不能把构建 target=node22 当作 Node22 实机验证。

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 退出0 |
| `pnpm test` | 退出0；shared 1010、web 251、server 51，共1312 |
| `pnpm build:web` | 退出0 |
| `pnpm --filter server build` | 退出0 |
| `PLAYWRIGHT_CHANNEL=chrome pnpm --filter web exec playwright test mapExplore.spec.ts expeditionOnline.spec.ts` | 21项；见最终日志 |

日志与截图：`/private/tmp/expedition-e5/`。最终文件为 `typecheck.log`、`test.log`、`build-web.log`、`build-server.log`、`browser-final.log`。初次探测中发现的测试夹具错误（完成链不使用closed、低血路口替换、旅行本来允许排队）已校正；保留旧探测日志，不将其冒充最终运行结果。

- 12张全流程实屏：`route-{15,30,50}-{375,1280}-{light,dark}.png`。
- 在线截图：`online-clear-1280.png`。
- 已人工查看1280浅色、375深色截图，未发现横向溢出或操作不可达。截图含正常奖励飘字。

### 扫荡未变专项

从复查基线导出真实旧版 `explore.ts`，使用同一现行依赖做 old/new 扫荡比较；另逐个比对11张掉落表、精力配置和每日限额未变化。

11秘境 × 20种子 × 次数1/5/50 = **660组**：奖励明细及完整 nextState 逐项一致。脚本、导出的旧引擎、执行日志保存在同一证据目录 `sweep-parity.ts`、`old-explore.ts`、`sweep-parity.log`。这项验证限定扫荡，不代表新的开荒收益等价。

## E1–E4 复查结论与仍需确认的设计差异

已核实：纯引擎用指定 PRNG；服务端重放客户端意图；普通步选路、固定守关、三段回退、磨损、链代价、奖励原子性、日限及重试链路在本轮用例通过。未发现可复现的服务端伪造奖励或重复消费问题。没有因此宣布所有内容或数值已经独立验收。

### R1：旧档段首迁移与设计不一致

- 规范：`secret-realm-expedition-design-draft.md` 第6节写“开荒到一半的，探索度向下取整到0、15、30”。
- 实际：`mapMigration.ts` 无三段版本迁移，E1记录明确不加版本。旧14/29/49保持原值，旧50未胜仍可直接打Boss；已有 `expedition.test.ts` 也冻结此行为。
- 影响：实际不是“旧档从段首重走”。原进度不会丢，但不满足第6节字面验收。
- 本轮处理：**不擅自清退用户存档进度**。需要确认保留进度是否可作为最终规则；若仍要求段首回退，应另加一次性迁移标记并同时处理待决奇遇，不能每次加载都取整。

### R2：E2 的验收描述超出测试证明范围

- 第7节“与现行探索一次持平，只改偏向”与第9节“灵草坡约九成、险地两倍、整段约78%–101%”并非同一口径。
- `expeditionBalance.test.ts` 使用推荐期第10层及同品六件套；每步补精力、清日限和伤势，断言三个种子的平均步数≤90。它测的是固定配装战斗步数，不能证明“刚解锁人物、真实逐日路线、全体玩家都更强”或50–70步的普遍保证。
- 本轮已修正测试中的“真实玩家下限”注释，以及精英仍写×1.5的旧注释；没有偷偷调整奖励或怪物来迎合断言。
- 仍需确认收益目标以第7节持平还是第9节风险折价为准；如坚持50–70步/收益持平，需要相应新增低层真实资源路线与完整收益统计后再定数值。

E5 的工程验证已补齐；上述设计一致性问题单列保留，交独立复审或用户裁决，不用测试绿灯覆盖它们。

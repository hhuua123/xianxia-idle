# 炼丹 V1 实施与本地验证

日期：2026-12-07。按用户批准的设计直接修改 main。
BASE/HEAD：`d43bd504d02d874f3201dbd5c86c8260a9eb0326`，本轮为未提交工作差异；没有合并、推送或部署操作。开工时已有 47 项未提交变更，均保留，没有把其他人的地图、战斗与素材变更作为本轮独立成果。

## 运行入口

本地 `http://localhost:5190`，师门 → 炼丹房。Chrome 已实际打开用户原存档的御灵谷丹堂，没有重置、赠送测试资产或更换存储来源。尚未拜师的角色默认进入师承考核；浏览器测试使用隔离测试角色，不覆盖此存档。

## 实现范围

- `packages/shared/config/alchemy.json`：33 项配方、三品师承与考核、每炉 10 份投料及 8–12 颗产量分布；均值 10 颗。
- `packages/shared/engine/alchemy.ts`、`types/alchemy.ts`：纯规则、报价、礼包赠送、丹器分别记好感、拜师、考核、原子扣费与成丹、属性丹限额。
- 一品/二品/三品分别服务筑基/金丹/元婴。元婴免送礼门槛，不免考核。晋二品要求一品成丹 60 颗且覆盖两类，晋三品要求二品 120 颗且覆盖三类。
- 属性丹六类、每境界每类最多 20 颗，加入统一属性来源；不改变旧装备身份或强化。精确增量见 `design.md` 和配置。
- 每炉洞府灵草 800/1600/6400，地火租金 100/200/300 灵石。配方同时校验真实副本材料；跨境破境/心魔配方允许前一境界双倍材料，避免材料取得循环锁。
- 破境丹每颗 +10 个百分点，按真实计划限制最多使用量；大境界用目标境界丹。大境界先进行真实心魔战斗，再执行雷劫；心魔生命和攻击为人物快照 120%，每颗心魔丹降低 5 个百分点，最多 10 颗。双方不携带宠物，其他属性及技能来自快照。
- 失败只结算一次：所需修为 20%、虚弱十分钟；原历劫底蕴规则保留。动画与战报只回放已结算结果。
- 灵兽新突破丹每次 20 颗，替换原该环节灵气/灵石费用，保留主人许可、血脉、祭材等门槛。
- 保留旧延寿/疗伤、炼器、温养业务。旧未入品练气破境丹继续有取得渠道：天川城货架 50 灵石，玩家不能炼制练气丹药。
- UI 使用现有炉鼎场景与丹药素材，提供分类、品阶、炉数、实有/所需、师承考核、赠礼确认、原请求核对；寻药/培草可原路返回丹堂并保留选方。

## 同步与存档

新增可选 `PlayerState.alchemy`，版本为 1；缺字段旧档按只读初值处理，不重建库存，不清理其他系统数据。全局修为 numericVersion 不变。

动作沿用 growth 队列，`alchemy` 意图携带 actionId 与 quote。服务端重放计算金额和材料，随机制丹动作位于整组最后，使用权威随机种子。成丹回执包含 kind、actionId、quote、command、batches、quantity、itemId、stopReason。

客户端发送前保存原请求及 alchemySent；未取得匹配回执不先增丹或扣除本地展示资产。缺失/不匹配回执、响应丢失后保留原 requestId、baseVersion、actionId 和报价；刷新恢复交易前的权威角色，可在丹堂核对原请求。已经发出但未确认之后的 409/422 不擅自证明交易未发生。正确回执校验成功才清队列。

旧灵兽丹不删除或贬值：原本每阶 2/3/4 颗所对应的旧丹仍抵该阶段完整费用；混用时新丹数量为 `ceil((旧需数量-旧使用数量)*20/旧需数量)`。旧里程碑奖励保留原有权益，未伪造“历史用户迁移已验收”结论。

## 本地验证

所有命令在项目主目录执行：

| 命令 | 结果 |
|---|---|
| `pnpm typecheck` | 通过，退出码 0 |
| `pnpm test` | 1335 项通过：shared 1028、web 254、server 53；退出码 0 |
| `pnpm build:web` | 通过，退出码 0；保留 Vite 分包大小提示 |
| `pnpm --filter server build` | 通过，退出码 0 |
| `PLAYWRIGHT_CHANNEL=chrome pnpm --filter web exec playwright test alchemyV1.spec.ts craftingPreservation.spec.ts tribulationStrikeCount.spec.ts` | 15 项通过，退出码 0 |

实际 HTTP 回归使用 Fastify 请求链及测试内存存储：原请求重试不重复成丹、锁定材料不扣费、缺回执 → 刷新 → 丹堂核对 → 正确恢复，资产和版本只变化一次。浏览器覆盖 375/1280 明暗主题、制丹刷新、材料来源返回、旧丹器业务以及 3/6/9 雷成功失败回放。

证据在 `/private/tmp/`：`alchemy-tests.log`、`alchemy-browser.log`、`alchemy-typecheck-final.log`、`alchemy-build-web-final.log`、`alchemy-build-server-final.log`。截图 `alchemy-375-light.png`、`alchemy-375-dark.png`、`alchemy-1280-light.png`、`alchemy-1280-dark.png`、`alchemy-online-recovered.png`。

`scripts/alchemy-v1-evidence.ts` 生成真实心魔战斗 180 场证据，结果 `/private/tmp/alchemy-combat-evidence.json`。练气/筑基/金丹末期十层、默认主修、无装备及宠物，各 20 固定种子：120% 强度胜场为 1/2/2，100% 为 16/14/14，70% 均为 20；无未决。该特定夹具说明削弱效果，不代表全部装备技能组合已完成平衡验收。

## 边界与后续

这份记录是开发自测，不是独立审核 PASS。没有连接生产库或验证生产切版；PG/Redis 集成未运行，本地 Node 为 23.11.0，不声称 Node22 实机验证。自有地火收服与培养按设计留待后续；炼器师当前仅独立好感入口，不借本轮重写炼器系统。

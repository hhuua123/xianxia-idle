# INV-P0 纳戒改版交接

## 审核范围

- 功能分支 `feat/inventory-p0`
- 指定基线与实际基线均为 `00744d7358894e25b6ab383de7fb130e23f74cb4`。开始时当前检出是尚未合并的商盟分支 `52f4db5`，本票独立基于 `origin/main` 构建。
- A `6898689` 新增共享出售合同、白名单、回执、权威重放及经济测试。
- B `097f2ad` 新纳戒、八张素材、双入口、联机待确认与成交状态。
- C `9a798b5` 收录首次交接记录、最终布局调整、回归用例与实测证据。
- 交付微调按用户后续要求更新武器名品质色和名称旁小锁，并将纳戒与内视拆成独立页面。天川鉴宝阁等原有外部入口直接打开专用纳戒。审核头取本文件最近一次提交，可在检出功能分支后执行 `git log -1 --format=%H -- docs/inventory-p0-handoff.md`，PR 交付附完整 SHA。

## 供审核的行为与代码入口

| 范围 | 路径 | 行为 |
| --- | --- | --- |
| 出售合同 | `packages/shared/engine/inventory.ts`、`types/sync.ts`、`engine/replayAction.ts` | 仅接收非空、无重复的装备实例 ID，按配置以微单位计算收益。装备必须在纳戒内、未穿戴、未锁定、未强化且有正售价，任一非法则整批拒绝。旧品质出售继续保留原协议，现行纳戒页面已撤掉其按钮。 |
| 联机队列与权威结果 | `apps/web/src/services/syncClient.ts`、`apps/web/src/stores/gameStore.ts` | 提交前记录本次请求的 ID 集合，匹配权威 `equipment-sale` 回执才显示成交。同步等待保持库存与余额，503、超时和失效认证保留队列。409/422 采用权威存档并要求重新选择。响应丢失后遇到 409 只提示核对权威库存。 |
| 列表与比较 | `apps/web/src/pages/InventoryPage.tsx`、`inventory.css`、`components/inventory/`、`lib/inventoryPresentation.ts` | 大厅纳戒入口与天川鉴宝阁共用独立五分类工作区。纳戒与内视各自从大厅进入。武器名称跟随品质色，名称旁的小锁保留无障碍锁定提示。查看、勾选、复核分开。筛选以完整清单为数据源，按实例直选及复核移出。新增条目经“刷新清单”纳入列表，原勾选不扩大。比较调用 `equipGear` 与 `computeCombatStats`，显示同槽前后值和百分点。 |
| 原能力及容量 | `apps/web/e2e/{inventoryP0,sectInventory,skillsCombat,craftingPreservation,onlineSync}.spec.ts` | 锁定、研习、合法服丹、契约仍可操作。御灵谷赠礼以契约消费，继续验证两次叛门、消仇、刷新、重入后无补发。容量仍是五类合计 500 条，堆叠和持久化结构沿用原规则。 |

## 素材

在 `apps/web/public/assets/inventory/` 接入八个原 WebP，逐文件与交接包执行 `cmp` 一致。清单只加载原小图，详情每次挂载一张图，保持透明且按原比例显示。

| 用途 | 图像选择 |
| --- | --- |
| 护甲、头冠、戒指、靴子和项链 | 按装备槽使用 `detail_armor.webp`、`detail_helm.webp`、`detail_ring.webp`、`detail_boots.webp`、`detail_necklace.webp` |
| 丹药、矿材、特定信物 | 丹药使用 `detail_pill.webp`，仅 `ore_fragment` 和 `refined_iron` 使用 `detail_ore.webp`，仅 `dajin_token` 使用 `detail_curio.webp` |
| 剑、灵草、纳戒入口 | `qinglan_sword.webp`、`spirit_herb.webp`、`storage_ring.webp` 待美术补齐。武器、灵草使用真实物品原图标，纳戒容量栏使用原戒指图标。秘籍与灵兽契约使用各自原图标。 |

## 自测

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm test` | 652 项通过，shared 497、web 130、server 25 |
| `pnpm build:web` | 通过，Vite 报前端 chunk 超过 500 kB |
| `pnpm --filter @xianxia/shared exec vitest run tests/{sectInventory,skillsCombat,craftingPreservation,replayAction,equipmentSale}.test.ts` | 101 项通过 |
| `pnpm --filter @xianxia/web exec vitest run src/__tests__/{sectInventory,syncClient,onlineBridge,syncRetry,syncAccountRace,inventoryP0}.test.ts` | 57 项通过 |
| `pnpm --filter @xianxia/server exec vitest run tests/sync.test.ts` | 23 项通过 |
| `PLAYWRIGHT_CHANNEL=chrome pnpm --filter @xianxia/web test:browser e2e/{sectInventory,skillsCombat,craftingPreservation,onlineSync,inventoryP0}.spec.ts` | 40 项通过 |
| `PLAYWRIGHT_CHANNEL=chrome pnpm --filter @xianxia/web test:browser` | 107 项通过 |

浏览器走 Vite 和项目 Fastify 测试服务，服务端以测试专用内存存储执行真实权威校验。覆盖 500 条筛选与全选、移动详情焦点与逐层 Esc、同名实例、旧装归零、联机慢响应、503 重载续传以及丢回执后 409。该环境用于验收交互与同步行为。

GDD §8.1 和旧 Phase 2 清单仍记载按品质出售。本票按交接裁定更新纳戒界面，兼容协议和旧引擎测试继续保留该能力。

## 实屏证据

以下截图由 `inventoryP0.spec.ts` 在游戏实际运行时生成，交付包带 PNG 原文件。复现时给上述浏览器命令设置 `INV_P0_EVIDENCE_DIR` 为本机输出目录。

| 宽高 | 截图文件 |
| --- | --- |
| 375×812 | `375-light-list.png`、`375-light-compare.png`、`375-dark-list.png`、`375-dark-compare.png`、`375-dark-review.png` |
| 1280×800 | `1280-light-compare.png`，从大厅进入纳戒 |
| 1366×768 | `1366-light-compare.png`、`1366-dark-compare.png`、`1366-dark-filter.png`、`1366-dark-review.png`、`1366-dark-empty-result.png`、`1366-light-pending.png`、`1366-light-503-retry.png`、`1366-light-lost-response.png` |
| 1920×1080 | `1920-light-compare.png` |

## 待验与后续

- Astra 独立审核冻结的 PR diff，随后由总指挥复核范围和视觉。三张缺失原图仍待补交后统一核验。
- P1 的收藏、掉落批次、同名归组与高级快捷键留后续。
- P2 的材料分量预留和消耗口径留后续。


后续[品级规范](realm_grade_spec_v1.md)已更新现行名称与识别框。此交接中武器随品质着色描述对应 INV-P0 审核时的实现。

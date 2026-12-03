# 川国灵兽 V2.1 业务合同

基线 `fb5f7c4655a6f2a56215f185c9f21a73a1fb1495`，包含审阅提交 `02c01e8e78bf599d46566b678694b65bc977b0f1`。开发线 `codex/pet-v21-backend`。运行配置 `pet-v2.1-20261203`，灵石价格 `pet-stone-v2.1-r1`、灵气价格 `pet-qi-cost-v2.1`。以派工包实施规范为裁决，原 Word 的旧配色、布局与高境界绿宠示意只作历史参考。

## 模块边界与页面接线

| 场景 | 调用及约定 |
| --- | --- |
| 灵兽苑总览 | `getPetYard(player)` 返回真实只读展示数据。使用 `petId` 作为行键，`speciesId:bloodStage` 作为图鉴键。各阶头像路径由 `form.main`、`form.thumb` 提供，路径需经过 Web 资源基 URL 工具。 |
| 养成与事务预览 | `queryPetOffer(player, command)` 返回 `plan.missing`、单次费用、主池余额与容量、所需阵法等级、可用物品数量，以及整批可完成次数、停因、合计费用和最终成长预演。物品余量按未锁定栈计。 |
| 提交与回执 | `useGameStore.getState().petAction(offer.action)`。保留玩家确认时所见报价，仅无确认的一键动作直接传 command。单机返回持久化后的 `receipt`。联机返回 `pending`，订阅 `syncClient.getSnapshot().petPending/petOutcome`。只有匹配 `actionId` 与 `priceVersion` 且规范化原报价与完整回执字段相符时才展示结果。请求失败时可按现有同步重试流程恢复；权威拒绝后重新预览。 |
| 内视 | 沿用 `computeCombatStatsWithBreakdown`，新增 `kind: 'pet'` 的实际光环来源。 |
| 西市、宗门、地图 | 同一组灵兽动作，无需创建平行接口。宗门领取、免费领养、境界补领、野外狩猎、易购短缺分别由相应命令提供。 |
| 开发预览 | `createPetDevExample()` 位于 Web service，显式调用后返回未持久化样例。它具有合法领养、出战、兽元丹库存和可支付一轮的灵气。严禁把它写入玩家存档或同步。 |

页面不得混用旧 `growth.contract / companions / feedCompanion`。页面交互、布局、主题、动画与响应式由 Claude 实现。请由 Claude 从审定素材包原样复制48张头像至 Web public 对应路径，并记录校验结果。素材校验命令为在派工包根目录执行 `node scripts/verify_pet_assets_v2.mjs`。

```ts
const command = {type: 'train', petId: 1, quantity: 4} as const;
const yard = getPetYard(player);
const offer = queryPetOffer(player, command);
// 用 offer 进行确认，条件变化时重新报价。
const result = useGameStore.getState().petAction(offer.action);
```

## 命令、权限和失败原因

请求在现有 `/api/sync/gongfa-v1` 发送 `{kind:'pet', actionId, priceVersion, petQuote, command}`。请求不得传时钟、余额、战斗结果或随机种子。所有动作使用角色单调序号，成功才递增。请求仍参与原有版本 CAS 与锁，历史精确重试绑定原 base、动作与回执。报价绑定权限、世界日与成本，服务端重算。旧值与普通业务条件冲突走 409 并返回当前权威存档，非法结构走现有 422。狩猎走已有随机动作必须排最后的校验。

| 命令 | 参数 | 主要结果与失败 |
| --- | --- | --- |
| `starter` / `claimPending` | 首领时 `speciesId` 只允许狼、蛇、猿 | 入宗后一次，袋满或不能发初领材料暂存，成功后补领。 |
| `buyPet` / `exchangePet` | `speciesId` | 已开放物种，买宠按世界日限物种1、合计2；兑换消耗10碎片，不允许买入待领队列。 |
| `active` / `lock` | `petId`，撤下传 null；锁定另传 `locked` | 单出战位；战斗上下文锁保护所涉实例。 |
| `train` / `absorb` | `petId, quantity`，1–64 | 按次原子处理，返回实际次数和停因。满进度且主人阶段挡住时保留进度。主池容量、余额、丹药或精华不足各有原因。 |
| `breakthrough` | `petId, sacrifice`，`{type:'fragments'}` 或 `{type:'pet',petId}` | 校验全条件后一次支付，形态变换保留 ID、出战、锁与资质；损耗型祭材须未投资同种一阶，禁止消耗自己、出战、锁定或战斗中对象。 |
| `refine` | `petId, aptitude` | 白到绿与绿到金分别核对主人阶段、消耗洗髓丹与固定灵石。 |
| `claimPotential` / `activatePotential` | `potential`，激活另传 `petId` | 首次王皇资格为角色永久待领；激活才扣珠并启用能力。 |
| `claimSect` / `hunt` / `claimHunts` | 无 | UTC+8 权威日。首渠道锁定档位；宗门每日一次。新“巡猎”复用对应档位现有野兽真实战斗，1精力，直到当日两胜。未领取的狩猎胜场可跨日领取。普通野外探索符合敌人及档位也计。 |
| `claimMilestone` | `milestone` 为 join / foundation / jindan / yuanying | 高境界旧档一次出现全部已达境界的补领奖励；每阶段角色终身一次，可于灵兽进化前领取。 |
| `buyMaterial` / `exchangeFeed` | `itemId,quantity` 或 `realmId,quantity` | 商盟券/血精/洗髓丹的每日限量，券按1:1换已开放境界丹。 |
| `exchangeOrb` | 无 | 筑基起每世界日6碎片兑换1珠。 |
| `dispose` | `petId,mode`，release/dissolve | 放生无返还，灵解按本阶真实吸纳数量结算。UI 务必展示预览并二次确认。 |
| `migrate` | 无 | 显式迁移前显示旧档清单与补偿，原子执行，重复拒绝。 |

`pet_qi_capacity` 与 `pet_qi_insufficient` 分开，`pet_bag_full` 与统一纳戒 `inventory_full` 分开。失败原因保留短码供页面映射，`stale_pet_price / stale_pet_quote / stale_pet_action` 均要求刷新权威进度再确认。进阶可一次报价看到全部缺项。

## 兼容与旧资产盘点

- 仓库不存在生产账号资产清单，未连接生产库。已按真实 `crafting.json` / 物品规范构造四个旧 ID 的存档夹具，含经验、亲密、在场两个伙伴及未使用兽契。旧 ID 为 `white_beast`、`jade_fox`、`stone_puppet`、`cloud_crane`；兽契 ID 为 `gift_beast`、`contract_jade_fox`、`contract_stone_puppet`、`contract_cloud_crane`。
- 空旧伙伴档在存档读入时一次迁入并保存原契约清单；有伙伴旧档继续按原规则，可主动迁入。新档直接采用 V2。迁入快照包含旧身份、级别、经验、亲密、在场记录及未用兽契，保留原库存实例及锁。补偿为每只 `旧等级 + floor(旧亲密 / 5)` 份血精，统一入纳戒，满仓整笔拒绝。未使用的旧兽契封存为历史物品，无重复补偿。夹具4只各2级/经验30/亲密10，补偿16份血精。
- 迁入后所有旧孵化、喂养、出战动作，以及宗门和商盟旧契购买不可结算。战斗只构造新宠；旧战报保留旧快照。旧伙伴布局不转译成六系形态。
- 战斗现为同步纯函数，没有跨请求持续战斗状态。先冻结当前面板与宠物，再结算；同步缓存中的战报属于已结算回放。业务引擎另外提供 `battlePetIds` 拦截正在结算的对象，供将来的长生命周期入口复用。

## 固定经济标定

每日按现实24小时。基础路径在洞府放1灵仆于一级灵脉，一级灵田最少1名保障供粮。每世界日1440原石 ×5 块保底精炼 = 7200；散修礼的配置下限12；参考定价按正常任职轮次固定俸禄，含八小时差事暂停后重新领班及晋升。表中停留日是定价假设，实际路线见 evidence.md。排除切石灵髓、掉落期望、首通和实时钱包。现有必需的角色破境、测根、入宗、基础聚灵阵、功法随门派取得均没有灵石收费。阵法升级耗灵木/玄铁/灵草，逐日单列；走主角培养线不强制购买装备或破境丹。问鼎、大晋传送阵、跨主体限购是独立可选开销。

| 档 | 参考停留日 | 灵脉 | 保底散修 | 俸禄基线 | 必需灵石/日 | D | 突破费按进入档 | 一阶宠 | 券 | 血精 / 洗髓 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 练气 | 2 | 7200 | 12 | 50 | 0 | 7262 | — | 1453 | 73 | 146 |
| 筑基 | 2 | 7200 | 12 | 180 | 0 | 7392 | 740 | 1479 | 74 | 148 |
| 金丹 | 3 | 7200 | 12 | 300 | 0 | 7512 | 752 | 1503 | 76 | 151 |
| 元婴 | 1 | 7200 | 12 | 500 | 0 | 7712 | 772 | 1543 | 78 | 155 |

四批按保底和保守职务定价；练气后期晋升后可高于基准。资料列出的单次强制灵石开支为0，故不会从一次性收入倒推 D。淬炼两档固定74/151灵石。灵气费用按源表5/20/35/50级标定，但实际容量门槛由当前阵法查表。培养540/3111/6636/12442，突破1800/12500/33178，全部只扣主池整点。

## 复验

从根目录运行 `pnpm typecheck`、`pnpm test`、`pnpm build:web`、`pnpm --filter server build`。生成战斗矩阵和日账本的详细粒度见 `scripts/pet-v21-evidence.ts`。合并双方功能之前须重新运行真实浏览器流程和独立最终审核。

## 最终审核返修的 Claude 接口

- `syncClient.getSnapshot().petUnconfirmed` 表示请求已发起，但缺少可核对的回执。首个响应丢失、响应体读取中断、成功响应缺回执或回执不匹配都进入此状态。`observedVersion` 为已观察到的高于原基线的版本，未观察到时为 `null`。原操作、报价、基线及请求标识留在持久队列，`petPending` 在刷新后也继续阻止提交。提供“同步核对”调用 `syncClient.syncNow()`，提示订单可能已结算。在这一状态禁止显示“资源未扣除”、成功动画或重新购买入口。
- 首次发送前保存待核对标记。写入失败时保留队列并暂停发送。首次直接收到权威拒绝时发布拒绝结果；从存储恢复的已发送请求收到 409/422 时继续保留原请求，等待匹配回执。
- `petOutcome.kind` 只发布 `confirmed` 或 `rejected`。确认后从匹配回执取结果；权威拒绝才展示未结算。网络错误保留原 pending。请在业务 hook 将 `petUnconfirmed` 显式映射为独立阶段，不从全局 toast 推断。
- `getPetYard(player).legacyAccess` 给出 `active`、`archive` 或 null。旧规则开放时取 `activeSlots` 并调用既有 `growthAction` 的 `companions`、`feedCompanion`、`contract`。迁入后展示同样的身份、等级、经验、亲密、原出战、契约实例及锁定记录，使用 `archive.data` 展示快照。
- 纳戒可通过 `getLegacyPetContractAvailability(player,itemId)` 区分未迁入可操作、历史资产及普通物品。宗门和商盟报价另提供 `legacyContract`；`historical-only` 报价不可支付。
- 更新旧浏览器用例时，旧喂丹回归应加载未迁入的真实旧引擎夹具。V2 契约用例应断言历史态保留且不可用，再继续验证御灵谷赠礼幂等。旧入口的版本门禁仍生效。

生产旧档复验需要实际数据持有方提供授权脱敏导出。仅支持本地授权样本的审计命令为 `(cd apps/server && node --import tsx ../../scripts/pet-legacy-audit.ts /path/to/authorized-save.json)`。脚本输出来源 SHA-256、版本、记录数量和补偿数，原文件不写入。

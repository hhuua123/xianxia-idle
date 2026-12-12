# 全栈技术架构、防作弊协议与开发规范（ARCHITECTURE）

> **早期开发约定**（2026-12-12）按 [项目协作约定](../AGENTS.md#当前阶段约定2026-12-12) 执行。旧客户端、旧接口、历史存档兼容与无中断升级不作为当前验收条件。冲突的开发存档可直接删除重开。朋友测试前重新评估安全性与兼容要求。

本文档为 **GLM（代码开发）** 与 **GPT6.2Astra（代码审核验收）** 的最高技术约束文档。所有代码实现必须严格遵循本文档的目录结构、数据驱动原则与服务端防作弊校验逻辑。

## 1. 技术栈与多端部署方案

采用 **全栈 TypeScript Monorepo（pnpm workspace）**，保证前端推演引擎与后端防作弊验算逻辑复用同一套纯函数代码。

| 层级 | 技术选型 | 选型理由 |
| :--- | :--- | :--- |
| **包管理与工程** | pnpm workspace + TypeScript 5.x | 强类型共享 `packages/shared`，避免前后端数值漂移 |
| **前端核心** | React 19 + Vite + Tailwind CSS + Zustand | GLM 生成准确率最高；响应式一套代码覆盖手机竖屏与 Mac 横屏 |
| **移动端打包** | Capacitor（iOS / Android） | 直接封装 Web 构建产物，支持原生安全存储与推送 |
| **桌面端打包** | Tauri v2（Mac 优先） / PWA | 体积小、内存低，适合挂机摸鱼场景 |
| **后端服务** | Node.js 22 + Fastify + Prisma ORM | 轻量高性能，与前端共享 TS 类型与计算库 |
| **数据库与缓存** | PostgreSQL 16 + Redis 7 | PG 存 JSONB 存档与审计日志；Redis 做会话、限流与分布式锁 |
| **测试框架** | Vitest | 核心纯函数引擎与防作弊校验必须具备单元测试 |

---

## 2. 双 4H4G 服务器部署拓扑

充分利用现有两台 4核4G 服务器，实行生产与测试/备份物理隔离：

| 服务器 | 职责 | 部署组件（Docker Compose） |
| :--- | :--- | :--- |
| **Server A（生产服）** | 对外提供游戏 API 与静态资源 | Nginx（HTTPS 反向代理）+ Fastify API（限内存 1G）+ PostgreSQL 16（限内存 1.5G）+ Redis 7（限内存 512M） |
| **Server B（测试/备份服）** | 预发验收、CI 测试、异地备份 | Staging 环境全套容器 + 每日定时 `pg_dump` 拉取 Server A 数据库备份并保留 14 天 |

---

## 3. Monorepo 标准目录结构

```text
xianxia-idle/
├── docs/
│   ├── GDD.md                  # 游戏设计文档
│   ├── ARCHITECTURE.md         # 本文件
│   ├── ART_SPEC.md             # 美术规范与资产清单
│   └── ACCEPTANCE.md           # 四方协作与分阶段验收标准
├── packages/
│   └── shared/                 # 【最核心】前后端共享纯函数与配置（零 DOM/Node 依赖）
│       ├── config/             # 数据驱动静态 JSON（境界/门派/功法/丹药/秘境/设施）
│       ├── types/              # PlayerState, ActionLog, SyncPayload, CombatTypes
│       ├── engine/
│       │   ├── tickEngine.ts   # 确定性时间推演（新版修为全时段，其他收益保留旧预算）
│       │   ├── breakthrough.ts # 自动破小层、破中阶、渡劫与历劫保底计算
│       │   ├── combatEngine.ts # 轻策略回合战斗引擎 + CombatRuleHook 扩展口
│       │   ├── economy.ts      # 洞府配平、原石切石、精炼、装备强化继承
│       │   └── validator.ts    # 状态合法性与资源非负校验
│       └── tests/              # Vitest 核心数值与防作弊单元测试
├── apps/
│   ├── web/                    # React 多端前端
│   │   ├── public/assets/      # GPT 产出的静态美术资产
│   │   ├── src/
│   │   │   ├── stores/         # Zustand 本地状态与同步队列管理
│   │   │   ├── services/       # API 客户端与离线重试队列
│   │   │   ├── components/     # 现代极简国风通用 UI 组件
│   │   │   └── pages/          # 5大主Tab（修炼/洞府/宗门/地图/内视纳戒）
│   │   └── capacitor.config.ts # iOS/Android 打包配置
│   ├── desktop/                # Tauri v2 Mac 打包壳（Phase 4 接入）
│   └── server/                 # Fastify 后端
│       ├── prisma/schema.prisma
│       └── src/
│           ├── routes/         # auth, sync, action, leaderboard
│           ├── services/       # saveService, antiCheatService, dailyResetService
│           └── plugins/        # jwt, rateLimit, redisLock
└── docker/
    ├── docker-compose.prod.yml
    └── docker-compose.staging.yml
```

---

## 4. 低频请求 + 服务端时间锚点防作弊同步协议

核心原则：**前端只负责“视觉推演与操作记录”，服务端拥有“时间与最终结算的绝对权威”。**

### 4.1 同步触发时机（低频省流量）

1. **登录 / 切回前台**：拉取服务端最新存档与 `serverNow`，结算离线收益（新版修为、状态时钟及宗门差事走满，洞府与奇遇收益保留首 24 小时窗口）。
2. **静默心跳**：在线期间每 **5–10 分钟** 自动上报一次积攒的操作队列。
3. **关键高价值事务（立即同步）**：大境界渡劫、消耗破境丹/延寿丹、叛门、坊市大额交易、原石精炼、秘境 Boss 结算、玩家点击“手动保存”。
4. **平时 0 请求**：每 5 秒打坐涨修为、聚灵阵涨灵气、洞府 10 秒倒计时全部在前端基于 `lastSyncServerTime` 本地推演渲染。

### 4.2 服务端防作弊验算流程（核心链路）

当客户端提交 `POST /api/sync/gongfa-v1`，请求携带 `baseVersion`、`actions[]` 及当前修为、属性和功法规则标记：

1. **分布式锁与版本号校验**：对 `userId` 加 Redis 锁，校验 `baseVersion === dbSave.version`，防止并发双花（例如双开设备同时卖同一件装备或重复吃丹药）。
2. **权威时间和版本**：V3 启用后，缺少客户端能力标记或不兼容先返回 426。服务端按固定生效时刻切片，旧时段保留旧规则。新版修为和宗门差事按权威毫秒走满；洞府与奇遇收益按整个请求共享首 24 小时。
3. **确定性离线/挂机推演**：服务端直接调用 `packages/shared/engine/tickEngine.ts`，基于 `dbSave.state` 与权威时间算出合法的修为、灵气、洞府资源与寿元变化，生成 `expectedState`。
4. **确定性随机数与操作重放**：
   - 所有涉及概率的操作（渡劫成功率、原石切石出灵髓、炼丹出丹纹、秘境遭遇）均在服务端使用**服务端私有种子 + 操作序号（Deterministic PRNG）**生成结果，禁止客户端上报“我渡劫成功了”或“我爆了金装”。
   - 逐条重放 `clientActions`（如分配灵仆、升级灵根、穿戴装备），每步经由 `validator.ts` 校验前置条件与资源非负。
5. **异常处理与风控**：若发现非法动作或数值越界，拒绝整批写入，返回服务端权威状态强制覆盖客户端，并在 `anti_cheat_flags` 表中记录异常事件。

---

## 5. 数据库核心表结构（PostgreSQL + Prisma）

| 表名 | 核心字段 | 说明 |
| :--- | :--- | :--- |
| `users` | `id`, `username`, `passwordHash`, `createdAt`, `status` | 账号与封禁状态 |
| `saves` | `userId`, `version`, `stateJson (JSONB)`, `lastSyncAt`, `rngSeed`, `updatedAt` | 玩家唯一权威存档，`version` 乐观锁防并发刷物 |
| `action_logs` | `id`, `userId`, `version`, `actionType`, `payloadJson`, `createdAt` | 关键操作审计流水（渡劫/叛门/交易/精炼） |
| `anti_cheat_flags` | `id`, `userId`, `reason`, `detailJson`, `severity`, `createdAt` | 异常上报记录（如篡改数值、版本冲突异常高频） |
| `save_snapshots` | `id`, `userId`, `version`, `stateJson`, `createdAt` | 每日/大境界突破快照，用于极端异常回档 |

---

## 6. 为大晋篇预留的核心扩展接口

为确保未来开发**大晋流派变革**与**转世重修**时无需重构底层，Phase 1 起必须在 `packages/shared` 中固化以下接口字段：

- **世界与区域字段**：`PlayerState.worldLayer: 'chuanguo' | 'dajin' | 'lingjie'`，默认 `'chuanguo'`。
- **转世预留字段**：`PlayerState.reincarnationCount: number`（默认 `0`）。
- **战斗引擎插件钩子（`CombatRuleHook`）**：
  ```typescript
  export interface CombatRuleHook {
    id: string;
    onBattleStart?(ctx: CombatContext): void;
    onTurnStart?(ctx: CombatContext, actor: CombatUnit): void;
    onBeforeSkillCast?(ctx: CombatContext, actor: CombatUnit, skill: SkillDef): void;
    onAfterDamage?(ctx: CombatContext, attacker: CombatUnit, target: CombatUnit, dmg: number): void;
    onTurnEnd?(ctx: CombatContext): void;
  }
  ```
  川国篇使用默认空钩子列表；大晋篇上线剑意、布阵、御兽协同等流派时，直接通过注册对应 `CombatRuleHook` 注入新机制。

---

## 7. GLM 编码红线（严禁违反）

1. **数据驱动原则**：所有境界经验表、六派配置、功法参数、丹药配方、秘境掉落表必须放在 `packages/shared/config/*.json` 中，**严禁在 React 组件或业务代码里写死数值**。
2. **禁止时间信任**：客户端 `Date.now()` 仅可用于平滑进度条动画插值，绝不可用于权威结算或突破判定。
3. **纯函数隔离**：`packages/shared/engine/` 下所有函数必须是**无副作用纯函数**（输入 state + params，输出新 state + events），严禁引入 `window`、`document`、`Math.random()` 或任何 Node 原生模块。
4. **单次任务边界**：每次只按总指挥 GPT 派发的单个 Milestone/Ticket 修改对应目录文件，严禁顺手重构无关模块或擅自修改 `docs/` 规范。
5. **测试先行**：`packages/shared/engine/` 每新增一个计算模块，必须同步提交 Vitest 单元测试并全部通过。


### 修为成长规则 2

金额继续使用 numericVersion 3。旧 V3 存档缺 cultivationRulesVersion 时使用历史成长规则 1。服务端独立持久登记数值切点 T0 与成长切点 T1，要求 T1 不早于 T0。跨切点先按各自规则结清时间，再按精确余额及阶段内已付费用折合。两个迁移备份按目标分别以玩家 CAS 事务提交，洞府与奇遇结算共享一次首 24 小时窗口；差事使用完整已应用时间。

客户端声明 clientNumericVersion 3 和 clientCultivationRulesVersion 2。成长切点后不兼容客户端收到 426，旧报价队列隔离并先空同步。生产切点配置留空不会提前启用，已登记切点由数据库继续保持。七类新修为来源处于设计阶段，见 [修为数值规范 V1.2](cultivation_balance_v1.md)。


### 境界品级的展示数据

`packages/shared/config/realmGrades.json` 提供境界映射与昼夜 token。`ItemConfig.realmGrade` 是静态配置字段，0 为不入品，null 为通用，缺失及非法值在配置校验报错。库存和装备实例按既有 itemId 查值。旧 quality 枚举及其同步协议、价格、用途和资格持续使用。未来境界只进入展示目录。详见[品级规范](realm_grade_spec_v1.md)。

### 属性规则 V1

境界基础值由共享引擎从 `realm_attributes_v1.json` 按境界、时期和小层精确读取。装备本体、强化增量、其他来源及最终倍率共同进入属性与来源计算，内视、预览和战斗沿用同一路径。装备实例继续保存 itemId 与强化等级，历史战报继续读取已存的快照。历史凡人、锻体的合法层级用对应教学节点派生属性，修为档本身按原规则处理。

在线能力由 `GET /health` 公告 `attributeRulesVersion: 1`。客户端认证、恢复前读取能力，动作请求带 `clientAttributeRulesVersion: 1`，权威状态回执再次校验。服务端在锁、结算、风控与事务前以 426 拒绝缺少或不兼容的版本。兼容服务器确认后，浏览器先保存无凭证的旧队列副本，再发空同步。属性规则号独立于修为金额版本与切点。见 [属性系统 V1](attribute_system_v1_spec.md)。

### 川国功法 V1

`packages/shared/config/gongfa/` 提供学习、升级、进阶、属性与战斗共用的逐层目录及效果合同。静态属性先加固定来源，再乘本源百分比，最后结算共鸣与衰朽。战斗开场冻结配置和伙伴。新功法冷却与临时状态使用本场行动机会时钟。旧敌技继续从冻结的旧技能定义解析，铁甲金丹阁守卫的第二槽按专属变体配置计算。

`GET /health` 公告 `skillSystemVersion: "chuanguo-gongfa-v1"`。注册、登录和动作请求用 `clientSkillSystemVersion` 对齐。旧入口在收到旧版请求时于账户写入前返回 426。浏览器先保存无凭证的旧队列，随后以空请求读取新规则存档。服务端识别受支持的历史结构，补齐其尚未上线的字段组，在时间结算和功法转换前校验完整旧档，转换后校验完整新档。损坏的权威档返回 503 并保留原资料。PostgreSQL 通过存档版本 CAS 同时写入新存档与 `gongfa_migrations` 的唯一迁移回执、未经改写的源快照和 SHA-256。旧秘籍留原实例，允许学习的数量随消费、出售和断承原子扣减。

当前单机档位是 `xianxia-local-save-gongfa-v1-r1`。R1 已发布档校验修订号、现行功法规则版本和完整角色状态，从本地存储导入 IndexedDB 也使用同一校验并接续原修订。旧功法版和原版源键保留原文，仅从历史源键执行对应年代的结构适配与功法迁移。历史 schema 7–8 复用云端年代校验，schema 1–6 依各版包结构核验后补齐该版尚未上线的功能。损坏原文保留在源档位。支持 Web Locks 的安全来源沿用本源独占锁和本地存档键。普通 HTTP 使用 IndexedDB 独立保存，在同一读写事务内核对修订号并提交主档和备份，以事务完成事件确认操作。同步云端时释放单机锁并取消尚未提交的单机事务，返回单机后先读最新修订再恢复结算。未完成的离页自动存档从最后一次落盘时间接续，已确认动作不会因离页撤回。


### 灵气经济 V1

状态的 `qiEconomyRulesVersion: 1` 独立于修为和功法版本。云端 `GET /health` 只读公布客户端能力和是否已进入生效时刻。服务端按 UTC 配置 `QI_ECONOMY_EFFECTIVE_AT` 登记独立切点。数字和 V1.2 修为切点先登记，灵气切点一经登记即跨进程保留。旧客户端在写入前收到 426。具备能力的旧会话先保存旧队列副本，然后用空同步读取新状态。

权威时间先按适用历史规则结清切点前段。切点前的旧资产、时间锚点、切版后的封存及新规则标记通过同一 CAS 事务发布。`qi_economy_migrations` 保留原始存档快照。新报价包含规则版本、操作目标、等级及费用，服务端重新计算。同步协议 4 按账号、请求标识与完整动作核对流水，返回首次提交版本和最新权威存档。整批报价失效时，前序操作继续沿用原请求标识，各窗口及存档版本都只认同一笔提交。没有前序操作时以空同步刷新。旧报价必须重新确认。升级确认时的培养或布阵方案与待办一起落盘，重开后用原方案核实回执，并按最新存档展示当前阶位。客户端金额、时间与随机结果均不得代替服务端数据。

单机 V1 使用独立存档封套版本 9，旧客户端至多读取版本 8。成功写入的主档记录对应源修订和原文备份键。旧副本与截断原文在独立键逐字保留，合法主档仍可迁移。单机编译由 `VITE_QI_ECONOMY_EFFECTIVE_AT` 明确配置生效时间。数值、预算和验收映射见 [灵气经济 V1](qi_economy_v1.md)。

**删除物品**：从 `items.json` 删物品时，必须同时把 id 登记到 `packages/shared/config/retiredItems.json`。读档时 `purgeRetiredItems` 会先把登记过的物品从纳戒、装备栏和灵兽旧档案里移除，再做校验；入口包括云端读档 `prepareCloudPlayerSave`、服务端下发 `publicSave`、单机封套 `validateSaveEnvelope` 和同步客户端 `decodeSyncState`。被清掉的物品不折算补偿，实例序号不回退。未登记的未知物品仍按损坏档处理，原文保留，不会被静默丢弃。配置校验会拒绝同一 id 既在 `items.json` 又登记为已下架。

云端待办共用一份浏览器记录。每次编辑生成本地队列身份，包括尚未发送的普通派工。每个同步回包只消耗发出时的同账号、同服务、同基础修订和同队列内容。迟到回包保留另一窗口新增或替换的待办。空闲窗口同步前读取同账号同版本或更新的共享队列，玩家可以在另一窗口手动保存。旧队列缺少本地身份时仍按原请求和动作内容识别。

普通队列成功提交时记录基础修订、入账修订及发送时的队列身份和内容。追加或发送普通操作前核对共享版本。若上一窗的成功记录与当前旧队列一致，按最新角色和剩余待办检查本次操作。无法核对的旧队列先备份并读取权威状态，玩家按最新状态重新确认。该记录仅供浏览器对账，服务端写入仍按版本、实际动作和既有请求去重校验。

带报价的动作也在入队及写入前核对共享队列。共享记录已推进时，按该修订的权威角色和剩余待办重验玩家确认的原报价。已发报价可按原基版查询收据。旧报价回包晚于共享队列更新时，以原编号查询，只有服务器出具前序提交证明才可继续查回该笔前序。其他待核对意图备份后由玩家重新确认。

### 川国图鉴招牌神通 V1

`monsterAbilities.json`按120个稳定monsterId配置能力与数值；`MonsterBattle`是每场独占的纯运行上下文，配合`monsterSkillVersion=1`显式启用。正常地图/巡猎造怪在共享工厂加标记，展示用monsterId本身不改变旧输入，正式物种不允许被头像选项改换。服务端仍从静态配置及权威种子结算，不接收客户端声明的技能结果。

`GongfaBattle`通过可选属性/净化适配消费神通状态；命中与暴击仍按整次攻击判一次，混伤保留两通道分量再应用专属防护。物种护盾、神识、净化、反震、附加段、周期伤害与宠物/旧助战共用伤害边界，反震不递归，阵亡停止追加主动攻击。状态及冷却只进入本场战报快照，不新增角色存档字段，旧战报不重算。详见[神通设计与数值](monster-signatures/design.md)。

### 妖兽图鉴遭遇记录 V1

角色增加可选 `bestiary: { version: 1, seenIds: string[], historyVersion?: 1 }`。旧档缺省合法，按冻结旧物种与已过段落/通关做一次补偿，云端从本账号历史战报精确合并；历史标记与结果随CAS原子保存，本地覆盖前保留原文备份。新角色初始化为空并标记现行记录，状态克隆独立复制数组，本地与云端读取统一校验版本、成员、去重与字段范围。记录由共享权威遭遇结算写入，包含战败与随从；奖励失败与整批回滚时不写见闻。历练使用未占用的随机通道抽取本次物种，不扰动原有奖励随机序列。页面只消费状态和静态配置，不提供客户端解锁动作；掉落从秘境奖励表派生。详见[图鉴页规则与界面](bestiary-page/design.md)。


### 宗门玩法 V3（2026-12-08）

`MapProgress.expeditionRulesVersion=2` 标记30轮制。缺省旧50轮进度按15→10、30→20、50→30分段折算；非零首步至少保留1，待决奇遇和已领取宝箱原样对应保留，不发迁移奖励。已发布本地档读取应用同一共享迁移，并在首次写盘前备份原文。

炼器由 `engine/forging.ts` 与 `config/forging.json` 统一提供配方、材料、租火和品阶资格；`PlayerState.forging` 缺省为未拜师，旧强化和法宝投入保留。`growth.forging` 为立即权威动作，使用动作序号、报价及持久请求ID；本地/云端读取校验炼器字段。已发请求响应缺失时保留原请求，核对匹配回执才清队列，材料不足等正常条件变化返回409。

闭关按所选档位计入修为账本，并记录 `sect.retreatReceipt` 供弹窗读取；在线显示以权威回执为准。3秒倒计时仅为演出，不参与权威时间结算。差事毫秒余量存在活动差事的 `pendingMs`，历史多规则切换仅结一次完整已应用时间，离线封顶旧暂停会自动恢复，整数存储溢出保护仍保留。

### 2026-12-08 V4 权威事务补充

打造实例新增可选 `forgedRolls`，逐项万分比8000—12000，旧档缺省10000；克隆和物品流转深拷贝系数，战斗与属性来源共用计算。每日物资计数、地图每日扫荡次数和问鼎每日进度采用权威自然日键，历史最高保留。新购买/问鼎挑战与扫荡/地图扫荡与自动历练均保留请求ID，服务端恢复原请求回执；随机打造和自动历练必须位于请求末尾。共享引擎直接导入新的重放函数，避免Node/tsx运行时循环barrel快照失效。详见 `gameplay-v4/README.md`。

### 灵兽 V3 规则版本与迁移（2026-12-09）

保留 `petSystemVersion:2` 容器，以 `pets.rulesVersion:3` 和每只灵兽的 `v3` 进度区分规则。新客户端发送 `clientPetRulesVersion:3`；已升级档拒绝旧客户端写入。V2 存档使用确定性、幂等迁移，原灵兽快照留在 `v2Archive`，旧物品留存并提供显式兑换，本地另存迁移前备份。存在旧伙伴的档案仍需玩家显式确认迁入；确认成功即在同次事务切换到 V3，保留旧伙伴只读档案。

洗练、收服、解灵由服务端私有种子结算；报价只验证和预览，不提前抽取随机结果，随机动作必须是请求末项。动作编号、完整报价、存档版本、锁和原请求回执共同防止重复扣费及窥探重抽。十一属性和独立神识进入共享战斗引擎；既有 `CombatRuleHook`、世界层与转生扩展接口保持兼容。详见[实施与验收](pet-v3/implementation.md)。

# 账号登录注册与创建角色 V1 需求

> 状态：需求定稿，待开发
> 日期：2026-12-11
> 范围：登录注册合一、防刷号、创建角色（道号 / 编号 / 性别 / 头像）、移除本地单机模式、全量清档
> 后续依赖：剧情系统读取本需求产出的道号与性别

---

## 1. 背景与目标

后续要加入剧情，剧情需要称呼玩家（道号）并区分称谓（性别）。在此之前完成三件事：

1. 登录与注册合并成一个入口，降低新玩家门槛。
2. 首次进入游戏时创建角色：取道号、选性别、选头像。
3. 游戏改为**纯云端**：移除本地单机模式和全部本地存档逻辑，所有进度只存在服务器。

当前处于开发阶段，**本次清空所有存档（本地开发库 + 已部署服务器）**，不做任何旧数据兼容或迁移。

## 2. 决策记录

| # | 事项 | 结论 |
| --- | --- | --- |
| D1 | 登录注册 | 合一表单 + 「账号不存在时直接创建」勾选框；账号不存在时弹窗二次确认后才建号 |
| D2 | 道号唯一性 | **不唯一**，靠 `#编号` 区分重名 |
| D3 | 编号规则 | 全服递增玩家号，从 `10001` 开始，注册时由数据库分配，永不重复 |
| D4 | 性别 | 男 / 女，必选，创建后锁定 |
| D5 | 头像 | 从现有 NPC 头像中选；按性别只开放少年组（男 16、女 16） |
| D6 | 防刷号 | 设备号限制（单设备累计 10 个）+ IP 限制（单 IP 每 24 小时 10 个），两者都做 |
| D7 | Web 端 | 只在开发阶段使用，正式只发桌面端；Web 上设备号仅作开发调试 |
| D8 | 本地模式 | 直接移除，本地存档相关代码与数据全部删除 |
| D9 | 清档 | 本地开发库与已部署服务器都清空；迁移历史可重建基线 |
| D10 | 道号字符规则 | 2–8 个字符，只允许中文、英文字母和数字；暂不做敏感词过滤（默认方案，未另行确认） |
| D11 | 美术 | 本次全部使用现有素材或占位，不新出图；配色和风格必须与现有界面一致 |

## 3. 整体流程

```
启动游戏
  │
  ├─ 本地有有效登录凭证（7 天内）──→ 拉取账号资料
  │                                     ├─ 已创建角色 ──→ 大厅
  │                                     └─ 未创建角色 ──→ 创建角色页
  │
  └─ 无凭证 / 凭证失效 ──→ 登录页
        │
        ├─ 账号存在 + 密码正确 ──→（同上：大厅或创建角色页）
        ├─ 账号存在 + 密码错误 ──→ 提示「账号或密码错误」
        └─ 账号不存在
              ├─ 未勾「直接创建」──→ 提示「账号或密码错误」
              └─ 已勾「直接创建」──→ 确认弹窗「账号 xxx 尚未注册，是否以此账号开辟新洞府？」
                    ├─ 取消 ──→ 回到登录页，保留已填内容
                    └─ 确认 ──→ 注册（校验设备号与 IP 上限）──→ 创建角色页
```

关键约束：

- **没有登录就进不了游戏**。登录页是全屏关卡页，不是可关闭的弹窗。
- **没有角色就进不了大厅**。创建角色页同样全屏、不可跳过。
- 退出登录后回到登录页，不再有「本地单机体验」入口。

## 4. 界面规格

### 4.1 通用视觉要求

必须完全沿用现有视觉体系，不引入新色板或新组件风格：

- **色彩**：只用 `apps/web/src/styles/game-theme.css` 中已有的 token（`--bg-canvas`、`--bg-card`、`--accent-jade`、`--accent-gold`、`--accent-cinnabar`、`--text-primary` 等），昼夜主题都要正确。
- **字体**：标题用 `--font-scroll`（Noto Serif SC 宋体系），正文与输入框用无衬线体；数字（编号）用 `tabular-nums`。
- **组件**：按钮用 `SealButton`（主操作 `gold`，次操作 `ink`，确认类 `jade`，危险或错误 `cinnabar`）；容器用 `ScrollCard`；弹窗用 `ScrollModal`；状态标签用 `SealBadge`；错误提示用现有 `ActionNotice` / `floatText` 规范（见 `docs/ui-action-notices.md`）。
- **基调**：遵循 `docs/art_spec.md`，即「温润宣纸 + 玄墨留白 + 低饱和东方传统色」。不用荧光色、大面积纯黑或高饱和渐变。
- **适配**：手机竖屏 375px 与桌面横屏 1280px 及以上都必须完整可用，无横向滚动、无遮挡。
- **动效**：入场用淡入或轻微上移；遵守现有「减少动态」偏好与 `prefers-reduced-motion`。
- **无障碍**：表单字段有 label；错误信息用 `role="alert"`；可用键盘完成全部流程（Tab 切换、Enter 提交、Esc 关闭确认弹窗）。

### 4.2 登录页（全屏）

**背景**：占位使用现有 `assets/lobby_bg.webp`，叠一层半透明宣纸蒙版（`--bg-canvas` 70%–80% 透明度），夜间改深墨蒙版。

**布局**：居中一张 `ScrollCard`，桌面宽约 420px，手机左右各留 16px 边距。

| 区域 | 内容 |
| --- | --- |
| 标题 | 「川国修仙录」，宋体大字；下方一行副题，如「登入云籍，续写仙途」 |
| 账号 | 输入框，3–32 位字母、数字、下划线，`autocomplete="username"` |
| 密码 | 输入框，10–64 位，`autocomplete="current-password"`，带显示/隐藏切换 |
| 勾选框 | 「账号不存在时直接创建」，**默认勾选**，样式与现有表单一致 |
| 主按钮 | `SealButton gold`「登入云籍」，提交中显示「正在连接」并禁用 |
| 规则提示 | 小字：账号与密码的长度规则 |
| 错误区 | 表单下方，朱砂色文字 |
| 线路设置 | 折叠区「线路设置」，内含现有的后端服务器地址输入与保存（从设置弹窗迁移过来）。正式包可隐藏，开发阶段保留 |
| 底部 | 版本号小字 |

**建号确认弹窗**（`ScrollModal`）：

- 标题：「开辟新洞府」
- 正文：「账号 **xxx** 尚未注册。确认以此账号创建新角色？」，账号名用强调色显示，便于玩家发现拼写错误。
- 按钮：`jade`「确认创建」、`ink`「返回修改」。
- 注册失败（设备上限、IP 上限、账号被占）时关闭弹窗，把错误显示在登录页错误区。

**错误文案**：

| 情况 | 文案 |
| --- | --- |
| 账号或密码错误 | 账号或密码错误 |
| 设备注册已达上限 | 此设备已开辟 10 个洞府，无法再注册新账号 |
| IP 当日注册过多 | 今日此网络注册次数过多，请明日再试 |
| 账号已被占用（并发注册） | 该账号已被注册，请换一个 |
| 账号被封禁 | 账号当前不可用 |
| 网络失败 | 无法连接服务器，请检查线路设置或稍后重试 |
| 客户端版本过旧 | 沿用现有 426 文案 |
| 请求过于频繁 | 操作过于频繁，请稍后再试 |

### 4.3 创建角色页（全屏）

**背景**：同登录页。

**布局**：
- 桌面（≥1024px）：左右两栏。左栏是大头像预览、道号预览和性别标签；右栏是表单。
- 手机：上下排列。顶部是头像预览，下面依次是道号输入、性别切换、头像网格；底部「踏入仙途」按钮吸底，不随内容滚走。

| 区域 | 内容 |
| --- | --- |
| 标题 | 「定道号 · 入仙途」 |
| 道号输入 | 2–8 字符，实时显示字数与校验结果；输入框右侧显示灰色的 `#10234`（注册时已分配的编号），让玩家知道最终显示效果 |
| 性别 | 两枚印章式切换按钮「男修」「女修」，选中态 `jade`，未选 `ink`；默认不选，必须手动选择 |
| 头像网格 | 根据性别显示 16 张少年头像；手机 4 列，桌面 4 列（右栏内）；选中态加金色描边和角标；未选性别时网格显示提示「请先选择性别」 |
| 预览 | 大头像 + 「道号#编号」+ 性别标签，随输入实时更新 |
| 锁定提示 | 小字：「性别创建后不可更改」 |
| 提交 | `SealButton gold`「踏入仙途」，道号、性别、头像都有效时才可点 |

切换性别时清空已选头像，因为两组头像不通用。

提交成功后进入大厅，可以加一段简短的淡入过渡。剧情开场以后接在这里，本次不做。

### 4.4 系统设置弹窗改造（现有 `AuthModal` 的设置部分）

- **删除**：账号密码表单、「创建新账号」切换、「本地单机体验」按钮、「本地单机存档仍保留在此设备」等文案、本地保存分支。
- **新增账号卡片**：小头像 + 「道号#编号」+ 性别 + 登录账号名（小字）。
- **保留**：同步状态条（「手动保存」改为「立即同步」，只走云端）、昼夜主题、战斗演出动态。
- **新增**：`SealButton cinnabar`「退出登录」。如有待同步操作，先提示「还有 N 项未同步，确认退出？」，确认后先尝试同步再退出，然后回到登录页。
- 服务器地址设置迁到登录页的「线路设置」，设置弹窗不再提供。

### 4.5 大厅与其他身份展示

- 所有显示「本地单机」的地方（`Lobby.tsx` 的 `SystemBar`、`LobbyTopbar` 读屏文字等）改为显示道号。
- 大厅顶栏左侧可加一个小头像 + 道号徽记，点击打开系统设置。这项为可选，是否加入由界面实现方根据现有顶栏空间决定，不得挤压资源栏。

### 4.6 占位素材清单

| 用途 | 占位方案 | 正式素材（后续） |
| --- | --- | --- |
| 登录 / 创角背景 | `assets/lobby_bg.webp` + 宣纸蒙版 | 专属登录插画 |
| 玩家头像 | `assets/npc/npc_youth_m1–16.webp`、`npc_youth_f1–16.webp` | 玩家专属头像组 |
| 标题字 | 宋体文字 | 书法标题图 |
| 性别印章 | 文字版 `SealButton` | 印章图标 |

## 5. 数据模型

### 5.1 `User` 表变更（Prisma）

```prisma
model User {
  id               String   @id @default(uuid())
  username         String   @unique
  passwordHash     String
  status           String   @default("active")
  playerNo         Int      @unique @default(autoincrement())  // 编号，序列从 10001 开始
  displayName      String?                                       // 道号，未创角时为空
  gender           String?                                       // 'male' | 'female'
  avatarId         String?                                       // 如 'npc_youth_m3'
  profileCreatedAt DateTime?
  registerDeviceId String                                        // 注册时的设备号
  registerIp       String                                        // 注册时的 IP（服务端从请求读取）
  createdAt        DateTime @default(now())
  // ... 其余关系保持
  @@index([registerDeviceId])
  @@index([registerIp, createdAt])
}
```

- 迁移 SQL 里执行 `ALTER SEQUENCE "User_playerNo_seq" RESTART WITH 10001;`。
- 编号在注册时就分配，即使玩家没创角也占号，允许出现空号。

### 5.2 头像配置（共享静态配置）

新增 `packages/shared/config/playerAvatars.json`，遵循数据驱动约定：

```json
{
  "male":   ["npc_youth_m1", "...", "npc_youth_m16"],
  "female": ["npc_youth_f1", "...", "npc_youth_f16"]
}
```

前端据此渲染头像网格（路径为 `/assets/npc/{id}.webp`），服务端据此校验「头像属于所选性别」。以后换成正式头像只改这份配置。

### 5.3 道号校验（共享纯函数）

在 `packages/shared` 新增 `validateDisplayName(name): { ok: true; value: string } | { ok: false; reason: string }`，前后端共用：

- 去掉首尾空白后长度为 2–8（按字符数计算，一个汉字算 1）。
- 只允许 `\p{Script=Han}`、`[A-Za-z0-9]`。
- 不做唯一性检查。

### 5.4 共享类型

`packages/shared` 新增 `PlayerProfile`：

```ts
interface PlayerProfile {
  playerNo: number;
  displayName: string;
  gender: 'male' | 'female';
  avatarId: string;
}
```

给 UI 和后续剧情使用的显示名统一为 `${displayName}#${playerNo}`，提供一个 `formatPlayerTag(profile)` 工具函数。

## 6. 接口契约

所有接口保留现有的客户端版本校验（`clientSkillSystemVersion` 等 426 逻辑）。

### 6.1 `POST /api/auth/login`

请求：

```json
{ "username": "abc", "password": "**********", "createIfMissing": true, "...版本字段": "..." }
```

响应：

| 状态 | 条件 | 返回 |
| --- | --- | --- |
| 200 | 登录成功 | `{ token, user: { id, username }, profile: PlayerProfile \| null, version }` |
| 401 | 密码错误；或账号不存在且 `createIfMissing` 为 false | `{ message: '账号或密码错误' }` |
| 404 | 账号不存在且 `createIfMissing` 为 true | `{ code: 'ACCOUNT_NOT_FOUND' }`，**不建号**，由前端弹确认 |
| 403 | 账号停用 | `{ message: '账号当前不可用' }` |

说明：404 会暴露「账号是否存在」，这是为了做二次确认有意接受的取舍，频率由现有每分钟 10 次的限流兜底。

### 6.2 `POST /api/auth/register`

请求：`{ username, password, deviceId, ...版本字段 }`

| 状态 | 条件 | 返回 |
| --- | --- | --- |
| 200 | 成功 | 同 login，`profile` 为 `null` |
| 400 | 参数不合法；`deviceId` 不是 UUID | `{ message }` |
| 403 | 该设备累计注册数 ≥ 10 | `{ code: 'DEVICE_LIMIT' }` |
| 429 | 该 IP 最近 24 小时注册数 ≥ 10 | `{ code: 'IP_DAILY_LIMIT' }` |
| 409 | 用户名已存在 | `{ code: 'USERNAME_TAKEN' }` |

- **注册时不再创建初始存档**，存档改到创角时创建（见 6.4），避免创角前就开始累计挂机时间。
- 上限检查与建号要放在同一事务里，或用 Redis 锁按 `deviceId` / IP 串行，防止并发请求突破上限。
- IP 从 `req.ip` 读取，沿用现有 `trustProxy` 配置，不信任客户端上报。
- 时间窗用服务端时间。

### 6.3 `GET /api/auth/me`

在现有返回里增加 `profile: PlayerProfile | null`。

### 6.4 `POST /api/profile`（创建角色，一次性）

请求：`{ displayName, gender, avatarId }`，需要登录。

| 状态 | 条件 | 返回 |
| --- | --- | --- |
| 200 | 成功 | `{ profile, version }`，同时创建初始存档 |
| 400 | 道号不合法 / 性别非法 / 头像不属于该性别 | `{ message }` |
| 409 | 已创建过角色 | `{ code: 'PROFILE_EXISTS' }` |

角色写入和初始存档创建在同一事务内完成。

### 6.5 其余游戏接口

所有同步类接口在 `authenticate` 之后增加检查：未创角的账号返回 `428 { code: 'PROFILE_REQUIRED' }`，前端收到后跳转到创建角色页。

### 6.6 限制开关

服务端新增环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `REGISTER_LIMITS_ENABLED` | 生产 `true`，`.env.example` 中写 `false` | 关闭后跳过设备号与 IP 上限，供开发和 e2e 使用 |
| `REGISTER_DEVICE_LIMIT` | `10` | 单设备累计注册上限 |
| `REGISTER_IP_DAILY_LIMIT` | `10` | 单 IP 每 24 小时注册上限 |

## 7. 设备号

| 端 | 生成与保存 |
| --- | --- |
| 桌面端（Tauri） | 新增 Rust 命令 `device_id`：首次调用时生成 UUID v4，写入应用数据目录下的 `device_id` 文件，之后都读这个文件。前端通过 `invoke('device_id')` 获取 |
| Web（仅开发） | `localStorage` 键 `xianxia-device-id`，首次生成 UUID v4 |

- 只用随机 UUID，**不采集任何硬件信息**。
- 设备号只在注册时上报；登录不需要。
- 明确局限：设备号由客户端上报，可以被伪造，只能挡住普通玩家随手开小号；IP 上限是服务端的兜底。

## 8. 移除本地单机模式

### 8.1 删除或改造清单

| 文件 / 模块 | 处理 |
| --- | --- |
| `apps/web/src/stores/localSave.ts` | 删除 |
| `apps/web/src/stores/indexedLocalSave.ts` | 删除 |
| `apps/web/src/stores/localClock.ts` | 删除（确认云端时钟不依赖后再删） |
| `apps/web/src/components/LocalSaveNotice.tsx` | 删除 |
| `apps/web/src/components/LocalLoop.tsx` | 删除本地专用逻辑；`OfflineReport`、`DevDebugger` 如在线模式仍在用，需迁出保留 |
| `apps/web/src/stores/gameStore.ts` | 删除 `saveLocal`、本地存档读写、`localSaveProblem`、`storageMessage` 等本地分支，初始状态改为「等待云端加载」 |
| `apps/web/src/App.tsx` | 加入登录 / 创角关卡；删除本地存档恢复、`startLocalClock` 等 |
| `apps/web/src/components/AuthModal.tsx` | 按 4.4 改造 |
| `apps/web/src/components/Lobby.tsx` | 「本地单机」文案改为道号 |
| `apps/web/src/pages/SectPage.tsx` 等 | 清理对本地存档的引用 |
| `apps/web/src/services/syncClient.ts` | 去掉本地 / 在线切换路径，登出后回到登录页；`authenticate` 改为按第 6 节的新契约 |
| 相关单元测试 | 删除只测本地存档的用例（如 `localLoop`、`localClock`、`*Persistence`、`gongfaLocalIsolation` 等）；仍有价值的业务断言改成基于云端状态 |
| e2e（约 77 个 spec，大量依赖本地模式） | 新增公共夹具：启动隔离测试服务器 → 注册 → 创角 → 进入大厅，所有 spec 改用这个夹具 |

### 8.2 客户端启动清理

新版本首次启动时一次性清掉旧的本地数据，然后再也不写这些数据：

- `localStorage` 中所有以 `xianxia-local-save` 开头的键，以及 `xianxia-local-recovery-v1`、`xianxia-local-save-backend`。
- IndexedDB 数据库 `xianxia-local-save`。
- 保留：`xianxia-ui-prefs`（界面偏好）、`xianxia-api-base-url-v1`（线路）、`xianxia-device-id`、`xianxia-online-session-v1`（登录凭证，清档后旧凭证会被服务端拒绝，自然回到登录页）。
- 演出相关的临时键（如 `xianxia-tribulation-*`、`xianxia-breakthrough-celebration`）需逐个检查：有在线流程依赖的保留，只服务本地模式的删除。

## 9. 清档方案

### 9.1 迁移基线重建

因为全部数据清空，把 `apps/server/prisma/migrations/` 下现有的 8 个迁移合并成一个新的初始迁移，包含第 5 节的新字段。同时评估 `CultivationMigration`、`QiEconomyMigration` 等「旧存档升级」表和相关服务端代码在清档后是否还需要：不再需要的一并删除，需要保留的写明原因。

### 9.2 本地开发库

```sh
DATABASE_URL=postgresql://xianxia:local_password@127.0.0.1:5432/xianxia pnpm --filter server exec prisma migrate reset --force
```

### 9.3 已部署服务器

迁移历史重建后，旧库无法直接 `migrate deploy`，必须清空数据库卷：

```sh
# 在服务器仓库目录，先按 DEPLOY_MAC_DEV.md 备份一次（留档用）
./scripts/backup-local-db.sh
docker compose --env-file .env -f docker/docker-compose.yml down
docker volume rm <项目名>_postgres-data      # 以 docker volume ls 实际名称为准
docker compose --env-file .env -f docker/docker-compose.yml up -d --build --wait
curl --fail http://127.0.0.1/health
```

Redis 中的锁和限流数据可以一并清空。服务器清档是不可逆操作，**由用户确认时间后再执行**，执行前必须先备份。

## 10. 测试要求

### 10.1 共享与服务端单元测试

- `validateDisplayName`：边界长度（1、2、8、9）、全角空格、表情、混合中英文。
- `playerAvatars.json`：每个 id 都有对应文件；男女组互不重叠。
- login：账号存在 / 不存在 × `createIfMissing` 真 / 假，四种组合的状态码。
- register：设备第 10 个成功、第 11 个返回 403；IP 24 小时内第 11 个返回 429，超过 24 小时恢复；开关关闭时不限制；并发 20 个请求同一设备，最终成功数不超过上限。
- profile：重复创建返回 409；头像与性别不匹配返回 400；创建后初始存档存在。
- 同步接口：未创角返回 428。
- 编号：第一个账号为 10001，依次递增。

### 10.2 前端与 e2e

- 新账号完整流程：登录页 → 确认弹窗 → 创角 → 大厅，大厅显示「道号#编号」。
- 拼错账号名时出现确认弹窗，点「返回修改」后不建号，表单内容保留。
- 不勾「直接创建」时，不存在的账号只提示「账号或密码错误」。
- 未创角时刷新页面，仍停在创角页。
- 切换性别时清空已选头像。
- 退出登录后回到登录页，再登录直接进大厅。
- 旧本地存档键在启动后被清除。
- 375px 与 1280px 两种视口，昼夜两种主题下截图核验登录页、确认弹窗、创角页和设置弹窗。

### 10.3 验收命令

- `pnpm typecheck`、`pnpm test` 全部通过。
- e2e 使用隔离端口和测试数据库，不碰用户的 `http://localhost:5190` 日常入口。

## 11. 验收清单

- [ ] 启动后未登录只能看到登录页，不存在任何本地游玩入口
- [ ] 登录注册合一，账号不存在时二次确认才建号
- [ ] 设备号与 IP 两种上限都在服务端生效，可通过环境变量关闭
- [ ] 创角页可完成道号、性别、头像设置，性别锁定，头像随性别切换
- [ ] 道号可以重名，显示为「道号#编号」，编号从 10001 起递增
- [ ] 系统设置显示账号卡片，可退出登录，不再有本地存档相关内容
- [ ] 本地存档代码、测试和浏览器数据全部移除
- [ ] 迁移基线重建，本地开发库已重置
- [ ] 视觉与现有界面一致，375px / 1280px、昼夜主题均通过截图核验
- [ ] typecheck、单元测试、e2e 全部通过
- [ ] 已部署服务器清档（单独确认时间后执行）

## 12. 不在本次范围

- 剧情系统和开场剧情（本需求只提供道号和性别）
- 修改道号、修改头像（以后可做成消耗道具的功能）
- 找回密码、绑定手机或邮箱、第三方登录
- 敏感词过滤
- 正式头像与登录插画美术
- 好友、搜索玩家（编号已为此预留）

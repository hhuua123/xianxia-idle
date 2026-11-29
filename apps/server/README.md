# Ticket 4.1 本地服务与验证

需要 Node.js 22、pnpm、PostgreSQL 16 和 Redis 7。生产入口只使用 Prisma / Redis，不会降级到内存存档。

在仓库根目录执行：

```sh
pnpm install
docker compose -f apps/server/compose.yml up -d --wait
cp apps/server/.env.example apps/server/.env
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

把生成的随机串填入 `.env` 的 `JWT_SECRET`；此文件被 Git 忽略。示例 Compose 只绑定本机，账号密码仅用于本地开发。已有 PG / Redis 时可直接配置自己的连接地址，跳过 Compose。

```sh
pnpm --filter server db:migrate
pnpm dev:server
# 另一个终端
pnpm dev:web
```

Vite 默认代理 `/api` 到 `http://127.0.0.1:3000`，可用 `API_PROXY_TARGET` 覆盖。构建运行使用 `pnpm --filter server build`、`pnpm --filter server start`。生产静态站点需把同源 `/api` 转发给 Fastify；本 Ticket 不执行部署。

## 协议与安全边界

- `POST /api/auth/register` / `login` 接收 `{ username, password }`，返回 JWT、用户摘要和当前版本；`GET /api/auth/me` 验证身份。密码使用 bcrypt cost 12，JWT 有效期 7 天；认证端点每 IP 每分钟 10 次，通用每分钟 120 次。
- `POST /api/sync` 带 `Authorization: Bearer …`，请求严格为 `{ baseVersion, actions }`。动作全集见 `packages/shared/types/sync.ts`；拒绝额外 state、时间、seed、roll 等字段。
- Redis 锁租约 30 秒，UUID 所有者 + Lua 比较释放；PG 事务中的版本 CAS 是租约过期后的最终防线。存档、递增版本与 nonce、流水、快照原子提交。
- 时间仅取服务端，未满整秒的 `pendingMs` 在数据库中原子保留（0–999），不接受客户端上报；离线封顶丢弃超额整秒、保留毫秒余量。成功响应携带余量供前端推演衔接。离线最多 86400 秒；跨日精力、俸禄重置取服务端日历。服务端强随机密钥与递增 nonce 经 HMAC 派生每次动作种子，密钥和 nonce 不下发客户端。
- 每批最多 100 个动作。概率动作必须是批次最后一个（前端会立即同步并等待回执），防止在随机结果后故意安排非法动作，以回滚整批来免费探测结果。合法的随机失败仍消耗资源并提交版本。
- `409` 返回新版本与权威存档，客户端撤销未确认批次；`422` 记录风控，整批不入账并纠偏。`423`、`429`、网络故障或 `5xx` 保留队列和原版本，自动请求按 6/12/24/30 分钟退避；`Retry-After` 可延长冷却（最多 30 分钟）。每次发起请求都会推进下一次自动请求期限，切回前台不能越过故障冷却；丢响应后重试通过版本冲突防止重复消费。
- 关键动作等待权威回执；普通分配/升级/装配可本地预演并排队。每秒推演没有请求；登录、恢复前台、手动保存、关键动作和 6 分钟心跳触发同步。桥接器每 10 秒检查是否到期，本身不发送请求；正常无操作 30 分钟同步不超过 6 次。页面隐藏期间停发心跳，避免分段结算绕过离线封顶；恢复前台后按认证状态和故障冷却条件统一同步。
- `401/403` 持久设置 `needsReauth`，暂停心跳、前台恢复和刷新后的自动请求；成功重新登录后解除。待提交队列及原版本始终保留，用户仍可点击“手动保存”明确重试。
- 登录先同步再启用操作，本地单机与云端缓存分离；在线禁用开发调试器。账号切换不导入本地数值。Token 存于本机 localStorage，退出时移除。

## 检查

```sh
pnpm typecheck
pnpm test
pnpm --filter web build
pnpm --filter server build
pnpm --filter web test:browser
REDIS_TEST_URL=redis://127.0.0.1:6379 pnpm --filter server test:redis
PG_TEST_URL=postgresql://xianxia:local_password@127.0.0.1:5432/xianxia REDIS_TEST_URL=redis://127.0.0.1:6379 pnpm --filter server test:integration
```

浏览器测试需要先安装 Playwright Chromium（`pnpm --filter web exec playwright install chromium`），也可使用本机 Chrome：`PLAYWRIGHT_CHANNEL=chrome pnpm --filter web test:browser`。

常规测试使用原子 CAS 内存适配器及 Fastify HTTP 注入，覆盖时间篡改、非法批次回滚、双开消费、Redis 租约失效后的 DB 版本保护、快照、登录、重试、低频请求。浏览器测试会启动独立的内存测试 HTTP 服务（3184）和 Vite（5184），覆盖手机/桌面、双主题、注册、随机回执、断网与刷新恢复；不依赖生产数据。`test:redis` 必须显式指定测试 Redis，验证真实 NX、TTL 与旧持有者安全释放。

`test:integration` 只使用显式测试地址，不回退到 `DATABASE_URL`。每次创建随机独立 schema，执行完整迁移并在结束后删除；Redis 仅清理该次测试产生的锁键。覆盖真实风控落库、32 路并发、租约失效下的 8 路 CAS、审计/快照写入故障回滚、毫秒分批守恒、余量范围约束与默认值。测试数据库账号须有创建 schema 的权限。不要使用生产服务作为测试地址。

`.github/workflows/sync-security.yml` 在 PR 和 main 推送时以 PostgreSQL 16 / Redis 7 运行上述安全回归、类型检查、单元测试和双端构建。浏览器回归仍可用前述命令单独执行。

Prisma migration 位于 `prisma/migrations/`。本次新增 `saves.pendingMs` 列（旧记录默认 0）；启动更新后的服务前先执行 `pnpm --filter server db:migrate`。

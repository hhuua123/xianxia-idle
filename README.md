# xianxia-idle

一个文字修仙游戏，用于学习多Agent协作开发的试手之作，游戏内容学习借鉴于修真风云录

## 开发指南

全栈 TypeScript Monorepo（pnpm workspace）：

- `packages/shared` —— 前后端共享的纯函数引擎与数据驱动配置（境界 / 寿元 / 渡劫 / PRNG）
- `apps/web` —— React 19 + Vite + Tailwind 多端前端
- `apps/server` —— Fastify 后端

```bash
pnpm install        # 安装依赖
pnpm typecheck     # 全仓类型检查
pnpm test          # 运行 Vitest 单元测试
pnpm dev:web       # 启动前端开发服务器 (Vite)
pnpm dev:server    # 启动后端开发服务器 (tsx + Fastify)
```

设计规范见 `docs/`（GDD / ARCHITECTURE / ART_SPEC / ACCEPTANCE），开发须遵循 `docs/architecture.md` 第 7 节编码红线。

### 修为节奏 V1.2 开发验收

在仓库根目录安装依赖后，运行 `pnpm dev:cultivation-v12` 启动 5173 端口。使用独立浏览器配置或无痕窗口从新单机存档进入。该命令明确注入固定开发切点 T0（2020-01-01 UTC）与 T1（2020-01-02 UTC）。普通 `pnpm dev:web` 沿用已有配置，两个变量留空的新单机档走历史规则。

联机验收使用隔离的 PostgreSQL 和 Redis，配置 `apps/server/.env` 的连接和开发 JWT 后执行 `pnpm --filter server db:migrate`，再用独立终端运行 `pnpm dev:server:cultivation-v12` 和 `pnpm dev:cultivation-v12`。新云籍在出生时直接使用启用规则，第一次同步从真实创建时间结算。

浏览器可复跑 `PLAYWRIGHT_CHANNEL=chrome pnpm test:browser:cultivation-v12`。该用例从空浏览器存档开始，使用可控时钟推进四段教学，调用正常界面和共享结算。正式曲线与两次迁移见 `pnpm --filter @xianxia/shared test cultivationV12`。生产切点和旧投入补偿由发布决策确定。

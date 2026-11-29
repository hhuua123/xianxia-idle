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

import Fastify from 'fastify';
import { SHARED_VERSION, TIME } from '@xianxia/shared';

/**
 * Ticket 1.1 最小可启动空壳：
 * 仅提供 GET /health 健康检查并验证 @xianxia/shared 引用链路。
 * 同步协议、防作弊校验与 Prisma 存档模型在 Phase 4 按派单接入。
 */
const app = Fastify({ logger: true });

app.get('/health', async () => ({
  status: 'ok',
  service: 'xianxia-idle-server',
  sharedVersion: SHARED_VERSION,
  timeConstants: TIME,
}));

const port = Number(process.env.PORT ?? 3000);

app
  .listen({ port, host: '0.0.0.0' })
  .then((address) => {
    app.log.info(`服务已启动：${address}`);
  })
  .catch((err) => {
    app.log.error(err);
    process.exit(1);
  });

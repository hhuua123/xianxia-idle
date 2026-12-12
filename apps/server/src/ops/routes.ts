import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { syncRequestSchema, type Gift } from '@xianxia/shared';
import type { SyncService } from '../services/sync';
import { type OpsSettings } from './settings';
import { readCatalog, registerFeed } from './catalog';
import { commandSchema, execute, OpsError, plan, type Operator, type Plan } from './commands';
import { details, players, report } from './read';

const actorId = (req: FastifyRequest) => (req.user as { sub: string }).sub;
const hash = (s: string) => createHash('sha256').update(s).digest();
const uuid = z.uuid();
const options = z.strictObject({ key: z.string().max(512).optional() });
const pageQuery = z.object({
  q: z.string().max(64).default(''),
  filter: z.enum(['all', 'active', 'frozen', 'pending']).default('all'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  size: z.coerce.number().int().min(1).max(50).default(12),
});
const confirmation = z.strictObject({ token: z.uuid(), count: z.int().nonnegative(), confirmUsername: z.string().max(32).optional() });
export async function registerOperations(
  app: FastifyInstance,
  settings: OpsSettings,
  auth: preHandlerAsyncHookHandler,
  service: SyncService,
  secret: string,
) {
  const { db, origin, operators, demo } = settings;
  const catalog = readCatalog(settings.catalog);
  registerFeed(app, db, catalog, secret, auth);
  await app.register(async (api) => {
    api.setErrorHandler((e, req, reply) => {
      if (e instanceof OpsError) return reply.code(e.status).send({ message: e.message });
      if (e instanceof z.ZodError)
        return reply.code(400).send({ message: '请核对输入、玩家编号、附件种类和数量' });
      const failure = e as { statusCode?: number; code?: string };
      if (failure.statusCode && failure.statusCode < 500)
        return reply.code(failure.statusCode).send({ message: '请求无效或操作频繁，请稍后再试' });
      req.log.error({ code: failure.code }, 'operations error');
      return reply.code(500).send({ message: '操作失败，请刷新后重试' });
    });
    api.addHook('onRequest', async (_req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
    });
    registerMailbox(api, db, auth, service);
    if (!origin || (!demo && !operators.length)) return;
    const sessions = new Map<string, Operator & { expires: number }>();
    const pending = new Map<string, { expires: number; plan: Plan }>();
    const tokenOf = (r: FastifyRequest) => r.headers.authorization?.replace(/^Bearer /, '') ?? '';
    const get = (req: FastifyRequest) => {
      const user = sessions.get(tokenOf(req));
      if (!user || user.expires < Date.now()) throw new OpsError('管理会话已失效，请重新登录', 401);
      return { role: user.role, actor: user.actor };
    };
    await api.register(
      async (ops) => {
        ops.addHook('onRequest', async (req) => {
          // Require same-origin POSTs and a custom header (also on GET). No cookie credentials.
          if (
            req.headers['x-ops-client'] !== 'console' ||
            (req.method === 'POST' && req.headers.origin !== origin) ||
            (req.headers.origin && req.headers.origin !== origin) ||
            (demo && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip))
          )
            throw new OpsError('管理来源不受信任', 403);
          for (const [id, s] of sessions)
            if (s.expires <= Date.now()) {
              sessions.delete(id);
              pending.delete(id);
            }
          for (const [id, p] of pending) if (p.expires <= Date.now()) pending.delete(id);
          if (req.routeOptions.url !== '/api/ops/login') get(req);
        });
        ops.post('/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
          const { key } = options.parse(req.body);
          const identity =
            demo && !key
              ? { role: 'admin' as const, actor: '本地管理员' }
              : operators.find((o) => key && timingSafeEqual(hash(o.key), hash(key)));
          if (!identity) throw new OpsError('请输入有效的管理密钥', 401);
          const token = randomBytes(32).toString('hex');
          if (sessions.size >= 500) throw new OpsError('会话已满', 429);
          const { actor, role } = identity;
          await db.opsAudit.create({
            data: { actor, action: '登录', title: '登录管理后台', reason: '身份验证通过', detail: { role } },
          });
          sessions.set(token, { actor, role, expires: Date.now() + 3600000 });
          return { token };
        });
        ops.post('/logout', async (req) => {
          const token = tokenOf(req);
          pending.delete(token);
          sessions.delete(token);
          return { ok: true };
        });
        if (demo)
          ops.post('/demo', async (req) => {
            if (get(req).role !== 'admin') throw new OpsError('仅限本地管理员', 403);
            return demo;
          });
        ops.get('/art/:version', async (req) => {
          const version = (req.params as { version: string }).version;
          const rows = catalog.artwork.get(version);
          if (!rows) throw new OpsError('当前签名包已不可用', 404);
          return rows;
        });
        ops.get('/report', async (req) => report(db, catalog, get(req), !!demo));
        ops.get('/players', async (req) => {
          const { q, filter, page, size } = pageQuery.parse(req.query);
          return players(db, q, filter, page, size);
        });
        ops.get('/players/:no', async (req) => {
          const no = z.coerce
            .number()
            .int()
            .positive()
            .max(2147483647)
            .parse((req.params as { no: string }).no);
          const result = await details(db, no);
          if (!result) throw new OpsError('找不到此玩家', 404);
          await db.opsAudit.create({
            data: {
              actor: get(req).actor,
              action: '查询',
              title: '查看玩家 #' + no,
              reason: '查阅角色存档',
              detail: { playerNo: no },
            },
          });
          return result;
        });
        ops.get('/campaigns/:id', async (req) => {
          const id = uuid.parse((req.params as { id: string }).id);
          const { page, size, q } = pageQuery.parse(req.query);
          const where = {
            campaignId: id,
            ...(q
              ? {
                  user: {
                    playerNo: z.coerce.number().int().positive().max(2147483647).parse(q.replace(/^#/, '')),
                  },
                }
              : {}),
          };
          const [total, rows] = await Promise.all([
            db.opsDelivery.count({ where }),
            db.opsDelivery.findMany({
              where,
              select: {
                rank: true,
                user: { select: { playerNo: true, displayName: true } },
                claimedAt: true,
                offeredAt: true,
                readAt: true,
              },
              take: size,
              skip: (page - 1) * size,
              orderBy: { rank: 'asc' },
            }),
          ]);
          return { total, rows };
        });
        ops.post('/preview', async (req) => {
          const command = commandSchema.parse(req.body);
          if (command.action === 'deleteAccount' && demo && command.username === demo.username)
            throw new OpsError('本地试玩入口账号不能删除', 403);
          const prepared = await plan(db, catalog, get(req), command);
          pending.set(tokenOf(req), { plan: prepared, expires: Date.now() + 120000 });
          return prepared.review;
        });
        ops.post('/commit', async (req) => {
          const { token, count, confirmUsername } = confirmation.parse(req.body),
            id = tokenOf(req);
          const item = pending.get(id);
          if (
            !item ||
            item.plan.review.token !== token ||
            item.plan.review.count !== count ||
            item.expires <= Date.now()
          )
            throw new OpsError('预览已失效，请核对人数并重新预览');
          const command = item.plan.command;
          if (command.action === 'deleteAccount' && confirmUsername !== command.username)
            throw new OpsError('请输入完整账号名确认删除', 400);
          pending.delete(id);
          return execute(db, catalog, get(req), item.plan);
        });
      },
      { prefix: '/api/ops' },
    );
  });
}

const activeMail = () => ({ kind: { in: ['mail', 'notice'] }, status: 'active', expiresAt: { gt: new Date() } });
export async function inboxAttention(db: PrismaClient, userId: string) {
  const row = await db.opsDelivery.findFirst({
    where: {
      userId, campaign: activeMail(),
      OR: [{readAt: null}, {claimedAt: null, campaign: {kind: 'mail', gifts: {not: []}}}],
    },
    select: {id: true},
  });
  return !!row;
}

function registerMailbox(
  api: FastifyInstance,
  db: PrismaClient,
  auth: preHandlerAsyncHookHandler,
  service: SyncService,
) {
  const active = activeMail;
  api.get('/api/inbox', { preHandler: auth }, async (req) => {
    const rows = await db.opsDelivery.findMany({
      where: { userId: actorId(req), campaign: active() },
      orderBy: { campaign: { createdAt: 'desc' } },
      select: {
        id: true,
        readAt: true,
        claimedAt: true,
        campaign: {
          select: { title: true, body: true, gifts: true, kind: true, createdAt: true, expiresAt: true },
        },
      },
    });
    return rows.map(({ campaign, ...delivery }) => ({ ...delivery, ...campaign }));
  });
  api.post('/api/inbox/:id/read', { preHandler: auth }, async (req) => {
    const id = uuid.parse((req.params as { id: string }).id);
    const readAt = new Date();
    await db.opsDelivery.updateMany({
      where: { id, userId: actorId(req), readAt: null, campaign: active() },
      data: { readAt },
    });
    return { ok: true, readAt };
  });
  api.post('/api/inbox/:id/claim', { preHandler: auth }, async (req) => {
    const id = uuid.parse((req.params as { id: string }).id),
      userId = actorId(req);
    const request = syncRequestSchema.parse(req.body);
    if (request.actions.length || request.qiRequestId) throw new OpsError('领取时不能提交其他操作', 400);
    const row = await db.opsDelivery.findFirst({
      where: { id, userId, claimedAt: null, campaign: { ...active(), kind: 'mail' } },
      select: { campaignId: true, campaign: { select: { gifts: true } } },
    });
    if (!row) throw new OpsError('邮件已失效或已经领取');
    const result = await service.sync(userId, request, {
      deliveryId: id,
      campaignId: row.campaignId,
      gifts: row.campaign.gifts as Gift[],
    });
    if (result.status !== 200) throw new OpsError(result.body.message ?? '存档已改变，请刷新邮件', result.status);
    return { version: result.body.version };
  });
}

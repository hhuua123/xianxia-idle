import Fastify from 'fastify';
import { ATTRIBUTE_RULES_VERSION, QI_ECONOMY_RULES_VERSION, QI_SYNC_PROTOCOL, SKILL_SYSTEM_VERSION } from '@xianxia/shared';
import jwt from '@fastify/jwt';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { hash, compare } from 'bcryptjs';
import { z } from 'zod';
import { SyncService } from './services/sync';
import type { CultivationPolicy } from './services/cultivationPolicy';
import type { Storage, SyncLock } from './services/storage';
import type Redis from 'ioredis';
const credentials = z.strictObject({
  clientSkillSystemVersion: z.literal(SKILL_SYSTEM_VERSION),
  clientQiV2: z.literal(2).optional(),
  clientQiEconomyRulesVersion: z.literal(QI_ECONOMY_RULES_VERSION).optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(32)
    .regex(/^[a-z0-9_]+$/),
  password: z
    .string()
    .min(10)
    .max(64)
    .refine((p) => Buffer.byteLength(p, 'utf8') <= 72),
});
export async function buildApp(options: {
  storage: Storage;
  locks: SyncLock;
  jwtSecret: string;
  now?: () => number;
  redis?: Redis;
  logger?: boolean;
  corsOrigins?: string[];
  trustProxy?: number;
  cultivation?: CultivationPolicy;
}) {
  if (options.jwtSecret.length < 32)
    throw new Error('JWT_SECRET must contain at least 32 characters');
  const app = Fastify({
      logger: options.logger ?? false,
      trustProxy:
        options.trustProxy === undefined
          ? false
          : (_address: string, hop: number) => hop < options.trustProxy!,
      bodyLimit: 65536,
      ajv: { customOptions: { removeAdditional: false } },
    }),
    now = options.now ?? Date.now;
  await app.register(cors, {
    origin: options.corsOrigins ?? [
      'tauri://localhost',
      'http://localhost:5190',
      'http://127.0.0.1:5190',
    ],
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['Retry-After'],
    credentials: false,
  });
  await app.register(jwt, {
    secret: options.jwtSecret,
    sign: { expiresIn: '7d' },
    verify: { allowedIss: 'xianxia-idle' },
  });
  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
    ...(options.redis ? { redis: options.redis } : {}),
  });
  const service = new SyncService(options.storage, options.locks, now, options.cultivation);
  app.get('/health', async (_, reply) => {
    reply.header('Cache-Control', 'no-store');
    const qiV2 = await service.qiV2Due(now());
    return { status: 'ok', tribulationRulesVersion:1, qiV2Capability:2, qiEconomyCapability: QI_ECONOMY_RULES_VERSION, qiSyncProtocol: QI_SYNC_PROTOCOL,
      ...(qiV2 ? {qiEconomyRulesVersion:2} : await service.qiRulesDue(now()) ? {qiEconomyRulesVersion:QI_ECONOMY_RULES_VERSION} : {}), attributeRulesVersion: ATTRIBUTE_RULES_VERSION, skillSystemVersion: SKILL_SYSTEM_VERSION };
  });
  for (const mode of ['register', 'login'] as const)
    app.post(
      `/api/auth/${mode}`,
      { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
      async (req, reply) => {
        if (!req.body || typeof req.body !== 'object' || !('clientSkillSystemVersion' in req.body) ||
            req.body.clientSkillSystemVersion !== SKILL_SYSTEM_VERSION)
          return reply.code(426).send({ skillSystemVersion: SKILL_SYSTEM_VERSION, message: '需要更新客户端后才能使用新功法规则' });
        const data = credentials.safeParse(req.body);
        if (!data.success)
          return reply.code(400).send({ message: '账号需3–32位字母数字下划线，密码需10–64位' });
        const requestTime = now();
        if (!data.data.clientQiV2 && ((mode === 'register' && options.cultivation?.requireQiV2Registration) || await service.qiV2Due(requestTime)))
          return reply.code(426).send({qiV2Capability:2,message:"需要更新客户端后才能使用新灵气规则"});
        if (!data.data.clientQiV2 && !data.data.clientQiEconomyRulesVersion && await service.qiRulesDue(requestTime))
          return reply.code(426).send({ qiEconomyCapability: QI_ECONOMY_RULES_VERSION, message: '需要更新客户端后才能使用新灵气规则' });
        const { username, password } = data.data;
        let user;
        if (mode === 'register') {
          user = await options.storage.createUser(
            username,
            await hash(password, 12),
            await service.createInitialSave(requestTime,data.data.clientQiV2 === 2),
          );
          if (!user) return reply.code(409).send({ message: '账号不可用' });
        } else {
          user = await options.storage.findUser(username);
          if (!user || !(await compare(password, user.passwordHash)))
            return reply.code(401).send({ message: '账号或密码错误' });
        }
        if (user.status !== 'active')
          return reply.code(403).send({ message: '账号当前不可用' });
        return {
          qiV2Capability: 2,
          qiEconomyCapability: QI_ECONOMY_RULES_VERSION,
          attributeRulesVersion: ATTRIBUTE_RULES_VERSION,
          skillSystemVersion: SKILL_SYSTEM_VERSION,
          token: app.jwt.sign({ sub: user.id, iss: 'xianxia-idle' }),
          user: { id: user.id, username: user.username },
          version: (await options.storage.getSave(user.id)).version,
        };
      },
    );
  const authenticate = async (
    req: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    try {
      await req.jwtVerify();
      const subject = (req.user as { sub?: string }).sub;
      const user = subject ? await options.storage.getUser(subject) : null;
      if (!user || user.status !== 'active')
        return reply.code(401).send({ message: '请重新登录' });
    } catch {
      return reply.code(401).send({ message: '请重新登录' });
    }
  };
  app.get('/api/auth/me', { preHandler: authenticate }, async (req) => {
    const u = await options.storage.getUser((req.user as { sub: string }).sub);
    return { attributeRulesVersion: ATTRIBUTE_RULES_VERSION, skillSystemVersion: SKILL_SYSTEM_VERSION,
      user: { id: u!.id, username: u!.username } };
  });
  for (const path of ['/api/sync', '/api/sync/gongfa-v1'])
    app.post(path, { preHandler: authenticate }, async (req, reply) => {
      const r = await service.sync((req.user as { sub: string }).sub, req.body);
      return reply.code(r.status).send(r.body);
    });
  return app;
}

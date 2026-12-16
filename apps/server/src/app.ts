import { inboxAttention, registerOperations } from './ops/routes';
import type { OpsSettings } from './ops/settings';
import Fastify from 'fastify';
import { GAME_RULES_VERSION, matchesGameRules, ATTRIBUTE_RULES_VERSION, QI_ECONOMY_RULES_VERSION, QI_SYNC_PROTOCOL, SKILL_SYSTEM_VERSION, isPlayerGender, validateProfileInput, type PlayerProfile } from '@xianxia/shared';
import jwt from '@fastify/jwt';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { hash, compare } from 'bcryptjs';
import { z } from 'zod';
import { SyncService } from './services/sync';
import type { CultivationPolicy } from './services/cultivationPolicy';
import type { Storage, SyncLock, UserRecord } from './services/storage';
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
const versionFields = {
  clientSkillSystemVersion: z.literal(SKILL_SYSTEM_VERSION),
  clientQiV2: z.literal(2).optional(),
  clientQiEconomyRulesVersion: z.literal(QI_ECONOMY_RULES_VERSION).optional(),
};
const loginBody = credentials.extend({ createIfMissing: z.boolean().optional() });
const registerBody = credentials.extend({ deviceId: z.uuid() });
const profileBody = z.strictObject({
  ...versionFields,
  displayName: z.string().max(32),
  gender: z.string(),
  avatarId: z.string().max(64),
});
/** 注册防刷号上限；开发与测试可整体关闭。 */
export interface RegisterLimits {
  enabled: boolean;
  devicePerLifetime: number;
  ipPerDay: number;
}
export const DEFAULT_REGISTER_LIMITS: RegisterLimits = { enabled: true, devicePerLifetime: 10, ipPerDay: 10 };
const DAY_MS = 24 * 60 * 60 * 1000;
function profileOf(user: UserRecord): PlayerProfile | null {
  if (!user.displayName || !isPlayerGender(user.gender) || !user.avatarId) return null;
  return { playerNo: user.playerNo, displayName: user.displayName, gender: user.gender, avatarId: user.avatarId };
}
export async function buildApp(options: {
  operations?: OpsSettings;
  storage: Storage;
  locks: SyncLock;
  jwtSecret: string;
  now?: () => number;
  redis?: Redis;
  logger?: boolean;
  corsOrigins?: string[];
  trustProxy?: number;
  cultivation?: CultivationPolicy;
  registerLimits?: RegisterLimits;
  requireGameRules?: boolean;
  /** 每分钟请求上限；只给浏览器验收测试服放宽，生产保持默认。 */
  rateLimits?: { globalMax: number; authMax: number };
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
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Game-Rules'],
    exposedHeaders: ['Retry-After'],
    credentials: false,
  });
  await app.register(jwt, {
    secret: options.jwtSecret,
    sign: { expiresIn: '7d' },
    verify: { allowedIss: 'xianxia-idle' },
  });
  await app.register(rateLimit, {
    max: options.rateLimits?.globalMax ?? 120,
    timeWindow: '1 minute',
    ...(options.redis ? { redis: options.redis } : {}),
  });
  // This is a compatibility guard, never proof of a trusted client. Each action
  // still undergoes server-side validation and authoritative replay.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method !== 'POST' || !req.routeOptions.url?.startsWith('/api/')) return;
    const supplied = req.headers['x-game-rules'];
    if (matchesGameRules(supplied, options.requireGameRules)) return;
    return reply.code(426).send({
      code: 'GAME_RULES_MISMATCH', gameRulesVersion: GAME_RULES_VERSION,
      message: '游戏规则已变更，请检查更新后再试',
    });
  });
  const service = new SyncService(options.storage, options.locks, now, options.cultivation);
  app.get('/health', async (_, reply) => {
    reply.header('Cache-Control', 'no-store');
    const qiV2 = await service.qiV2Due(now());
    return { status: 'ok', puppet: 2, systemPoolRules: 2, cloudTravel: 1, tournamentPrizes: 1, swordArena: 2, ...(options.operations && {inbox: 1, managedUpdates: !!options.operations.catalog}), gameRulesVersion: GAME_RULES_VERSION, tribulationRulesVersion:1, qiV2Capability:2, qiEconomyCapability: QI_ECONOMY_RULES_VERSION, qiSyncProtocol: QI_SYNC_PROTOCOL,
      ...(qiV2 ? {qiEconomyRulesVersion:2} : await service.qiRulesDue(now()) ? {qiEconomyRulesVersion:QI_ECONOMY_RULES_VERSION} : {}), attributeRulesVersion: ATTRIBUTE_RULES_VERSION, skillSystemVersion: SKILL_SYSTEM_VERSION };
  });
  const limits = options.registerLimits ?? DEFAULT_REGISTER_LIMITS;
  /** 客户端版本校验，登录、注册与创角共用。返回 null 表示通过。 */
  const versionRefusal = async (body: unknown, registering: boolean) => {
    if (!body || typeof body !== 'object' || !('clientSkillSystemVersion' in body) ||
        body.clientSkillSystemVersion !== SKILL_SYSTEM_VERSION)
      return { status: 426, body: { skillSystemVersion: SKILL_SYSTEM_VERSION, message: '需要更新客户端后才能使用新功法规则' } };
    const qiV2 = 'clientQiV2' in body ? body.clientQiV2 : undefined;
    const qiRules = 'clientQiEconomyRulesVersion' in body ? body.clientQiEconomyRulesVersion : undefined;
    const requestTime = now();
    if (!qiV2 && ((registering && options.cultivation?.requireQiV2Registration) || await service.qiV2Due(requestTime)))
      return { status: 426, body: { qiV2Capability: 2, message: '需要更新客户端后才能使用新灵气规则' } };
    if (!qiV2 && !qiRules && await service.qiRulesDue(requestTime))
      return { status: 426, body: { qiEconomyCapability: QI_ECONOMY_RULES_VERSION, message: '需要更新客户端后才能使用新灵气规则' } };
    return null;
  };
  const session = async (user: UserRecord) => ({
    qiV2Capability: 2,
    qiEconomyCapability: QI_ECONOMY_RULES_VERSION,
    attributeRulesVersion: ATTRIBUTE_RULES_VERSION,
    skillSystemVersion: SKILL_SYSTEM_VERSION,
    token: app.jwt.sign({ sub: user.id, iss: 'xianxia-idle' }),
    user: { id: user.id, username: user.username, playerNo: user.playerNo },
    profile: profileOf(user),
    version: (await options.storage.getSave(user.id)).version,
  });
  const authLimit = { config: { rateLimit: { max: options.rateLimits?.authMax ?? 10, timeWindow: '1 minute' } } };
  app.post('/api/auth/login', authLimit, async (req, reply) => {
    const refusal = await versionRefusal(req.body, false);
    if (refusal) return reply.code(refusal.status).send(refusal.body);
    const data = loginBody.safeParse(req.body);
    if (!data.success)
      return reply.code(400).send({ message: '账号需3–32位字母数字下划线，密码需10–64位' });
    const { username, password, createIfMissing } = data.data;
    const user = await options.storage.findUser(username);
    // 账号不存在时只告知前端以便二次确认，绝不在登录接口里建号。
    if (!user && createIfMissing) return reply.code(404).send({ code: 'ACCOUNT_NOT_FOUND', message: '账号尚未注册' });
    if (!user || !(await compare(password, user.passwordHash)))
      return reply.code(401).send({ message: '账号或密码错误' });
    if (user.status !== 'active') return reply.code(403).send({ message: '账号当前不可用' });
    return session(user);
  });
  app.post('/api/auth/register', authLimit, async (req, reply) => {
    const refusal = await versionRefusal(req.body, true);
    if (refusal) return reply.code(refusal.status).send(refusal.body);
    const data = registerBody.safeParse(req.body);
    if (!data.success)
      return reply.code(400).send({ message: '账号需3–32位字母数字下划线，密码需10–64位' });
    const { username, password, deviceId } = data.data;
    const ip = req.ip;
    // 上限检查与建号按设备、IP 串行，防止并发请求一起越过上限。
    const keys = limits.enabled ? [`register-device:${deviceId}`, `register-ip:${ip}`] : [];
    const held: [string, string][] = [];
    try {
      for (const key of keys) {
        const token = await options.locks.acquire(key);
        if (!token) return reply.code(429).send({ message: '操作过于频繁，请稍后再试' });
        held.push([key, token]);
      }
      const requestTime = now();
      if (limits.enabled) {
        if (await options.storage.countDeviceRegistrations(deviceId) >= limits.devicePerLifetime)
          return reply.code(403).send({ code: 'DEVICE_LIMIT', message: `此设备已开辟 ${limits.devicePerLifetime} 个洞府，无法再注册新账号` });
        if (await options.storage.countIpRegistrations(ip, requestTime - DAY_MS + 1) >= limits.ipPerDay)
          return reply.code(429).send({ code: 'IP_DAILY_LIMIT', message: '今日此网络注册次数过多，请明日再试' });
      }
      const user = await options.storage.createUser(
        username,
        await hash(password, 12),
        await service.createInitialSave(requestTime, data.data.clientQiV2 === 2),
        { deviceId, ip, createdAt: requestTime },
      );
      if (!user) return reply.code(409).send({ code: 'USERNAME_TAKEN', message: '该账号已被注册，请换一个' });
      return session(user);
    } finally {
      for (const [key, token] of held) await options.locks.release(key, token);
    }
  });
  const authenticate = async (
    req: import('fastify').FastifyRequest,
    reply: import('fastify').FastifyReply,
  ) => {
    try {
      await req.jwtVerify();
      const subject = (req.user as { sub?: string }).sub;
      const user = subject ? await options.storage.getUser(subject) : null;
      if (subject && !user)
        return reply.code(401).send({ code: 'ACCOUNT_DELETED', message: '账号已删除，请重新登录或注册' });
      if (!user || user.status !== 'active')
        return reply.code(401).send({ message: '请重新登录' });
    } catch {
      return reply.code(401).send({ message: '请重新登录' });
    }
  };
  app.get('/api/auth/me', { preHandler: authenticate }, async (req) => {
    const u = await options.storage.getUser((req.user as { sub: string }).sub);
    return { attributeRulesVersion: ATTRIBUTE_RULES_VERSION, skillSystemVersion: SKILL_SYSTEM_VERSION,
      user: { id: u!.id, username: u!.username, playerNo: u!.playerNo }, profile: profileOf(u!) };
  });
  app.post('/api/profile', { preHandler: authenticate, ...authLimit }, async (req, reply) => {
    const refusal = await versionRefusal(req.body, false);
    if (refusal) return reply.code(refusal.status).send(refusal.body);
    const data = profileBody.safeParse(req.body);
    if (!data.success) return reply.code(400).send({ message: '角色资料不完整' });
    const input = validateProfileInput(data.data);
    if (!input.ok) return reply.code(400).send({ message: input.reason });
    const userId = (req.user as { sub: string }).sub;
    const current = await options.storage.getUser(userId);
    if (current && profileOf(current)) return reply.code(409).send({ code: 'PROFILE_EXISTS', message: '已创建过角色' });
    // 创角时重置为当下的初始存档，注册到创角之间不累计挂机时间。
    const requestTime = now();
    const user = await options.storage.createProfile(
      userId, input.value, await service.createInitialSave(requestTime, data.data.clientQiV2 === 2), requestTime);
    if (!user) return reply.code(409).send({ code: 'PROFILE_EXISTS', message: '已创建过角色' });
    return { profile: profileOf(user), version: (await options.storage.getSave(userId)).version };
  });
  for (const path of ['/api/sync', '/api/sync/gongfa-v1'])
    app.post(path, { preHandler: authenticate }, async (req, reply) => {
      const userId = (req.user as { sub: string }).sub;
      const user = await options.storage.getUser(userId);
      if (!user || !profileOf(user)) return reply.code(428).send({ code: 'PROFILE_REQUIRED', message: '请先创建角色' });
      const r = await service.sync(userId, req.body);
      if (r.status === 200 && options.operations) {
        // A mailbox outage must not turn a committed game action into a failed request.
        const attention = await inboxAttention(options.operations.db, userId).catch(() => undefined);
        return reply.code(r.status).send({ ...r.body, inboxAttention: attention });
      }
      return reply.code(r.status).send(r.body);
    });
  if (options.operations) await registerOperations(app, options.operations, authenticate, service, options.jwtSecret);
  return app;
}

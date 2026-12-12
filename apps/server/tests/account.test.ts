import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import * as g from '@xianxia/shared';
import { buildApp, type RegisterLimits } from '../src/app';
import { MemoryLock, MemoryStorage } from './memory';
import { TEST_PROFILE } from './accountFixture';

const DAY = 24 * 60 * 60 * 1000;
let app: Awaited<ReturnType<typeof buildApp>>;
let db: MemoryStorage;
let now: number;
const setup = async (registerLimits?: RegisterLimits) => {
  now = 1800000000000;
  db = new MemoryStorage();
  app = await buildApp({ storage: db, locks: new MemoryLock(), jwtSecret: 'account-tests-secret-0123456789abcdef', now: () => now, registerLimits });
};
afterEach(async () => { await app.close(); });

const version = { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION };
let counter = 0;
const creds = (username = `hero_${++counter}`) => ({ ...version, username, password: 'correct-horse-battery' });
const register = (body: Record<string, unknown>, ip = '10.0.0.1') =>
  app.inject({ method: 'POST', url: '/api/auth/register', headers: { 'x-game-rules': currentRules }, payload: { deviceId: randomUUID(), ...body }, remoteAddress: ip });
const login = (body: Record<string, unknown>) => app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-game-rules': currentRules }, payload: body });
const profile = (token: string, body: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/profile', headers: { 'x-game-rules': currentRules, authorization: `Bearer ${token}` }, payload: { ...version, ...body } });
const sync = (token: string) => app.inject({
  method: 'POST', url: '/api/sync', headers: { 'x-game-rules': currentRules, authorization: `Bearer ${token}` },
  payload: { ...version, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION, baseVersion: 1, actions: [] },
});

describe('登录注册合一', () => {
  beforeEach(() => setup());
  it('账号不存在：勾选直接创建返回 404 且不建号，不勾返回 401', async () => {
    const missing = creds('ghost_user');
    const asked = await login({ ...missing, createIfMissing: true });
    expect(asked.statusCode).toBe(404);
    expect(asked.json().code).toBe('ACCOUNT_NOT_FOUND');
    expect(db.users.size).toBe(0);
    expect((await login({ ...missing, createIfMissing: false })).statusCode).toBe(401);
    expect((await login(missing)).statusCode).toBe(401);
  });
  it('账号存在：密码正确登录，密码错误 401，与勾选无关', async () => {
    const c = creds('known_user');
    expect((await register(c)).statusCode).toBe(200);
    for (const createIfMissing of [true, false, undefined]) {
      expect((await login({ ...c, createIfMissing })).statusCode).toBe(200);
      expect((await login({ ...c, password: 'wrong-password', createIfMissing })).statusCode).toBe(401);
    }
  });
  it('注册必须带 UUID 设备号；重名返回 USERNAME_TAKEN', async () => {
    const c = creds('dup_user');
    expect((await app.inject({ method: 'POST', url: '/api/auth/register', headers: { 'x-game-rules': currentRules }, payload: c })).statusCode).toBe(400);
    expect((await register({ ...c, deviceId: 'not-a-uuid' })).statusCode).toBe(400);
    expect((await register(c)).statusCode).toBe(200);
    const again = await register(c);
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('USERNAME_TAKEN');
  });
  it('编号从 10001 起递增，新号尚未创角', async () => {
    const a = (await register(creds())).json(), b = (await register(creds())).json();
    expect(a.profile).toBeNull();
    expect(db.users.get(a.user.id)!.playerNo).toBe(10001);
    expect(db.users.get(b.user.id)!.playerNo).toBe(10002);
  });
});

describe('防刷号', () => {
  it('同一设备第 11 个返回 DEVICE_LIMIT', async () => {
    await setup();
    const deviceId = randomUUID();
    for (let i = 0; i < 10; i++)
      expect((await register({ ...creds(), deviceId }, `10.1.0.${i}`)).statusCode).toBe(200);
    const blocked = await register({ ...creds(), deviceId }, '10.1.1.1');
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('DEVICE_LIMIT');
  });
  it('同一 IP 24 小时内超过上限返回 IP_DAILY_LIMIT，满 24 小时恢复', async () => {
    // 上限调小，避免撞上每分钟 10 次的接口限流。
    await setup({ enabled: true, devicePerLifetime: 10, ipPerDay: 3 });
    for (let i = 0; i < 3; i++) expect((await register(creds(), '10.2.0.1')).statusCode).toBe(200);
    const blocked = await register(creds(), '10.2.0.1');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().code).toBe('IP_DAILY_LIMIT');
    expect((await register(creds(), '10.2.0.2')).statusCode).toBe(200);
    now += DAY;
    expect((await register(creds(), '10.2.0.1')).statusCode).toBe(200);
  });
  it('并发 20 个同设备请求，成功数不超过上限', async () => {
    await setup({ enabled: true, devicePerLifetime: 3, ipPerDay: 100 });
    const deviceId = randomUUID();
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => register({ ...creds(), deviceId }, `10.3.0.${i}`)));
    expect(results.filter((r) => r.statusCode === 200).length).toBeLessThanOrEqual(3);
    expect(await db.countDeviceRegistrations(deviceId)).toBeLessThanOrEqual(3);
  });
  it('关闭开关后不限制', async () => {
    await setup({ enabled: false, devicePerLifetime: 1, ipPerDay: 1 });
    const deviceId = randomUUID();
    for (let i = 0; i < 5; i++) expect((await register({ ...creds(), deviceId }, '10.4.0.1')).statusCode).toBe(200);
  });
});

describe('创建角色', () => {
  beforeEach(() => setup());
  it('未创角时同步返回 428，创角后可同步，登录与 me 带回角色', async () => {
    const c = creds('role_user');
    const { token, user } = (await register(c)).json();
    const blocked = await sync(token);
    expect(blocked.statusCode).toBe(428);
    expect(blocked.json().code).toBe('PROFILE_REQUIRED');
    now += 60 * 60 * 1000;
    const created = await profile(token, { displayName: ' 青云子 ', gender: 'male', avatarId: 'npc_youth_m3' });
    expect(created.statusCode).toBe(200);
    expect(created.json().profile).toEqual({ playerNo: 10001, displayName: '青云子', gender: 'male', avatarId: 'npc_youth_m3' });
    // 存档在创角时刻重置，注册到创角之间不累计挂机时间。
    expect((await db.getSave(user.id)).lastSyncAt).toBe(now);
    expect((await sync(token)).statusCode).toBe(200);
    expect((await login(c)).json().profile.displayName).toBe('青云子');
    const me = await app.inject({ url: '/api/auth/me', headers: { 'x-game-rules': currentRules, authorization: `Bearer ${token}` } });
    expect(me.json().profile.playerNo).toBe(10001);
  });
  it('只能创建一次', async () => {
    const { token } = (await register(creds())).json();
    expect((await profile(token, TEST_PROFILE)).statusCode).toBe(200);
    const again = await profile(token, { ...TEST_PROFILE, displayName: '换个名字' });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('PROFILE_EXISTS');
  });
  it('道号、性别、头像都由服务端校验', async () => {
    const { token } = (await register(creds())).json();
    const bad = [
      { ...TEST_PROFILE, displayName: '傻逼' },
      { ...TEST_PROFILE, displayName: '官 方' },
      { ...TEST_PROFILE, displayName: '青' },
      { ...TEST_PROFILE, displayName: '青云!' },
      { ...TEST_PROFILE, gender: 'other' },
      { ...TEST_PROFILE, gender: 'female' },
      { ...TEST_PROFILE, avatarId: 'npc_elder_m1' },
    ];
    for (const body of bad) expect((await profile(token, body)).statusCode, JSON.stringify(body)).toBe(400);
    expect((await profile(token, { ...TEST_PROFILE, extra: 1 })).statusCode).toBe(400);
  });
  it('道号允许重名，靠编号区分', async () => {
    const a = (await register(creds())).json(), b = (await register(creds())).json();
    const pa = (await profile(a.token, TEST_PROFILE)).json().profile;
    const pb = (await profile(b.token, TEST_PROFILE)).json().profile;
    expect(pa.displayName).toBe(pb.displayName);
    expect(g.formatPlayerTag(pa)).not.toBe(g.formatPlayerTag(pb));
  });
  it('未登录不能创角', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/profile', headers: { 'x-game-rules': currentRules }, payload: { ...version, ...TEST_PROFILE } })).statusCode).toBe(401);
  });
});

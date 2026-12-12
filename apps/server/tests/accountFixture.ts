import { randomUUID } from 'node:crypto';
import * as g from '@xianxia/shared';
import type { FastifyInstance } from 'fastify';
import type { RegisterMeta } from '../src/services/storage';

/** 测试用注册元数据：每次一个新设备，避免触发防刷号上限。 */
export const testMeta = (createdAt = 0): RegisterMeta => ({ deviceId: randomUUID(), ip: '127.0.0.1', createdAt });
export const TEST_PROFILE = { displayName: '测试道友', gender: 'male' as const, avatarId: 'npc_youth_m1' };

const profilePayload = (payload: Record<string, unknown>) => ({
  clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION,
  ...(payload.clientQiV2 === 2 ? { clientQiV2: 2 } : {}),
  ...(payload.clientQiEconomyRulesVersion ? { clientQiEconomyRulesVersion: payload.clientQiEconomyRulesVersion } : {}),
  ...TEST_PROFILE,
});

/** 注册并立即创建角色（inject 版）。注册失败时原样返回注册响应。 */
export async function injectHero(app: FastifyInstance, payload: Record<string, unknown>) {
  const registered = await app.inject({ method: 'POST', url: '/api/auth/register', headers: { 'x-game-rules': g.GAME_RULES_VERSION }, payload: { deviceId: randomUUID(), ...payload } });
  if (registered.statusCode !== 200) return registered;
  const created = await app.inject({
    method: 'POST', url: '/api/profile',
    headers: { 'x-game-rules': g.GAME_RULES_VERSION, authorization: `Bearer ${registered.json().token}` },
    payload: profilePayload(payload),
  });
  if (created.statusCode !== 200) throw new Error(`创角失败 ${created.statusCode} ${created.body}`);
  return registered;
}

/** 注册并立即创建角色（真实 HTTP 版），返回注册响应。 */
export async function fetchHero(url: string, payload: Record<string, unknown>) {
  const registered = await fetch(`${url}/api/auth/register`, {
    method: 'POST', headers: { 'x-game-rules': g.GAME_RULES_VERSION, 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: randomUUID(), ...payload }),
  });
  if (registered.status !== 200) return registered;
  const text = await registered.text();
  const created = await fetch(`${url}/api/profile`, {
    method: 'POST',
    headers: { 'x-game-rules': g.GAME_RULES_VERSION, 'content-type': 'application/json', authorization: `Bearer ${JSON.parse(text).token}` },
    body: JSON.stringify(profilePayload(payload)),
  });
  if (created.status !== 200) throw new Error(`创角失败 ${created.status} ${await created.text()}`);
  return new Response(text, { status: 200, headers: registered.headers });
}

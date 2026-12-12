import { expect, it } from 'vitest';
import { GAME_RULES_VERSION } from '@xianxia/shared';
import { buildApp } from '../src/app';
import { MemoryLock, MemoryStorage } from './memory';

it('强制规则握手先于所有账号和同步写入，也保留原来的凭证及动作校验', async () => {
  const storage = new MemoryStorage();
  const app = await buildApp({
    storage, locks: new MemoryLock(), jwtSecret: 'test-only-secret-012345678901234567890', requireGameRules: true,
  });
  try {
    const health = await app.inject({ url: '/health' });
    expect(health.json().gameRulesVersion).toBe(GAME_RULES_VERSION);
    const cors = await app.inject({
      method: 'OPTIONS', url: '/api/auth/register',
      headers: { origin: 'tauri://localhost', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-game-rules' },
    });
    expect(cors.headers['access-control-allow-headers']).toContain('X-Game-Rules');
    for (const url of ['/api/auth/login', '/api/auth/register', '/api/profile', '/api/sync', '/api/sync/gongfa-v1']) {
      for (const version of [null, '0.1.0', '0.99.99']) {
        const result = await app.inject({ method: 'POST', url, payload: {}, headers: version ? { 'x-game-rules': version } : {} });
        expect(result.statusCode).toBe(426);
        expect(result.json()).toMatchObject({ code: 'GAME_RULES_MISMATCH', gameRulesVersion: GAME_RULES_VERSION });
      }
    }
    const result = await app.inject({
      method: 'POST', url: '/api/sync', payload: {}, headers: { 'x-game-rules': GAME_RULES_VERSION },
    });
    expect(result.statusCode).toBe(401);
    expect(storage.users.size + storage.saves.size + storage.logs.length).toBe(0);
  } finally { await app.close(); }
});

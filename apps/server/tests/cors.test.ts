import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { MemoryLock, MemoryStorage } from './memory';
it('Mac WebView和明确允许的开发来源可预检，外部来源不获得跨域读取权限', async () => {
  const app = await buildApp({
    storage: new MemoryStorage(),
    locks: new MemoryLock(),
    jwtSecret: 'test-only-secret-012345678901234567890',
  });
  try {
    for (const origin of [
      'tauri://localhost',
      'http://localhost:5190',
      'http://127.0.0.1:5190',
    ]) {
      const r = await app.inject({
        method: 'OPTIONS',
        url: '/api/sync',
        headers: { 'x-game-rules': currentRules,
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'authorization,content-type',
        },
      });
      expect(r.statusCode).toBe(204);
      expect(r.headers['access-control-allow-origin']).toBe(origin);
      expect(r.headers['access-control-allow-credentials']).toBeUndefined();
    }
    const denied = await app.inject({
      url: '/health',
      headers: { 'x-game-rules': currentRules, origin: 'https://evil.example' },
    });
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    const unauthenticated = await app.inject({
      method: 'POST',
      url: '/api/sync',
      payload: {},
      headers: { 'x-game-rules': currentRules, origin: 'tauri://localhost' },
    });
    expect(unauthenticated.statusCode).toBe(401);
  } finally {
    await app.close();
  }
});
it('跨域白名单可覆盖，默认不信任客户端伪造的代理地址', async () => {
  const app = await buildApp({
    storage: new MemoryStorage(),
    locks: new MemoryLock(),
    jwtSecret: 'test-only-secret-012345678901234567890',
    corsOrigins: ['https://test.example'],
  });
  app.get('/ip-test', (req) => ({ ip: req.ip }));
  try {
    const r = await app.inject({
      url: '/ip-test',
      headers: { 'x-game-rules': currentRules, origin: 'https://test.example', 'x-forwarded-for': '1.2.3.4' },
    });
    expect(r.headers['access-control-allow-origin']).toBe('https://test.example');
    expect(r.headers['access-control-expose-headers']).toContain('Retry-After');
    expect(r.json().ip).not.toBe('1.2.3.4');
    const denied = await app.inject({
      url: '/health',
      headers: { 'x-game-rules': currentRules, origin: 'tauri://localhost' },
    });
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  } finally {
    await app.close();
  }
});

import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { afterEach, beforeEach, expect, it } from 'vitest';
import * as g from '@xianxia/shared';
import { buildApp } from '../src/app';
import { MemoryLock, MemoryStorage } from './memory';
import { injectHero } from './accountFixture';

let app: Awaited<ReturnType<typeof buildApp>>;
let token: string;
let version: number;
const fields = { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, clientAttributeRulesVersion: g.ATTRIBUTE_RULES_VERSION };

beforeEach(async () => {
  app = await buildApp({ storage: new MemoryStorage(), locks: new MemoryLock(), jwtSecret: 'story-tests-secret-0123456789abcdef' });
  const hero = await injectHero(app, { clientSkillSystemVersion: g.SKILL_SYSTEM_VERSION, username: 'story_hero', password: 'correct-horse-battery' });
  token = hero.json().token;
  version = (await sync([])).json().version;
});
afterEach(async () => { await app.close(); });

function sync(actions: g.ClientAction[]) {
  return app.inject({
    method: 'POST', url: '/api/sync', headers: { 'x-game-rules': currentRules, authorization: `Bearer ${token}` },
    payload: { ...fields, baseVersion: version, actions },
  });
}
const complete = (storyId: string, endingId: string): g.ClientAction =>
  ({ kind: 'story', command: { type: 'complete', storyId, endingId } });

it('剧情完成记录由服务端写入存档，重新拉取仍在', async () => {
  const done = await sync([complete('prologue', 'proud')]);
  expect(done.statusCode).toBe(200);
  expect(done.json().state.story).toEqual({ version: 1, completed: { prologue: 'proud' } });
  version = done.json().version;
  const again = await sync([]);
  expect(again.json().state.story.completed.prologue).toBe('proud');
});

it('伪造的剧情或结局不会写进存档', async () => {
  const forged = await sync([complete('prologue', 'secret_reward')]);
  // 被拒的动作返回 422 并附带权威存档，客户端据此纠偏。
  expect(forged.statusCode).toBe(422);
  expect(forged.json().state.story).toBeUndefined();
  const unknown = await sync([complete('no_such_story', 'humble')]);
  expect(unknown.statusCode).toBe(422);
  expect(unknown.json().state.story).toBeUndefined();
});

/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';

const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const key = 'xianxia-local-save-gongfa-v1-r1';
const previousKey = 'xianxia-local-save-gongfa-v1';
const book = 'gf_common_attack';
const date = new Date('2026-12-03T04:00:00Z');
const storePath = '/src/stores/gameStore.ts';
const writerPath = '/src/stores/localWriter.ts';
const navigationAway = '/e2e/fixtures/floating-text.html';
const fixture = JSON.parse(readFileSync(
  new URL('../../../packages/shared/tests/fixtures/gongfa/legacy-saves.json', import.meta.url), 'utf8',
)).fullPoolLockedBooks as sharedModule.PlayerState;

function envelope() {
  const state = g.migrateLegacyGongfa(structuredClone(fixture), 'b'.repeat(64));
  return { schemaVersion: 7, player: state, savedAtMs: +date, pendingMs: 0, devNonce: 1 };
}
const open = async (page: Page) => {
  await page.clock.install({ time: date });
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '功法', exact: true })).toBeVisible();
};
const owns = (page: Page) => page.evaluate(async (path) =>
  (await import(path) as typeof import('../src/stores/localWriter')).canWriteLocalSave(), writerPath);
const act = (page: Page) => page.evaluate(async ({ path, book }) => {
  const { useGameStore } = await import(path) as typeof import('../src/stores/gameStore');
  return useGameStore.getState().skillAction({ type: 'upgrade', skillId: book });
}, { path: storePath, book });
const disk = (page: Page) => page.evaluate(({ key, book }) => {
  const text = localStorage.getItem(key);
  if (text === null) return null;
  const { revision, player } = JSON.parse(text) as { revision: number; player: sharedModule.PlayerState };
  return { revision, level: player.skills.learned[book].level, credit: player.migrationStudyQiCredit, qi: player.spiritQi };
}, { key, book });

test('真实 Chrome 双页只允许一个当前写入者并保全等级、额度和失败重试', async ({ context }, testInfo) => {
  const a = await context.newPage(), b = await context.newPage();
  await a.addInitScript(({ previousKey, value }) => {
    if (localStorage.getItem(previousKey) === null) localStorage.setItem(previousKey, value);
  }, { previousKey, value: JSON.stringify(envelope()) });
  await open(a);
  await expect.poll(() => disk(a)).toMatchObject({ level: 1, credit: 20960, qi: 200000 });
  await open(b);
  await expect.poll(async () => (await Promise.all([owns(a), owns(b)])).filter(Boolean).length).toBe(1);
  const [writer, reader] = await owns(a) ? [a, b] : [b, a];

  const attempts = await Promise.all([act(writer), act(reader)]);
  expect(attempts[0].ok).toBe(true);
  expect(attempts[1]).toMatchObject({ ok: false, message: expect.stringContaining('未保存') });
  const first = (await disk(writer))!;
  expect(first).toMatchObject({ level: 2, credit: 20880, qi: 200000 });
  await reader.goto(navigationAway);
  expect(await disk(reader)).toEqual(first);

  await writer.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new Error('isolated quota failure');
      original.call(this, name, value);
    };
    window.addEventListener('gongfa-test-quota-clear', () => { Storage.prototype.setItem = original; }, { once: true });
  }, key);
  expect(await act(writer)).toMatchObject({ ok: false, message: expect.stringContaining('保存失败') });
  expect(await disk(writer)).toEqual(first);
  const memory = await writer.evaluate(async ({ path, book }) => {
    const { useGameStore } = await import(path) as typeof import('../src/stores/gameStore');
    return useGameStore.getState().player.skills.learned[book].level;
  }, { path: storePath, book });
  expect(memory).toBe(2);
  await writer.screenshot({ path: testInfo.outputPath('write-failure.png') });
  await writer.evaluate(() => window.dispatchEvent(new Event('gongfa-test-quota-clear')));
  expect((await act(writer)).ok).toBe(true);
  const second = (await disk(writer))!;
  expect(second).toMatchObject({ level: 3, credit: 20720, qi: 200000 });
  expect(second.revision).toBeGreaterThan(first.revision);
  await writer.clock.runFor(5500);
  await expect.poll(async () => (await disk(writer))?.revision).toBeGreaterThan(second.revision);
  await writer.goto(navigationAway);
  await reader.goto('/');
  await expect.poll(() => owns(reader)).toBe(true);
  expect(await disk(reader)).toMatchObject({ level: 3, credit: 20720, qi: 200000 });
  await navigateTo(reader, '功法');
  await reader.getByRole('button', { name: '攻击功法', exact: true }).click();
  await expect(reader.getByRole('button', { name: /凝炁玄芒诀 白阶 3\/3 层/ })).toBeVisible();
  await reader.screenshot({ path: testInfo.outputPath('saved-after-handoff.png') });
});

for (const [phase, blocked] of [['备份', previousKey + '-pre-r1'], ['主键', key]] as const) {
  test(`已迁移候选的原文件在${phase}写失败时保持可恢复`, async ({ page }) => {
    const value = JSON.stringify(envelope());
    await page.addInitScript(({ previousKey, value, blocked }) => {
      localStorage.setItem(previousKey, value);
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, v) {
        if (name === blocked) throw new Error('isolated quota failure');
        original.call(this, name, v);
      };
      window.addEventListener('gongfa-test-quota-clear', () => { Storage.prototype.setItem = original; }, { once: true });
    }, { previousKey, value, blocked });
    await open(page);
    await expect.poll(() => owns(page)).toBe(true);
    expect(await disk(page)).toBeNull();
    expect(await page.evaluate((key) => localStorage.getItem(key), previousKey)).toBe(value);
    await page.evaluate(async (path) => {
      const { useGameStore } = await import(path) as typeof import('../src/stores/gameStore');
      window.dispatchEvent(new Event('gongfa-test-quota-clear'));
      useGameStore.getState().refreshLocalSave(true);
      useGameStore.getState().saveLocal();
    }, storePath);
    expect(await disk(page)).toMatchObject({ level: 1, credit: 20960, qi: 200000 });
    expect(await page.evaluate((key) => localStorage.getItem(key + '-pre-r1'), previousKey)).toBe(value);
  });
}

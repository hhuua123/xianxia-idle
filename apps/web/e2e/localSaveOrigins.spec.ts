import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { legacyDenominationCases } from '../../../packages/shared/tests/fixtures/gongfa/save-era-cases';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';

const legacyKey = 'xianxia-local-save-v1';
const mainKey = 'xianxia-local-save-gongfa-v1-r1';
const previousKey = 'xianxia-local-save-gongfa-v1';
const book = 'gf_common_attack';
const snapshot = { level: 1, credit: 20_960, qi: 200_000 };
const away = '/assets/realm/realm_mortal.webp';
const cases = legacyDenominationCases();
const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const oldR2Player = g.migrateCultivationRulesV2(g.migrateCultivationV3(cases.v2, 1_700_000_000_000), 1_700_000_100_000);

test.use({ launchOptions: { args: ['--host-resolver-rules=MAP gongfa-http.test 127.0.0.1', '--no-proxy-server'] } });

const confirmation = (page: Page) => page.getByRole('dialog', { name: '确认修炼功法' });
async function openAttack(page: Page) {
  await navigateTo(page, '功法');
  await page.getByRole('button', { name: '攻击功法', exact: true }).click();
  await page.getByRole('button', { name: /^凝炁玄芒诀 白阶/ }).click();
}
async function promptUpgrade(page: Page) {
  await page.getByRole('button', { name: '消耗灵气升层' }).click();
  return confirmation(page).getByRole('button', { name: '确认', exact: true });
}

function storage(page: Page, indexed: boolean) {
  return page.evaluate(async ({ indexed, mainKey, book }) => {
    const slots = await (indexed ? new Promise<Map<string, string>>((resolve, reject) => {
      const open = indexedDB.open('xianxia-local-save', 1);
      open.onupgradeneeded = () => { open.transaction?.abort(); };
      open.onerror = () => {
        if (open.error?.name === 'AbortError') resolve(new Map());
        else reject(open.error);
      };
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('character', 'readonly');
        const get = tx.objectStore('character').get('slots');
        get.onsuccess = () => resolve(new Map(get.result));
        get.onerror = () => reject(get.error);
        tx.oncomplete = () => db.close();
      };
    }) : new Map(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)!])));
    const raw = slots.get(mainKey);
    const stored = raw ? JSON.parse(raw) as { player: PlayerState; revision: number; resetId?: string } : null;
    return {
      raw: raw ?? null,
      source: stored?.player.cultivationV3?.migration.fromVersion,
      old: stored?.player.cultivationV3?.migration.oldBalanceMicro,
      balance: stored?.player.realm.cultivationMicro,
      round: stored?.player.cultivationRoundWork,
      revision: stored?.revision,
      resetId: stored?.resetId,
      level: stored?.player.skills.learned[book]?.level,
      credit: stored?.player.migrationStudyQiCredit,
      qi: stored?.player.spiritQi,
      receipt: stored?.player.gongfaMigration,
      backups: [...slots].filter(([key]) => key.includes('-pre-')),
    };
  }, { indexed, mainKey, book });
}

function replacePublishedPlayer(page: Page, indexed: boolean, raw: string) {
  return page.evaluate(async ({ indexed, mainKey, raw }) => {
    if (!indexed) {
      localStorage.setItem(mainKey, raw);
      return;
    }
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('xianxia-local-save', 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('character', 'readwrite');
        const store = tx.objectStore('character');
        const get = store.get('slots');
        get.onsuccess = () => {
          const slots = new Map<string, string>(get.result);
          slots.set(mainKey, raw);
          store.put([...slots], 'slots');
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, { indexed, mainKey, raw });
}

function injectWriteFailure(page: Page, indexed: boolean) {
  return page.evaluate(({ indexed, mainKey }) => {
    if (indexed) {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...params: Parameters<typeof put>) {
        const request = put.apply(this, params);
        if (this.name === 'character' && params[1] === 'slots')
          request.addEventListener('success', () => this.transaction.abort(), { once: true });
        return request;
      };
      window.addEventListener('qa-storage-repair', () => { IDBObjectStore.prototype.put = put; }, { once: true });
    } else {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === mainKey) throw new DOMException('Isolated quota failure', 'QuotaExceededError');
        set.call(this, key, value);
      };
      window.addEventListener('qa-storage-repair', () => { Storage.prototype.setItem = set; }, { once: true });
    }
  }, { indexed, mainKey });
}

async function installClock(page: Page) {
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(+now + 1000));
  return +now + 1000;
}

for (const indexed of [false, true]) {
  const origin = indexed ? 'http://gongfa-http.test:5184' : 'http://127.0.0.1:5184';
  test.describe(indexed ? 'ordinary HTTP IndexedDB' : 'secure origin Web Locks', () => {
    test('exports only the affected character and replaces it only after a durable confirmed backup', async ({ page, context }, info) => {
      const savedAtMs = await installClock(page);
      const envelope = { schemaVersion: 8, player: oldR2Player, savedAtMs, devNonce: 1, pendingMs: 0, resetId: 'affected', revision: 42 };
      const raw = JSON.stringify(envelope, null, 2) + '\n';
      const related = JSON.stringify({ ...envelope, revision: 41 }, null, 1);
      const unrelated = JSON.stringify({ ...envelope, resetId: 'another-character' });
      const relatedKey = mainKey + '-pre-cultivation-v3';
      const oldKeys = [legacyKey + '-pre-v7', legacyKey + '-pre-cultivation-v3'];
      const unrelatedKey = mainKey + '-pre-v7';
      await page.goto(origin + away);
      await page.evaluate(({ mainKey, raw, relatedKey, related, oldKeys, unrelatedKey, unrelated }) => {
        localStorage.setItem(mainKey, raw);
        localStorage.setItem(relatedKey, related);
        for (const key of oldKeys) localStorage.setItem(key, related);
        localStorage.setItem(unrelatedKey, unrelated);
        localStorage.setItem('synthetic-credential', 'excluded-from-export');
      }, { mainKey, raw, relatedKey, related, oldKeys, unrelatedKey, unrelated });
      await page.goto(origin);
      const banner = page.getByRole('complementary', { name: '本地存档' });
      const outcome = page.getByRole('status', { name: '本地角色恢复结果' });
      const retry = banner.getByRole('button', { name: '重试读取本地存档' });
      await expect(banner).toContainText('临时进度 · 不保存');
      await expect(outcome).toBeEmpty();
      await page.screenshot({ path: info.outputPath('recovery-banner.png') });
      for (const attempt of [1, 2]) {
        await retry.press('Enter');
        await expect(banner.getByRole('status')).toHaveText(`第 ${attempt} 次重试：原存档仍无法正常载入。`);
      }
      const downloadEvent = page.waitForEvent('download');
      await banner.getByRole('button', { name: '导出原存档' }).press('Enter');
      const file = await (await downloadEvent).path();
      const downloaded = JSON.parse(await readFile(file, 'utf8'));
      expect(downloaded).toEqual({
        format: 'xianxia-local-recovery-v1',
        source: { key: mainKey, raw, storage: 'localStorage' },
        backups: [relatedKey, ...oldKeys].sort().map((key) => ({ key, raw: related, storage: 'localStorage' })),
      });
      await expect(banner.getByRole('status')).toHaveText('已请求下载原存档。');
      await retry.press('Enter');
      await expect(banner.getByRole('status')).toHaveText('第 1 次重试：原存档仍无法正常载入。');
      const restart = banner.getByRole('button', { name: '重新开始…' });
      const openRecovery = () => restart.press('Enter');
      const dialog = page.getByRole('dialog', { name: '确认重新开始' });
      const submit = dialog.getByRole('button', { name: '备份并创建新角色' });
      const source = () => page.evaluate((key) => localStorage.getItem(key), mainKey);
      const archives = () => page.evaluate(async ({ mainKey, indexed }) => {
        const prefix = mainKey + '-recovery-';
        if (!indexed) return Object.entries(localStorage).filter(([key]) => key.startsWith(prefix));
        return new Promise<[string, string][]>((resolve, reject) => {
          const open = indexedDB.open('xianxia-local-save', 1);
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('character', 'readonly');
            const request = tx.objectStore('character').get('slots');
            request.onsuccess = () => resolve((request.result ?? []).filter(([key]: [string]) => key.startsWith(prefix)));
            request.onerror = () => reject(request.error);
            tx.oncomplete = () => db.close();
          };
        });
      }, { mainKey, indexed });
      await openRecovery();
      await expect(submit).toBeDisabled();
      await expect(dialog.getByRole('heading')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(restart).toBeFocused();
      await expect(banner.getByRole('status')).toBeEmpty();
      await expect(outcome).toBeEmpty();
      await retry.press('Enter');
      await expect(banner.getByRole('status')).toHaveText('第 1 次重试：原存档仍无法正常载入。');
      expect(await source()).toBe(raw);
      expect(await archives()).toEqual([]);
      await page.clock.runFor(6_000);
      await page.goto(origin + away);
      expect(await source()).toBe(raw);
      await page.goto(origin);
      await expect(banner).toBeVisible();

      if (!indexed) {
        await page.evaluate((mainKey) => {
          const setItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key.startsWith(mainKey + '-recovery-')) throw new DOMException('Synthetic full storage', 'QuotaExceededError');
            setItem.call(this, key, value);
          };
          window.addEventListener('qa-storage-repair', () => { Storage.prototype.setItem = setItem; }, { once: true });
        }, mainKey);
        await openRecovery();
        await dialog.getByRole('checkbox').check();
        await submit.click();
        await expect(dialog.getByRole('alert')).toContainText('无法备份原存档');
        expect(await source()).toBe(raw);
        expect(await archives()).toEqual([]);
        await dialog.getByRole('button', { name: '取消' }).click();
        await page.evaluate(() => window.dispatchEvent(new Event('qa-storage-repair')));
      }
      await injectWriteFailure(page, indexed);
      await openRecovery();
      await dialog.getByRole('checkbox').check();
      await submit.click();
      await expect(dialog.getByRole('alert')).toContainText('本地保存失败');
      await expect(outcome).toBeEmpty();
      expect(await source()).toBe(raw);
      const afterFailure = await archives();
      if (indexed) expect(afterFailure).toEqual([]);
      else expect(JSON.parse(afterFailure[0][1])).toEqual(downloaded);
      await page.evaluate(() => window.dispatchEvent(new Event('qa-storage-repair')));

      const other = await context.newPage();
      await installClock(other);
      await other.goto(origin);
      const otherBanner = other.getByRole('complementary', { name: '本地存档' });
      await expect(otherBanner).toContainText('临时进度 · 不保存');
      await otherBanner.getByRole('button', { name: '重新开始…' }).click();
      const otherDialog = other.getByRole('dialog', { name: '确认重新开始' });
      await otherDialog.getByRole('checkbox').check();
      await submit.press('Enter');
      await expect(banner).toBeHidden();
      await expect(outcome).toHaveText('原存档已备份，新角色已创建。');
      await expect(page.getByRole('heading', { name: '无名散修' })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: '称号', exact: true })).toBeFocused();
      const published = await storage(page, indexed);
      expect(published).toMatchObject({ revision: 1, level: 1, credit: 0 });
      expect(published.resetId).not.toBe('affected');
      expect((await archives()).map(([, value]) => JSON.parse(value))).toEqual([downloaded]);
      if (indexed && await otherDialog.isVisible()) {
        await otherDialog.getByRole('button', { name: '备份并创建新角色' }).click();
      }
      await expect(otherDialog).toBeHidden();
      await expect(other.getByRole('status', { name: '本地角色恢复结果' })).toBeEmpty();
      expect((await storage(page, indexed)).resetId).toBe(published.resetId);
      await page.goto(origin + away);
      await page.goto(origin);
      await expect(banner).toBeHidden();
      expect((await storage(page, indexed)).resetId).toBe(published.resetId);
      expect(await page.evaluate((key) => localStorage.getItem(key), relatedKey)).toBe(related);
      expect(await page.evaluate((key) => localStorage.getItem(key), unrelatedKey)).toBe(unrelated);
    });

    test('retries a transient storage failure and keeps the original historical role', async ({ page }) => {
      const savedAtMs = await installClock(page);
      const raw = JSON.stringify({ schemaVersion: 8, player: oldR2Player, savedAtMs, devNonce: 1, pendingMs: 0, resetId: 'retry-real-history' });
      await page.goto(origin + away);
      await page.evaluate(({ legacyKey, raw }) => localStorage.setItem(legacyKey, raw), { legacyKey, raw });
      await page.addInitScript(({ indexed, legacyKey }) => {
        if (sessionStorage.getItem('qa-read-repaired')) return;
        if (indexed) {
          const transaction = IDBDatabase.prototype.transaction;
          IDBDatabase.prototype.transaction = function (...args) {
            if (this.name === 'xianxia-local-save' && args[1] === 'readonly') throw new DOMException('Interrupted read', 'AbortError');
            return transaction.apply(this, args);
          };
          window.addEventListener('qa-read-repair', () => { IDBDatabase.prototype.transaction = transaction; }, { once: true });
        } else {
          const set = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (key.startsWith(legacyKey + '-pre-gongfa-')) throw new DOMException('Interrupted archive', 'QuotaExceededError');
            set.call(this, key, value);
          };
          window.addEventListener('qa-read-repair', () => { Storage.prototype.setItem = set; }, { once: true });
        }
        window.addEventListener('qa-read-repair', () => { sessionStorage.setItem('qa-read-repaired', '1'); }, { once: true });
      }, { indexed, legacyKey });
      await page.goto(origin);
      const notice = page.getByRole('complementary', { name: '本地存档' });
      const outcome = page.getByRole('status', { name: '本地角色恢复结果' });
      await expect(outcome).toBeEmpty();
      const region = await outcome.elementHandle();
      await expect(notice.getByRole('alert')).toContainText(indexed ? '暂时无法读取' : '暂时无法备份');
      await expect(notice.getByRole('alert')).toContainText('当前为临时角色。此次失败期间，游戏未改写原存档。读回原存档后会接续原角色。');
      await expect(notice.getByRole('button', { name: '导出原存档' })).toHaveCount(0);
      await expect(notice.getByRole('button', { name: '重新开始…' })).toHaveCount(0);
      expect(await page.evaluate((key) => localStorage.getItem(key), legacyKey)).toBe(raw);
      const retry = notice.getByRole('button', { name: '重试读取本地存档' });
      for (const attempt of [1, 2]) {
        await retry.press('Enter');
        await expect(notice.getByRole('status')).toHaveText(`第 ${attempt} 次重试：仍无法接续本地存档。`);
        await expect(outcome).toBeEmpty();
        expect(await page.evaluate((key) => localStorage.getItem(key), legacyKey)).toBe(raw);
      }
      await page.evaluate(() => window.dispatchEvent(new Event('qa-read-repair')));
      await retry.press('Enter');
      await expect(notice).toBeHidden();
      // Web Locks can read the character before attempting its first backup.
      // The IndexedDB read fault prevented the page from seeing an identity.
      await expect(outcome).toHaveText(indexed ? '已读取当前本地角色。' : '已读回原存档，接续原角色。');
      expect(await region?.evaluate((node) => node.isConnected)).toBe(true);
      await expect(page.getByRole('heading', { name: '无名散修' })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: '称号', exact: true })).toBeFocused();
      await expect.poll(() => storage(page, indexed)).toMatchObject({ ...snapshot, resetId: 'retry-real-history' });
      await page.reload();
      await expect.poll(() => storage(page, indexed)).toMatchObject({ ...snapshot, resetId: 'retry-real-history' });
      expect(await page.evaluate((key) => localStorage.getItem(key), legacyKey)).toBe(raw);
    });

    test('only announces resuming the original role when its reset identity matches', async ({ page }) => {
      const savedAtMs = await installClock(page);
      const raw = JSON.stringify({ schemaVersion: 8, player: oldR2Player, savedAtMs, devNonce: 1, pendingMs: 0, resetId: 'retry-known-role' });
      await page.goto(origin + away);
      await page.evaluate(({ legacyKey, raw }) => localStorage.setItem(legacyKey, raw), { legacyKey, raw });
      await page.goto(origin);
      await expect.poll(() => storage(page, indexed)).toMatchObject({ resetId: 'retry-known-role' });
      await page.goto(origin + away);
      const valid = (await storage(page, indexed)).raw!;
      const damaged = JSON.parse(valid);
      delete damaged.player.resources.rawOre;
      await replacePublishedPlayer(page, indexed, JSON.stringify(damaged));
      await page.goto(origin);
      const outcome = page.getByRole('status', { name: '本地角色恢复结果' });
      await expect(page.getByRole('button', { name: '导出原存档' })).toBeVisible();
      await expect(outcome).toBeEmpty();
      await replacePublishedPlayer(page, indexed, valid);
      await page.getByRole('button', { name: '重试读取本地存档' }).press('Enter');
      await expect(outcome).toHaveText('已读回原存档，接续原角色。');
      await expect(page.getByRole('heading', { name: '无名散修' })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: '称号', exact: true })).toBeFocused();
      expect((await storage(page, indexed)).resetId).toBe('retry-known-role');
    });

    for (const damagedRevision of [42, Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER]) {
      test(`restarts revision ${damagedRevision} with a durable new role sequence`, async ({ page, context }) => {
        const savedAtMs = await installClock(page);
        const raw = JSON.stringify({ schemaVersion: 8, player: oldR2Player, savedAtMs, devNonce: 1, pendingMs: 0,
          resetId: 'damaged-generation', revision: damagedRevision }, null, 2);
        await page.goto(origin + away);
        await page.evaluate(({ mainKey, raw }) => localStorage.setItem(mainKey, raw), { mainKey, raw });
        await page.goto(origin);
        const other = await context.newPage();
        await installClock(other);
        await other.goto(origin);
        const exportButton = other.getByRole('button', { name: '导出原存档' });
        await expect(exportButton).toBeVisible();
        await page.getByRole('button', { name: '重新开始…' }).click();
        const dialog = page.getByRole('dialog', { name: '确认重新开始' });
        await dialog.getByRole('checkbox').check();
        await dialog.getByRole('button', { name: '备份并创建新角色' }).click();
        await expect(dialog).toBeHidden();
        const published = await storage(page, indexed);
        expect(published).toMatchObject({ revision: 1, credit: 0, level: 1 });
        expect(published.resetId).not.toBe('damaged-generation');

        const saveAndCheck = async (active: Page) => {
          const before = await storage(active, indexed);
          const settings = active.getByRole('dialog', { name: '系统设置' });
          if (!await settings.isVisible()) await active.getByRole('button', { name: '设置', exact: true }).click();
          await settings.getByRole('button', { name: '手动保存' }).click();
          await expect.poll(() => storage(active, indexed)).toMatchObject({
            resetId: published.resetId, revision: before.revision! + 1, level: 1, credit: 0,
          });
        };
        for (let i = 0; i < 3; i++) await saveAndCheck(page);

        let downloaded = false;
        other.on('download', () => { downloaded = true; });
        if (indexed) await exportButton.click();
        await expect(exportButton).toHaveCount(0);
        expect(downloaded).toBe(false);
        await other.clock.runFor(6_000);
        await other.close();
        await page.close();
        const reopened = await context.newPage();
        await installClock(reopened);
        await reopened.goto(origin + away);
        const closed = await storage(reopened, indexed);
        await reopened.goto(origin);
        await expect(reopened.getByRole('button', { name: '设置', exact: true })).toBeVisible();
        await expect.poll(() => storage(reopened, indexed)).toMatchObject({
          resetId: published.resetId, revision: closed.revision! + 1,
        });
        await saveAndCheck(reopened);
      });
    }

    test('keeps a published R1 with a replaced pre-Gongfa player through boot, autosave and pagehide', async ({ page }, info) => {
      if (!indexed) await page.setViewportSize({ width: 1366, height: 900 });
      const savedAtMs = await installClock(page);
      const original = JSON.stringify({ schemaVersion: 8, player: oldR2Player, savedAtMs, devNonce: 1, pendingMs: 0 });
      await page.goto(origin + away);
      await page.evaluate(({ legacyKey, original }) => localStorage.setItem(legacyKey, original), { legacyKey, original });
      await page.goto(origin);
      await expect.poll(() => storage(page, indexed)).toMatchObject({ ...snapshot, balance: '2400' });
      await openAttack(page);
      await (await promptUpgrade(page)).click();
      await expect(confirmation(page)).toBeHidden();
      await expect.poll(() => storage(page, indexed)).toMatchObject({ ...snapshot, level: 2, credit: 20_880 });
      await page.reload();
      await expect.poll(() => storage(page, indexed)).toMatchObject({ ...snapshot, level: 2, credit: 20_880, balance: '2400' });
      await page.goto(origin + away);
      const before = await storage(page, indexed);
      expect(before.backups).toContainEqual([legacyKey + '-pre-gongfa-slot', original]);
      const mixed = JSON.stringify({ ...JSON.parse(before.raw!), player: oldR2Player }, null, 2);
      await replacePublishedPlayer(page, indexed, mixed);
      const changed = await storage(page, indexed);
      expect(changed).toMatchObject({ raw: mixed, revision: before.revision, backups: before.backups, balance: '2400', qi: 200_000 });
      expect(changed.credit).toBeUndefined();
      expect(changed.receipt).toBeUndefined();
      for (let visit = 0; visit < 2; visit++) {
        await page.goto(origin);
        await expect(page.getByRole('alert')).toContainText('本地存档无法读取，原数据已保留');
        expect(await storage(page, indexed)).toEqual(changed);
        await page.clock.runFor(6000);
        expect(await storage(page, indexed)).toEqual(changed);
        if (!visit) await page.screenshot({ path: info.outputPath('corrupt-r1-preserved.png') });
        await page.goto(origin + away);
        expect(await storage(page, indexed)).toEqual(changed);
        expect(await page.evaluate((key) => localStorage.getItem(key), legacyKey)).toBe(original);
      }
    });

    test('both windows confirm through the UI, failed transaction rolls back and restart keeps the winner', async ({ context }, info) => {
      const savedAtMs = Date.now();
      const raw = JSON.stringify({ schemaVersion: 7, player: cases.v2, savedAtMs, devNonce: 1, pendingMs: 0 });
      await context.addInitScript(({ legacyKey, raw }) => {
        if (!localStorage.getItem(legacyKey)) localStorage.setItem(legacyKey, raw);
      }, { legacyKey, raw });
      const a = await context.newPage(), b = await context.newPage();
      if (!indexed) await Promise.all([a, b].map((page) => page.setViewportSize({ width: 1366, height: 900 })));
      await Promise.all([installClock(a), installClock(b)]);
      await a.goto(origin);
      expect(await a.evaluate(() => ({ secure: isSecureContext, locks: !!navigator.locks })))
        .toEqual({ secure: !indexed, locks: !indexed });
      await expect.poll(() => storage(a, indexed)).toMatchObject(snapshot);
      await b.goto(origin);
      await Promise.all([openAttack(a), openAttack(b)]);
      const confirm = await Promise.all([promptUpgrade(a), promptUpgrade(b)]);
      await Promise.all(confirm.map((button) => button.click()));
      await expect.poll(() => storage(a, indexed)).toMatchObject({ ...snapshot, level: 2, credit: 20_880 });
      await expect.poll(async () => (await Promise.all([confirmation(a).isVisible(), confirmation(b).isVisible()])).filter(Boolean).length).toBe(1);
      const [writer, other] = await confirmation(a).isVisible() ? [b, a] : [a, b];
      await expect(confirmation(other).getByRole('status')).toContainText('未保存');
      await other.goto(origin + away);

      await injectWriteFailure(writer, indexed);
      const committed = await storage(writer, indexed);
      await (await promptUpgrade(writer)).click();
      await expect(confirmation(writer).getByRole('status')).toContainText('保存失败');
      expect(await storage(writer, indexed)).toEqual(committed);
      await writer.screenshot({ path: info.outputPath('write-failure.png') });
      await writer.evaluate(() => window.dispatchEvent(new Event('qa-storage-repair')));
      await confirmation(writer).getByRole('button', { name: '确认', exact: true }).click();
      await expect(confirmation(writer)).toBeHidden();
      await expect.poll(() => storage(writer, indexed)).toMatchObject({ ...snapshot, level: 3, credit: 20_720 });
      await writer.clock.runFor(5500);
      await writer.goto(origin + away);
      await other.goto(origin);
      await openAttack(other);
      await expect(other.getByRole('button', { name: /凝炁玄芒诀 白阶 3\/3 层/ })).toBeVisible();
      expect(await storage(other, indexed)).toMatchObject({ ...snapshot, level: 3, credit: 20_720 });
      await other.screenshot({ path: info.outputPath('reopened.png') });
    });

    test('logging in releases local writing and logging out reloads the commits of another visible window', async ({ context }, info) => {
      test.skip(!process.env.GONGFA_TEST_CLOUD_WRITER, 'Run alone against the isolated auth rate-limit bucket');
      const account = indexed ? 'browser_gongfa_indexed' : 'browser_gongfa_locks';
      await context.addInitScript(({ legacyKey, player }) => {
        if (!localStorage.getItem(legacyKey))
          localStorage.setItem(legacyKey, JSON.stringify({ schemaVersion: 7, player, savedAtMs: Date.now(), devNonce: 1, pendingMs: 0 }));
      }, { legacyKey, player: cases.v2 });
      const cloud = await context.newPage(), solo = await context.newPage();
      await cloud.goto(origin);
      await expect.poll(() => storage(cloud, indexed)).toMatchObject(snapshot);
      await solo.goto(origin);
      await expect.poll(() => Promise.all([cloud, solo].map((page) => page.evaluate(() => document.visibilityState))))
        .toEqual(['visible', 'visible']);
      await cloud.getByRole('button', { name: '设置', exact: true }).click();
      const settings = cloud.getByRole('dialog', { name: '系统设置' });
      await settings.getByLabel('账号', { exact: true }).fill(account);
      await settings.getByLabel('密码', { exact: true }).fill('browser-gongfa-password');
      await settings.getByRole('button', { name: '登录云籍' }).click();
      await expect(settings).toBeHidden();
      await expect(cloud.getByLabel('云端同步状态')).toContainText(account);
      await cloud.screenshot({ path: info.outputPath('cloud-window.png') });

      await openAttack(solo);
      await (await promptUpgrade(solo)).click();
      await expect(confirmation(solo)).toBeHidden();
      await expect.poll(() => storage(solo, indexed)).toMatchObject({ ...snapshot, level: 2, credit: 20_880 });
      await cloud.getByRole('button', { name: '设置', exact: true }).click();
      await settings.getByRole('button', { name: '本地单机体验' }).click();
      await expect(settings).toBeHidden();
      await solo.goto(origin + away);

      await openAttack(cloud);
      await expect(cloud.getByRole('button', { name: /凝炁玄芒诀 白阶 2\/3 层/ })).toBeVisible();
      if (!indexed) {
        await expect.poll(() => cloud.evaluate(async () => (await navigator.locks.query()).pending?.length ?? 0)).toBe(0);
      }
      await (await promptUpgrade(cloud)).click();
      await expect(confirmation(cloud)).toBeHidden();
      await cloud.goto(origin + away);
      await solo.goto(origin);
      await expect.poll(() => storage(solo, indexed)).toMatchObject({ ...snapshot, level: 3, credit: 20_720 });
    });

    for (const [label, player] of Object.entries(cases)) {
      test(`identical database fixture ${label} preserves its raw input after reload`, async ({ page }) => {
        test.skip(!process.env.VITE_CULTIVATION_RULES_EFFECTIVE_AT, 'Run with active cultivation rules V1.2');
        const savedAtMs = await installClock(page);
        const raw = JSON.stringify({ schemaVersion: 7, player, savedAtMs, pendingMs: 0, devNonce: 1 });
        await page.addInitScript(({ legacyKey, raw }) => {
          if (!localStorage.getItem(legacyKey)) localStorage.setItem(legacyKey, raw);
        }, { legacyKey, raw });
        await page.goto(origin);
        for (const restart of [false, true]) {
          if (restart) await page.reload();
          if (label === 'v2') {
            await expect.poll(() => storage(page, indexed)).toMatchObject({ ...snapshot, source: 2, old: '57600', balance: '2400' });
            expect((await storage(page, indexed)).backups).toContainEqual([
              legacyKey + '-pre-gongfa-slot', raw,
            ]);
          } else {
            await expect(page.getByText(/本地存档无法读取，原数据已保留/)).toBeVisible();
            await page.clock.runFor(6000);
            expect(await storage(page, indexed)).toMatchObject({ raw: null, backups: [] });
          }
          expect(await page.evaluate((key) => localStorage.getItem(key), legacyKey)).toBe(raw);
        }
      });
    }
  });
}

for (const [sourceKey, backupKey] of [[previousKey, previousKey + '-pre-r1'], [mainKey, mainKey + '-pre-indexed-db']]) {
  test(`ordinary HTTP can retry an aborted first import of ${sourceKey} without partial archives`, async ({ page }) => {
    const origin = 'http://gongfa-http.test:5184';
    const savedAtMs = await installClock(page);
    const upgraded = g.upgradeSkill(g.migrateLegacyGongfa(oldR2Player, 'a'.repeat(64)), book);
    expect(upgraded.ok).toBe(true);
    const raw = JSON.stringify({ schemaVersion: 8, player: upgraded.nextState, savedAtMs, devNonce: 1,
      pendingMs: 0, ...(sourceKey === mainKey ? { revision: 257, resetId: 'prior-role' } : {}) });
    await page.addInitScript(({ sourceKey, raw }) => {
      localStorage.setItem(sourceKey, raw);
      if (sessionStorage.getItem('qa-storage-repaired')) return;
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...params: Parameters<typeof put>) {
        const request = put.apply(this, params);
        if (this.name === 'character') request.addEventListener('success', () => this.transaction.abort(), { once: true });
        return request;
      };
    }, { sourceKey, raw });
    await page.goto(origin);
    await expect(page.getByText(/本地保存失败，操作未提交/)).toBeVisible();
    expect(await storage(page, true)).toMatchObject({ raw: null, backups: [] });
    expect(await page.evaluate((key) => localStorage.getItem(key), sourceKey)).toBe(raw);
    await page.evaluate(() => sessionStorage.setItem('qa-storage-repaired', 'true'));
    await page.reload();
    const expected = { ...snapshot, level: 2, credit: 20_880, balance: '2400', receipt: upgraded.nextState.gongfaMigration };
    await expect.poll(() => storage(page, true)).toMatchObject(expected);
    const first = await storage(page, true);
    expect(first.backups).toEqual([[backupKey, raw]]);
    if (sourceKey === mainKey) expect(first).toMatchObject({ revision: 258, resetId: 'prior-role' });
    await page.goto(origin + away);
    await page.goto(origin);
    await expect.poll(() => storage(page, true)).toMatchObject(expected);
    expect((await storage(page, true)).backups).toEqual(first.backups);
    expect(await page.evaluate((key) => localStorage.getItem(key), sourceKey)).toBe(raw);
  });
}

test('ordinary HTTP can retry a confirmed restart after an aborted write with a malformed original', async ({ page }) => {
  const origin = 'http://gongfa-http.test:5184';
  const raw = '{ "schemaVersion": 8, "player":\n';
  await installClock(page);
  await page.goto(origin + away);
  await page.evaluate(({ mainKey, raw }) => localStorage.setItem(mainKey, raw), { mainKey, raw });
  await page.goto(origin);
  await expect(page.getByText('临时进度 · 不保存')).toBeVisible();
  await page.getByRole('button', { name: '重新开始…' }).click();
  const dialog = page.getByRole('dialog', { name: '确认重新开始' });
  const submit = dialog.getByRole('button', { name: '备份并创建新角色' });
  await dialog.getByRole('checkbox').check();
  await injectWriteFailure(page, true);
  await submit.click();
  await expect(dialog.getByRole('alert')).toContainText('本地保存失败');
  expect((await storage(page, true)).raw).toBeNull();
  expect(await page.evaluate((key) => localStorage.getItem(key), mainKey)).toBe(raw);
  await page.evaluate(() => window.dispatchEvent(new Event('qa-storage-repair')));
  await submit.click();
  await expect(dialog).toBeHidden();
  expect(await storage(page, true)).toMatchObject({ revision: 1, credit: 0, level: 1 });
  expect(await page.evaluate((key) => localStorage.getItem(key), mainKey)).toBe(raw);
  await page.reload();
  await expect(page.getByText('临时进度 · 不保存')).toHaveCount(0);
  expect(await storage(page, true)).toMatchObject({ credit: 0, level: 1 });
});

test('ordinary HTTP rejects a mixed R1 localStorage import even with a valid historical fallback', async ({ page }) => {
  const origin = 'http://gongfa-http.test:5184';
  const savedAtMs = await installClock(page);
  const original = { schemaVersion: 8, player: oldR2Player, savedAtMs, devNonce: 1, pendingMs: 0 };
  const raw = JSON.stringify({ ...original, revision: 257, resetId: 'prior-role' }, null, 2);
  const legacy = JSON.stringify(original);
  const retained = `${mainKey}-pre-cultivation-v3`;
  await page.goto(origin + away);
  await page.evaluate(({ mainKey, raw, legacyKey, legacy, retained }) => {
    localStorage.setItem(mainKey, raw);
    localStorage.setItem(legacyKey, legacy);
    localStorage.setItem(retained, 'existing backup');
  }, { mainKey, raw, legacyKey, legacy, retained });
  for (let visit = 0; visit < 2; visit++) {
    await page.goto(origin);
    await expect(page.getByRole('alert')).toContainText('本地存档无法读取，原数据已保留');
    await page.clock.runFor(6000);
    await page.goto(origin + away);
    expect(await storage(page, true)).toMatchObject({ raw: null, backups: [] });
    expect(await page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), [mainKey, legacyKey, retained]))
      .toEqual([raw, legacy, 'existing backup']);
  }
});

test('ordinary HTTP cancels a queued local autosave when cloud authentication completes', async ({ context }) => {
  test.skip(!process.env.GONGFA_TEST_CLOUD_WRITER, 'Run alone against the isolated auth rate-limit bucket');
  const origin = 'http://gongfa-http.test:5184';
  await context.addInitScript(({ legacyKey, player }) => {
    if (!localStorage.getItem(legacyKey))
      localStorage.setItem(legacyKey, JSON.stringify({ schemaVersion: 7, player, savedAtMs: Date.now(), devNonce: 1, pendingMs: 0 }));
  }, { legacyKey, player: cases.v2 });
  const cloud = await context.newPage(), solo = await context.newPage();
  await Promise.all([installClock(cloud), installClock(solo)]);
  await cloud.goto(origin);
  await expect.poll(() => storage(cloud, true)).toMatchObject(snapshot);
  await solo.goto(origin);
  await openAttack(solo);
  await cloud.getByRole('button', { name: '设置', exact: true }).click();
  const settings = cloud.getByRole('dialog', { name: '系统设置' });
  await settings.getByLabel('账号', { exact: true }).fill('browser_gongfa_abort');
  await settings.getByLabel('密码', { exact: true }).fill('browser-gongfa-password');
  // Playwright advances every page in this context together. Park the second
  // page on an image so its legitimate autosave cannot change this baseline.
  await solo.goto(origin + away);
  const before = await storage(solo, true);
  let releaseAuth!: () => void;
  const authGate = new Promise<void>((resolve) => { releaseAuth = resolve; });
  await cloud.route('**/api/auth/login', async (route) => { await authGate; await route.continue(); });
  await settings.getByRole('button', { name: '登录云籍' }).click();

  await cloud.evaluate(async () => {
    const open = indexedDB.open('xianxia-local-save', 1);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const hold = db.transaction('character', 'readwrite');
    const store = hold.objectStore('character');
    const transaction = IDBDatabase.prototype.transaction;
    let holding = true;
    let queued = 0;
    IDBDatabase.prototype.transaction = function (...args: Parameters<typeof transaction>) {
      const tx = transaction.apply(this, args);
      if (this.name === 'xianxia-local-save' && args[1] === 'readwrite') {
        queued++;
        document.body.dataset.queuedLocalWrites = String(queued);
        tx.addEventListener('abort', () => { document.body.dataset.queuedLocalAborted = 'yes'; });
      }
      return tx;
    };
    const waitForRelease = () => { if (holding) store.get('slots').onsuccess = waitForRelease; };
    hold.oncomplete = () => db.close();
    window.addEventListener('qa-release-local-database', () => {
      holding = false;
      IDBDatabase.prototype.transaction = transaction;
    }, { once: true });
    await new Promise<void>((resolve, reject) => {
      const acquired = store.get('slots');
      acquired.onsuccess = () => { waitForRelease(); resolve(); };
      acquired.onerror = () => reject(acquired.error);
    });
  });
  await cloud.clock.runFor(5500);
  await expect(cloud.locator('body')).toHaveAttribute('data-queued-local-writes', '1');
  releaseAuth();
  await expect(settings).toBeHidden();
  await expect(cloud.getByLabel('云端同步状态')).toContainText('browser_gongfa_abort');
  await cloud.evaluate(() => window.dispatchEvent(new Event('qa-release-local-database')));
  await expect(cloud.locator('body')).toHaveAttribute('data-queued-local-aborted', 'yes');
  expect((await storage(solo, true)).raw === before.raw).toBe(true);
});

import { expect, test, type Page } from '@playwright/test';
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
    const stored = raw ? JSON.parse(raw) as { player: PlayerState; revision: number } : null;
    return {
      raw: raw ?? null,
      source: stored?.player.cultivationV3?.migration.fromVersion,
      old: stored?.player.cultivationV3?.migration.oldBalanceMicro,
      balance: stored?.player.realm.cultivationMicro,
      round: stored?.player.cultivationRoundWork,
      revision: stored?.revision,
      level: stored?.player.skills.learned[book].level,
      credit: stored?.player.migrationStudyQiCredit,
      qi: stored?.player.spiritQi,
      backups: [...slots].filter(([key]) => key.includes('-pre-')),
    };
  }, { indexed, mainKey, book });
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
    const upgraded = g.upgradeSkill(g.migrateLegacyGongfa(cases.v2, 'a'.repeat(64)), book);
    expect(upgraded.ok).toBe(true);
    const raw = JSON.stringify({ schemaVersion: 7, player: upgraded.nextState, savedAtMs: Date.now(), devNonce: 1,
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
    await expect.poll(() => storage(page, true)).toMatchObject({ ...snapshot, level: 2, credit: 20_880 });
    expect((await storage(page, true)).backups).toContainEqual([backupKey, raw]);
  });
}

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

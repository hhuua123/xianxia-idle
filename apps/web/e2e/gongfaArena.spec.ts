import { expect, test } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const g = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;

for (const [width, realm, slots] of [
  [375, 'mortal', 4],
  [390, 'foundation', 5],
  [1280, 'yuanying', 6],
] as const) {
  test(`功法书案与真实演武 ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    const player = g.createInitialPlayerState();
    player.realm.realmId = realm;
    player.lifespan.base = g.getRealmConfig(realm).baseLifespan;
    player.spiritQi = 1000;
    player.skills.learned.blaze = { level: 1 };
    await page.addInitScript((player) => {
      if (localStorage.getItem('xianxia-local-save-v1')) return;
      localStorage.setItem(
        'xianxia-local-save-v1',
        JSON.stringify({
          schemaVersion: 7,
          player,
          savedAtMs: Date.now(),
          pendingMs: 0,
          devNonce: 1,
        }),
      );
    }, player);
    await page.goto('/');
    if (width === 390) await toggleTheme(page);
    await navigateTo(page, '功法');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const slotList = page.getByRole('list', { name: '出战槽位' });
    await expect(slotList).toHaveCount(0);
    await expect(
      page.locator('.gongfa-stage-origin .gongfa-stage-background'),
    ).toHaveAttribute('src', '/assets/ui/gongfa_desk_bg.webp');
    await expect(page.locator('.gongfa-origin-stage img')).toHaveAttribute(
      'src',
      '/assets/ui/manual_book.png',
    );
    await expect(page.locator('.gongfa-detail')).toContainText(
      g.getSkillConfig('manual_breath')!.lore,
    );
    await expect(page.getByText('修行总览')).toBeVisible();
    await expect(page.locator('.gongfa-detail')).toContainText('归元吐纳诀');
    await expect(page.locator('.gongfa-detail')).toContainText('+12');
    await expect(page.locator('.gongfa-detail')).not.toContainText('+12.0');
    await page.screenshot({ path: testInfo.outputPath('gongfa-origin.png') });
    await button('消耗灵气升重').click();
    const upgrade = page.getByRole('dialog', { name: '升重 · 归元吐纳诀' });
    await expect(upgrade).toContainText('第 1 重 → 第 2 重');
    await expect(upgrade).toContainText('所需灵气 80');
    await expect(upgrade.getByText('主修修炼效率').locator('..')).toContainText(
      '×1 → ×1.1',
    );
    await button('确认升重').click();
    await expect(page.locator('.gongfa-detail')).toContainText('2/9 重');
    await button('出战招式').click();
    await expect(
      page.locator('.gongfa-stage-active .gongfa-stage-background'),
    ).toHaveAttribute('src', '/assets/ui/gongfa_moves_bg.webp');
    await expect(slotList.getByRole('listitem')).toHaveCount(slots);
    await expect(page.locator('.gongfa-origin-stage')).toHaveCount(0);
    await expect(page.locator('.gongfa-books')).toContainText('神识消耗');
    await button('第 2 槽 · + 配置招式').click();
    await button('装配离火诀').press('Enter');
    await button('换位').click();
    await expect(page.getByRole('dialog', { name: '配置第 2 槽' })).toContainText(
      '当前位于第 1 槽，装配后将移至第 2 槽',
    );
    await button('装配流云斩').click();
    await expect(slotList.getByRole('listitem').first()).toContainText('离火诀');
    await expect(slotList.getByRole('listitem').nth(1)).toContainText('流云斩');
    await button('识海秘法').click();
    await expect(slotList).toHaveCount(0);
    await expect(
      page.locator('.gongfa-stage-passive .gongfa-stage-background'),
    ).toHaveAttribute('src', '/assets/ui/gongfa_mind_bg.webp');
    await expect(page.getByRole('progressbar', { name: '识海容量' })).toHaveAttribute(
      'aria-valuetext',
      `0 / ${g.getSkillCapacity(player).passive}`,
    );
    await expect(page.getByText('宗门藏书阁兑换秘籍，于纳戒研习。')).toBeVisible();
    expect(
      await page.locator('.gongfa-content').evaluate((el) => el.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath('gongfa-passive.png') });
    await button('出战招式').click();
    if (width === 1280) {
      const footer = (await button('前往演武试招').boundingBox())!;
      const content = (await page.locator('.gongfa-content').boundingBox())!;
      expect(footer.y + footer.height).toBeLessThan(content.y + content.height);
    }
    await page.screenshot({ path: testInfo.outputPath('gongfa-moves.png') });
    await button('前往演武试招').click();
    await expect(slotList.getByRole('listitem').first()).toContainText('离火诀');
    await expect(page.locator('.arena-stage img')).toBeVisible();
    await expect(page.getByRole('progressbar')).toHaveCount(4);
    expect(
      await page
        .locator('.lobby-subview-content')
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    if (width !== 1280) {
      const card = (await page.locator('.arena-statuses').boundingBox())!;
      const image = (await page.locator('.arena-stage img').boundingBox())!;
      expect(card.y + card.height).toBeLessThan(image.y);
    } else {
      const first = (await page.locator('.arena-status').first().boundingBox())!;
      const image = (await page.locator('.arena-stage img').boundingBox())!;
      expect(first.y + first.height).toBeLessThan(image.y + (image.height * 228) / 560);
    }
    await page.screenshot({ path: testInfo.outputPath('arena.png') });
    const saved = await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('xianxia-local-save-v1')!)
          .player as sharedModule.PlayerState,
    );
    const dummy = g.SKILL_CONFIG.dummies[2];
    const expected = g.runBattle(
      g.createPlayerCombatUnit(saved),
      g.createDummyCombatUnit(dummy),
      g.SKILL_CONFIG.battle.trainingSeed,
      [],
      { recordCastDetails: true },
    );
    const casts = expected.logs.filter((log) => log.actor === 'player' && log.cast);
    await button('开始演武').click();
    await button('2x').click();
    await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(1);
    await page.getByRole('radio', { name: /筑基木人/ }).check();
    await expect(button('开始演武')).toBeEnabled();
    await expect(page.locator('.arena-event')).toHaveCount(0);
    await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(0);
    await button('开始演武').click();
    await button('瞬间跳过').click();
    const diagnosis = page.locator('.arena-diagnosis');
    await expect(diagnosis.getByText('总回合').locator('..')).toContainText(
      String(expected.totalRounds),
    );
    await expect(diagnosis.getByText('总神识消耗').locator('..')).toContainText(
      String(Math.floor(casts.reduce((sum, log) => sum + log.cast!.spiritSpent, 0))),
    );
    await expect(diagnosis.getByText('神识不足转为普攻').locator('..')).toContainText(
      `${casts.filter((log) => log.cast!.fallback).length} 次`,
    );
    await diagnosis.getByText('详细演武记录').click();
    await expect(diagnosis.locator('li')).toHaveCount(expected.logs.length);
    await expect(diagnosis.locator('.arena-history')).not.toContainText(/\d+\.\d+/);
    await button('再演一次').click();
    await button('回到配招').click();
    await button('前往演武试招').click();
    await expect(button('开始演武')).toBeEnabled();
    await expect(diagnosis).toHaveCount(0);
    await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(0);
  });
}

test('复用移动端低动效回放并清理切换目标、页签与退出的计时器', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const active = new Set<number>();
    const browserWindow: Window = window;
    const schedule = browserWindow.setTimeout.bind(browserWindow);
    const cancel = browserWindow.clearTimeout.bind(browserWindow);
    browserWindow.setTimeout = (fn, delay, ...args: unknown[]) => {
      if (typeof fn !== 'function' || (delay !== 480 && delay !== 240))
        return schedule(fn, delay, ...args);
      const id = schedule(() => {
        active.delete(id);
        fn(...args);
      }, delay);
      active.add(id);
      return id;
    };
    browserWindow.clearTimeout = (id) => {
      if (typeof id === 'number') active.delete(id);
      cancel(id);
    };
    Object.defineProperty(window, 'arenaPendingReplay', { get: () => active.size });
  });
  await page.goto('/');
  await navigateTo(page, '功法');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('前往演武试招').click();
  const pending = () => page.evaluate(() => Reflect.get(window, 'arenaPendingReplay'));
  await button('开始演武').click();
  await expect.poll(pending).toBe(1);
  await page.getByRole('radio', { name: /练气木人/ }).check();
  await expect.poll(pending).toBe(0);
  await button('开始演武').click();
  await expect.poll(pending).toBe(1);
  await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(1);
  await button('回到配招').click();
  await expect.poll(pending).toBe(0);
  await button('前往演武试招').click();
  await button('开始演武').click();
  await expect.poll(pending).toBe(1);
  await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(1);
  await button('返回大厅').click();
  await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(0);
  await expect.poll(pending).toBe(0);
});

for (const speed of [1, 2]) {
  test(`默认演武 ${speed}x 玩家出招与木人接手逐帧切换高亮`, async ({ page }) => {
    const at = new Date('2026-11-30T08:00:00Z');
    await page.clock.install({ time: at });
    await page.clock.pauseAt(new Date(at.getTime() + 1000));
    await page.goto('/');
    await navigateTo(page, '功法');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await button('前往演武试招').click();
    await button('开始演武').click();
    await button(`${speed}x`).click();
    const active = page.locator('.gongfa-slots li[data-active="true"]');
    const event = page.locator('.arena-event');
    const interval = 480 / speed;
    await page.clock.runFor(interval - 1);
    await expect(event).toContainText('演武开始');
    await page.clock.runFor(1);
    await expect(event).not.toContainText('演武开始');
    const unit = g.createPlayerCombatUnit(g.createInitialPlayerState());
    const dummy = g.createDummyCombatUnit(g.SKILL_CONFIG.dummies[0]);
    const { logs } = g.runBattle(unit, dummy, g.SKILL_CONFIG.battle.trainingSeed);
    const checkpoints = [
      {
        index: logs.findIndex(
          (log) => log.round === 1 && log.actor === unit.id && log.kind === 'cast',
        ),
        name: '无名散修施展「流云斩」',
        count: 1,
      },
      {
        index: logs.findIndex(
          (log) => log.round === 2 && log.actor === dummy.id && log.kind === 'cast',
        ),
        name: '锻体木人施展「青玉障」',
        count: 0,
      },
      {
        index: logs.findIndex(
          (log) => log.round === 2 && log.actor === unit.id && log.kind === 'cast',
        ),
        name: '无名散修施展「流云斩」',
        count: 1,
      },
    ];
    let index = 1;
    for (const checkpoint of checkpoints) {
      expect(checkpoint.index).toBeGreaterThanOrEqual(index);
      while (index < checkpoint.index) {
        await page.clock.runFor(interval);
        index++;
      }
      await expect(event).toContainText(`第 ${logs[index].round} 回合`);
      await expect(event).toContainText(checkpoint.name);
      await expect(active).toHaveCount(checkpoint.count);
    }
    await button('瞬间跳过').click();
    await expect(page.getByRole('heading', { name: '实战诊断' })).toBeVisible();
    await expect(active).toHaveCount(0);
  });
}

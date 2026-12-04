import { expect, test } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const g = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;

for (const [width, realm, slots] of [
  [375, 'mortal', 1],
  [390, 'foundation', 2],
  [1280, 'yuanying', 3],
] as const) {
  test(`功法书案与真实演武 ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    let player = g.createInitialPlayerState();
    player.realm.realmId = realm;
    player.lifespan.base = g.getRealmConfig(realm).baseLifespan;
    player.spiritQi = 1000;
    if (realm !== 'mortal') {
      player = g.joinSect(player,'qingyun').nextState;
      g.grantGongfa(player,'gf_qingyun_attack_green');
    }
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
    const currentOrigin = player.skills.originSkillId!;
    const currentArt = currentOrigin === 'gf_common_origin'
      ? '/assets/gongfa/gf_common_origin.webp'
      : '/assets/gongfa/manuals_v2/gf_qingyun_origin_green.webp';
    await expect(page.locator('.gongfa-origin-stage img')).toHaveAttribute('src', currentArt);
    await expect(page.getByText('修行总览')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('gongfa-origin.png') });
    const origin = page.locator('.gongfa-book-select').filter({hasText:'引元养真经'});
    await origin.click();
    const detail = page.getByRole('dialog', { name: '引元养真经' });
    await expect(detail).toContainText(g.getGongfa('gf_common_origin')!.intro);
    await expect(detail.locator('img')).toHaveAttribute('src', '/assets/gongfa/gf_common_origin.webp');
    await expect(detail).toContainText('第 1 层 → 第 2 层');
    await expect(detail).toContainText('本次费用 80 灵气');
    await button('消耗灵气升层').click();
    await page.getByRole('dialog',{name:'确认修炼功法'}).getByRole('button',{name:'确认',exact:true}).click();
    await expect(detail).toContainText('2/3 层');
    await page.keyboard.press('Escape');
    await button('攻击功法').click();
    await expect(page.locator('.gongfa-stage-attack .gongfa-stage-background')).toHaveAttribute(
      'src', '/assets/ui/gongfa_moves_bg.webp',
    );
    await expect(slotList.getByRole('listitem')).toHaveCount(slots);
    if (slots > 1) {
      await button('第 2 槽 · + 配置招式').click();
      await page.locator('.gongfa-choice').filter({hasText:'凌霄破罡诀'}).getByRole('button').press('Enter');
      await button('前移 凌霄破罡诀').press('Enter');
      await expect(slotList.getByRole('listitem').first()).toContainText('凌霄破罡诀');
    }
    await button('防御功法').click();
    await expect(slotList).toHaveCount(0);
    await expect(page.locator('.gongfa-stage-defense .gongfa-stage-background')).toHaveAttribute(
      'src', '/assets/ui/gongfa_mind_bg.webp',
    );
    await expect(page.locator('.gongfa-stage-controls')).toContainText(`1 / ${g.getSkillCapacity(player).defense} 槽`);
    expect(await page.locator('.gongfa-content').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath('gongfa-defense.png') });
    await button('攻击功法').click();
    if (width === 1280) {
      const footer = (await button('前往演武试招').boundingBox())!;
      const content = (await page.locator('.gongfa-content').boundingBox())!;
      expect(footer.y + footer.height).toBeLessThan(content.y + content.height);
    }
    await page.screenshot({ path: testInfo.outputPath('gongfa-moves.png') });
    await button('前往演武试招').click();
    await expect(slotList.getByRole('listitem').first()).toContainText(slots > 1 ? '凌霄破罡诀' : '凝炁玄芒诀');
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
        JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!)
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
    await expect(diagnosis.getByText('无可用功法转为普攻').locator('..')).toContainText(
      `${casts.filter((log) => log.cast!.fallback).length} 次`,
    );
    await diagnosis.getByText('详细演武记录').click();
    await expect(diagnosis.locator('.arena-history li')).toHaveCount(expected.logs.length);
    await expect(diagnosis.locator('.arena-history')).toContainText('施展');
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
        name: '无名散修施展「凝炁玄芒诀」',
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
        name: '回退普攻',
        count: 0,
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

for (const width of [375, 1366]) {
  test(`跨法库槽位与条件详情 ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    let player = g.createInitialPlayerState();
    player.realm.realmId = 'foundation';
    player.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
    player.spiritQi = 1000;
    player = g.joinSect(player, 'qingyun').nextState;
    await page.addInitScript((state) => {
      if (!localStorage.getItem('xianxia-local-save-gongfa-v1-r1'))
        localStorage.setItem('xianxia-local-save-gongfa-v1-r1', JSON.stringify({
          schemaVersion: 7, player: state, pendingMs: 0, devNonce: 1, savedAtMs: Date.now(), revision: 1,
        }));
    }, player);
    await page.goto('/');
    if (width > 375) await toggleTheme(page);
    await navigateTo(page, '功法');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const library = page.getByRole('combobox', { name: '功法法库' });
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-local-save-gongfa-v1-r1')!).player as sharedModule.PlayerState);
    await button('攻击功法').click();
    await library.selectOption('badao');
    const active = button('第 1 槽 · 流云御剑诀');
    await active.press('Enter');
    const attack = page.getByRole('dialog', { name: '流云御剑诀' });
    await expect(attack).toBeVisible();
    await attack.getByRole('button', { name: '消耗灵气升层' }).click();
    await page.getByRole('dialog', { name: '确认修炼功法' }).getByRole('button', { name: '确认', exact: true }).click();
    await expect(attack).toContainText('2/3 层');
    expect((await saved()).skills.learned.gf_qingyun_attack_white.level).toBe(2);
    await page.keyboard.press('Escape');
    await expect(active).toBeFocused();

    await page.getByRole('button', { name: /烬海归寂斩/ }).click();
    const health = page.getByRole('dialog', { name: '烬海归寂斩' });
    await expect(health).toContainText('施放本招前，若目标气血不高于 40%');
    await page.screenshot({ path: testInfo.outputPath('condition-health.png') });
    await page.keyboard.press('Escape');
    await library.selectOption('qingyun');
    await page.getByRole('button', { name: /照隙天剑诀/ }).click();
    const resist = page.getByRole('dialog', { name: '照隙天剑诀' });
    await expect(resist).toContainText('本招结算伤害前，若目标已被破甲或已有物抗降低');
    await page.screenshot({ path: testInfo.outputPath('condition-resistance.png') });
    await page.keyboard.press('Escape');

    await button('防御功法').click();
    await library.selectOption('badao');
    const defenseSlot = page.locator('.gongfa-passive-equipped').getByRole('button', { name: '清罡护剑诀', exact: true });
    await defenseSlot.click();
    const defense = page.getByRole('dialog', { name: '清罡护剑诀' });
    await expect(defense).toBeVisible();
    await expect(defense.getByRole('heading', { name: '清罡护剑诀', exact: true })).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('cross-library-defense.png') });
    await defense.getByRole('button', { name: '卸下', exact: true }).click();
    await page.keyboard.press('Escape');
    expect((await saved()).skills.passiveSkillIds).not.toContain('gf_qingyun_defense_white');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

  test(`内视精确显示本源生命增量 ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    // Keep this exact source-value regression on its historical ruleset.
    await page.addInitScript(player=>localStorage.setItem('xianxia-local-save-gongfa-v1-r1',JSON.stringify({
      schemaVersion:7,player,savedAtMs:Date.now(),pendingMs:0,devNonce:1,revision:1,
    })),g.createInitialPlayerState());
    await page.goto('/');
    if (width > 375) await toggleTheme(page);
    await navigateTo(page, '内视');
    await page.getByRole('button', { name: '查看生命来源' }).click();
    const source = page.getByRole('dialog', { name: '生命来源' }).locator('article').filter({ hasText: '固定来源合计' });
    await expect(source).toContainText('引元养真经');
    await expect(source).toContainText('+1.185');
    await page.screenshot({ path: testInfo.outputPath('origin-exact-delta.png') });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('真实演武回放显示减伤来源与状态生效时钟', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 900 });
  const at = new Date('2026-11-30T08:00:00Z');
  await page.clock.install({ time: at });
  await page.clock.pauseAt(new Date(at.getTime() + 1000));
  let player = g.createInitialPlayerState();
  player.realm.realmId = 'foundation';
  player.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  player = g.joinSect(player, 'qingyun').nextState;
  await page.addInitScript((state) => localStorage.setItem('xianxia-local-save-gongfa-v1-r1', JSON.stringify({
    schemaVersion: 7, player: state, pendingMs: 0, devNonce: 1, savedAtMs: Date.now(), revision: 1,
  })), player);
  await page.goto('/');
  await navigateTo(page, '功法');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('前往演武试招').click();
  await page.getByRole('radio', { name: /筑基木人/ }).check();
  await button('开始演武').click();
  const battle = g.runBattle(g.createPlayerCombatUnit(player), g.createDummyCombatUnit(g.SKILL_CONFIG.dummies[2]), g.SKILL_CONFIG.battle.trainingSeed);
  const firstReduction = battle.logs.findIndex((entry) => entry.mitigation?.sources.some((source) => source.name === '清罡护剑诀'));
  const firstStatus = battle.logs.findIndex((entry) => entry.player.gongfa?.statuses.some((status) => status.kind === 'next_accuracy'));
  const consumed = battle.logs.findIndex((entry, index) => index > firstStatus &&
    !entry.player.gongfa?.statuses.some((status) => status.kind === 'next_accuracy'));
  expect(Math.min(firstStatus, firstReduction, consumed)).toBeGreaterThan(0);
  let index = 0;
  for (const checkpoint of [firstReduction, firstStatus, consumed].sort((a, b) => a - b)) {
    while (index < checkpoint) {
      await page.clock.runFor(480);
      index++;
    }
    const status = page.locator('.arena-status-overlays').filter({ hasText: '下次命中提升' });
    if (checkpoint === firstReduction)
      await expect(page.locator('.arena-event')).toContainText('清罡护剑诀 · 物理分量减伤');
    if (checkpoint === firstStatus) {
      await expect(status).toContainText('余3次');
      await page.screenshot({ path: testInfo.outputPath('arena-status-clock.png') });
    }
    if (checkpoint === consumed) await expect(status).toHaveCount(0);
  }
  await button('瞬间跳过').click();
  await page.getByText('详细演武记录').click();
  await expect(page.locator('.arena-history')).toContainText('清罡护剑诀 · 物理分量减伤');
  await button('演武战报回放').click();
  const report = page.getByRole('dialog', { name: '演武战报' });
  await report.getByRole('button', { name: '跳过直达结算' }).click();
  await expect(report.locator('.battle-logs')).toContainText('清罡护剑诀 · 物理分量减伤');
});

test('公共及六派功法显示与门派表一致的来源', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  await toggleTheme(page);
  await navigateTo(page, '功法');
  await page.getByRole('button', { name: '攻击功法', exact: true }).click();
  const library = page.getByRole('combobox', { name: '功法法库' });
  await library.selectOption('common');
  await page.getByRole('button', { name: /^凝炁玄芒诀 白阶/ }).click();
  const common = page.getByRole('dialog', { name: '凝炁玄芒诀' });
  await expect(common).toContainText('散修启蒙');
  await expect(common).toContainText('来源 · 初入修行传授');
  await page.keyboard.press('Escape');
  for (const sect of g.SECTS) {
    await library.selectOption(sect.id);
    const book = g.GONGFA.find((skill) => skill.sectId === sect.id && skill.category === 'attack' &&
      skill.manualTier === 'green')!;
    await page.getByRole('button', { name: new RegExp(book.name) }).click();
    const dialog = page.getByRole('dialog', { name: book.name });
    await expect(dialog).toContainText(`${sect.name}藏书阁`);
    if (sect.id === 'yingyue') {
      await expect.poll(() => dialog.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(512);
      await page.screenshot({ path: testInfo.outputPath('canonical-sect-source.png') });
    }
    await page.keyboard.press('Escape');
  }
});

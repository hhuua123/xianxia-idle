import { enterWithPlayer as enterGame, settledPlayer } from './accountHelpers';
import { expect, test } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const g = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;

async function enterWithPlayer(page: Parameters<typeof enterGame>[0], player = g.createInitialPlayerState()) {
  if (!g.spiritRootTestBlocker(player)) player = g.testSpiritRoots(player,7,19).nextState;
  player.mapProgress.lessons = [...g.GUIDE_MODULES];
  if (player.qiV2) player.qiV2.rootTested = true;
  await enterGame(page, player);
}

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
    await enterWithPlayer(page, player);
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
      ? '/assets/gongfa/manuals_v2/gf_common_origin.webp'
      : '/assets/gongfa/manuals_v2/gf_qingyun_origin_green.webp';
    await expect(page.locator('.gongfa-origin-stage img')).toHaveAttribute('src', currentArt);
    await expect(page.getByText('修行总览').filter({visible:true}).first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('gongfa-origin.png') });
    const origin = page.locator('.gongfa-book-select').filter({hasText:'引元养真经'});
    await origin.click();
    const detail = page.getByRole('dialog', { name: '引元养真经' });
    await expect(detail).toContainText(g.getGongfa('gf_common_origin')!.intro);
    await expect(detail.locator('img')).toHaveAttribute('src', '/assets/gongfa/manuals_v2/gf_common_origin.webp');
    await expect(detail).toContainText('第 1 层 → 第 2 层');
    // 升层改为详情里直接「升级」，费用写作「消耗 N 灵气」，不再二次确认。
    if (!await detail.getByRole('button',{name:'升级',exact:true}).isVisible()) await detail.getByRole('button',{name:/下一页/}).click();
    await expect(detail).toContainText('消耗 80 灵气');
    await button('升级').click();
    await expect(detail).toContainText('2/3 层');
    await page.keyboard.press('Escape');
    await button('攻击功法').click();
    // 攻击、防御改为卷轴阵位：已开启槽位数随境界，未开启槽位显示解锁境界。
    await expect(page.locator('.gongfa-stage-attack.gongfa-scroll-stage')).toBeVisible();
    const attackSlots = page.locator('.gongfa-formation[aria-label="出战招谱"] li[data-locked="false"]');
    await expect(attackSlots).toHaveCount(slots);
    if (slots > 1) {
      await button('第 2 槽 · 配置功法').click();
      await page.locator('.gongfa-choice').filter({hasText:'凌霄破罡诀'}).getByRole('button').press('Enter');
      await button('前移 凌霄破罡诀').press('Enter');
      await expect(attackSlots.first()).toContainText('凌霄破罡诀');
    }
    await button('防御功法').click();
    await expect(slotList).toHaveCount(0);
    await expect(page.locator('.gongfa-stage-defense.gongfa-scroll-stage')).toBeVisible();
    await expect(page.locator('.gongfa-formation[aria-label="护身法阵"] header'))
      .toContainText(`已护持 1 / ${g.getSkillCapacity(player).defense}`);
    expect(await page.locator('.gongfa-content').evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath('gongfa-defense.png') });
    await button('攻击功法').click();
    if (width === 1280) {
      const footer = (await button('前往演武试招').boundingBox())!;
      const content = (await page.locator('.gongfa-content').boundingBox())!;
      expect(footer.y + footer.height).toBeLessThan(content.y + content.height);
    }
    await page.screenshot({ path: testInfo.outputPath('gongfa-moves.png') });
    await button('演武木人桩').click();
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
    const saved = await settledPlayer(page);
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
    await button('2 倍速').click();
    await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(1);
    await selectDummy(page, /筑基木人/);
    await expect(button('开始演武')).toBeEnabled();
    await expect(page.locator('.arena-event')).toHaveCount(0);
    await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(0);
    await button('开始演武').click();
    await button('跳过直达结算').click();
    if (width<600) await button('实战诊断').click();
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
    if(width<600) await page.keyboard.press('Escape');
    await button('再演一次').click();
    await button('功法配招').click();
    await button('演武木人桩').click();
    await expect(button('开始演武')).toBeEnabled();
    await expect(diagnosis).toHaveCount(0);
    await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(0);
  });
}

test('移动端低动效回放无突进，切换目标、页签与退出时卸载演出', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enterWithPlayer(page);
  await navigateTo(page, '功法');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const stage = page.locator('.xl-stage');
  await button('演武木人桩').click();
  await button('开始演武').click();
  await expect(stage).toHaveAttribute('data-reduced', 'true');
  await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(1);
  for (let i = 0; i < 6; i++) {
    await expect(page.locator('.xl-fx-on')).toHaveCount(0);
    await page.waitForTimeout(150);
  }
  await selectDummy(page, /练气木人/);
  await expect(stage).toHaveCount(0);
  await button('开始演武').click();
  await expect(stage).toHaveCount(1);
  await button('功法配招').click();
  await expect(stage).toHaveCount(0);
  await button('演武木人桩').click();
  await button('开始演武').click();
  await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(1);
  await button('返回大厅').click();
  await expect(stage).toHaveCount(0);
  await expect(page.locator('.gongfa-slots li[data-active="true"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('演武中打开战报回放时内联演出直接收势，不与弹窗同时播放', async ({ page }) => {
  await enterWithPlayer(page);
  await navigateTo(page, '功法');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('演武木人桩').click();
  await button('开始演武').click();
  if(await page.getByRole('dialog',{name:'实战诊断'}).isVisible())await page.keyboard.press('Escape');
  await button('演武战报回放').click();
  const report = page.getByRole('dialog', { name: '演武战报' });
  await expect(report.locator('.xl-stage')).toHaveCount(1);
  await expect(page.locator('.arena-field > .xl-wrap .xl-win')).toBeVisible();
  await expect(page.locator('.arena-field > .xl-wrap').getByRole('button', { name: '跳过直达结算' })).toBeDisabled();
  await expect(report.locator('.battle-settlement')).toHaveCount(0);
});

for (const speed of [1, 4]) {
  test(`默认演武 ${speed} 倍速：出招与木人接手按排期切换高亮`, async ({ page }) => {
    const at = new Date('2026-11-30T08:00:00Z');
    await page.clock.install({ time: at });
    await page.clock.pauseAt(new Date(at.getTime() + 1000));
    await enterWithPlayer(page);
    // 演武战报用角色道号（云端角色资料）代替引擎默认名。
    const me = await page.evaluate(
      async (path) => ((await import(path)) as typeof import('../src/services/syncClient')).syncClient.getSnapshot().profile?.displayName,
      '/src/services/syncClient.ts',
    );
    expect(me).toBeTruthy();
    await navigateTo(page, '功法');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await button('演武木人桩').click();
    await button('开始演武').click();
    await button(`${speed} 倍速`).click();
    await expect(button(`${speed} 倍速`)).toHaveAttribute('aria-pressed', 'true');
    const active = page.locator('.gongfa-slots li[data-active="true"]');
    const line = page.locator('.arena-field .xl-last');
    // 开场 550ms（1× 演出时间）内仍是就位状态；木人速度更快先出手（突进一招 1720ms + 间隔 570ms），
    // 玩家首招在落点亮名（本招 29%）时高亮配招。全部时长按倍速等比缩短。
    await page.clock.runFor(Math.floor(500 / speed));
    await expect(line).toHaveText('双方就位');
    await expect(active).toHaveCount(0);
    let elapsed = Math.floor(500 / speed);
    const step = 20;
    while ((await active.count()) === 0 && elapsed < 6000) {
      await page.clock.runFor(step);
      elapsed += step;
    }
    await expect(line).toContainText(`锻体木人 · 流云斩 → ${me}`);
    const firstCast = (550 + 1720 + 570 + 0.29 * 1720) / speed;
    expect(elapsed).toBeGreaterThanOrEqual(firstCast - step);
    expect(elapsed).toBeLessThanOrEqual(firstCast + 4 * step);
    const until = async (text: string) => {
      for (let i = 0; i < 600 && !((await line.textContent()) ?? '').includes(text); i++)
        await page.clock.runFor(step);
      await expect(line).toContainText(text);
    };
    await until(`${me} · 凝炁玄芒诀 → 锻体木人`);
    await until('锻体木人 · 青玉障');
    await expect(active).toHaveCount(0);
    await until(`${me} · ${g.SKILL_CONFIG.basicAttack.name}`);
    await expect(active).toHaveCount(0);
    await button('跳过直达结算').click();
    await expect(page.getByText('实战诊断',{exact:true}).filter({visible:true}).first()).toBeVisible();
    await expect(active).toHaveCount(0);
  });
}

for (const width of [375, 1366]) {
  test(`跨法库槽位与条件详情 ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    let player = g.createInitialPlayerState();
    // 照隙天剑诀为蓝阶，金丹方可习得。
    player.realm.realmId = 'jindan';
    player.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
    player.spiritQi = 1000;
    player = g.joinSect(player, 'qingyun').nextState;
    // 功法页不再有「功法法库」下拉浏览别派，且只能习得本派功法：先习得照隙天剑诀，从已习列表打开。
    g.grantGongfa(player, 'gf_qingyun_attack_blue_b');
    player.mapProgress.lessons = [...g.GUIDE_MODULES];
    if (player.qiV2) player.qiV2.rootTested = true;
    await enterWithPlayer(page, player);
    if (width > 375) await toggleTheme(page);
    await navigateTo(page, '功法');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const saved = () => settledPlayer(page);
    await button('攻击功法').click();
    const active = button('第 1 槽 · 流云御剑诀');
    await active.press('Enter');
    const attack = page.getByRole('dialog', { name: '流云御剑诀' });
    await expect(attack).toBeVisible();
    await expect(attack.getByRole('button', { name: /选择该槽|卸下|装配|替换/ })).toHaveCount(0);
    const upgrade = attack.getByRole('button', { name: '升级', exact: true });
    const more = attack.getByRole('button',{name:/下一页/});
    if(width===375){
      await expect(upgrade.or(more).first()).toBeVisible();
      while (!await upgrade.isVisible() && await more.isEnabled()) await more.click();
    }
    await upgrade.click();
    await expect.poll(async () => (await saved()).skills.learned.gf_qingyun_attack_white.level).toBe(2);
    const prev = attack.getByRole('button',{name:/上一页/});
    while (await prev.isVisible() && await prev.isEnabled()) await prev.click();
    await expect(attack).toContainText('2/3 层');
    expect((await saved()).skills.learned.gf_qingyun_attack_white.level).toBe(2);
    await page.keyboard.press('Escape');
    await expect(active).toBeFocused();

    await page.getByRole('button', { name: /照隙天剑诀/ }).click();
    const resist = page.getByRole('dialog', { name: '照隙天剑诀' });
    const effectText = '伤害结算前目标已被破甲或物抗降低';
    if(width===375 && !await resist.getByText(effectText,{exact:false}).count()) await resist.getByRole('button',{name:/下一页/}).click();
    await expect(resist).toContainText(effectText);
    await page.screenshot({ path: testInfo.outputPath('condition-resistance.png') });
    await page.keyboard.press('Escape');

    await button('防御功法').click();
    // 防御功法改为「护身法阵」槽位。
    const defenseSlot = page.getByRole('button', { name: '第 1 槽 · 清罡护剑诀', exact: true });
    await defenseSlot.click();
    const defense = page.getByRole('dialog', { name: '清罡护剑诀' });
    await expect(defense).toBeVisible();
    await expect(defense.getByRole('heading', { name: '清罡护剑诀', exact: true })).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('cross-library-defense.png') });
    await expect(defense.getByRole('button', { name: '卸下', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'更换功法',exact:true}).first().click();
    await page.locator('.gongfa-choice').filter({hasText:'清罡护剑诀'}).getByRole('button',{name:'卸下'}).click();
    expect((await saved()).skills.passiveSkillIds).not.toContain('gf_qingyun_defense_white');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

  test(`内视精确显示本源生命增量 ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    // Keep this exact source-value regression on its historical ruleset.
    await enterWithPlayer(page, g.createInitialPlayerState());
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

test('真实演武回放后诊断与战报全文显示减伤来源', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  const at = new Date('2026-11-30T08:00:00Z');
  await page.clock.install({ time: at });
  await page.clock.pauseAt(new Date(at.getTime() + 1000));
  let player = g.createInitialPlayerState();
  player.realm.realmId = 'foundation';
  player.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  player = g.joinSect(player, 'qingyun').nextState;
  await enterWithPlayer(page, player);
  await navigateTo(page, '功法');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('演武木人桩').click();
  await selectDummy(page, /筑基木人/);
  await button('开始演武').click();
  const battle = g.runBattle(g.createPlayerCombatUnit(player), g.createDummyCombatUnit(g.SKILL_CONFIG.dummies[2]), g.SKILL_CONFIG.battle.trainingSeed);
  const firstReduction = battle.logs.findIndex((entry) => entry.mitigation?.sources.some((source) => source.name === '清罡护剑诀'));
  const firstStatus = battle.logs.findIndex((entry) => entry.player.gongfa?.statuses.some((status) => status.kind === 'next_accuracy'));
  const consumed = battle.logs.findIndex((entry, index) => index > firstStatus &&
    !entry.player.gongfa?.statuses.some((status) => status.kind === 'next_accuracy'));
  expect(Math.min(firstStatus, firstReduction, consumed)).toBeGreaterThan(0);
  // 星罗阵演出不再逐条展示状态浮层；减伤来源与状态以战报全文和实战诊断为准。
  await page.getByRole('button', { name: '跳过直达结算' }).click();
  await button('实战诊断').click();
  await page.getByText('详细演武记录').click();
  await expect(page.locator('.arena-history')).toContainText('清罡护剑诀 · 物理伤害减免');
  if(await page.getByRole('dialog',{name:'实战诊断'}).isVisible())await page.keyboard.press('Escape');
  await button('演武战报回放').click();
  const report = page.getByRole('dialog', { name: '演武战报' });
  await report.getByRole('button', { name: '跳过直达结算' }).click();
  const full = report.getByRole('button',{name:/^战报全文/});
  if(await full.isVisible()) await full.click();
  await expect(page.locator('.battle-logs').filter({visible:true})).toContainText('清罡护剑诀 · 物理伤害减免');
});

test('公共及六派功法显示与门派表一致的来源', async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  // 功法法库下拉已移除，且只能习得本派功法：每派各开一个新会话，入门后查看本派绿阶攻法来源。
  for (const [index, sect] of g.SECTS.entries()) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await context.newPage();
    let player = g.createInitialPlayerState();
    player.realm.realmId = 'foundation';
    player.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
    player = g.joinSect(player, sect.id).nextState;
    const book = g.GONGFA.find((skill) => skill.sectId === sect.id && skill.category === 'attack' &&
      skill.manualTier === 'green')!;
    g.grantGongfa(player, book.id);
    await enterWithPlayer(page, player);
    if (index === 0) await toggleTheme(page);
    await navigateTo(page, '功法');
    await page.getByRole('button', { name: '攻击功法', exact: true }).click();
    if (index === 0) {
      await page.getByRole('button', { name: /^凝炁玄芒诀 散修启蒙/ }).click();
      const common = page.getByRole('dialog', { name: '凝炁玄芒诀' });
      await expect(common).toContainText('散修启蒙');
      await expect(common).toContainText('来源 · 初入修行传授');
      await page.keyboard.press('Escape');
    }
    await page.getByRole('button', { name: new RegExp(`^${book.name} `) }).click();
    const dialog = page.getByRole('dialog', { name: book.name });
    await expect(dialog).toContainText(`${sect.name}藏书阁`);
    if (sect.id === 'yingyue') {
      await expect.poll(() => dialog.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(512);
      await page.screenshot({ path: testInfo.outputPath('canonical-sect-source.png') });
    }
    await context.close();
  }
});

for (const width of [375, 1280]) test('功法升级等待回执时书案不移位 ' + width, async ({page}) => {
  await page.setViewportSize({width,height:812});
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'foundation';
  p.lifespan.base = g.getRealmConfig('foundation').baseLifespan;
  p.spiritQi = 1000;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  const now = Date.now();
  p = g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(p, now), now), now, true);
  p.qiV2!.rootTested = true;
  await enterWithPlayer(page, p);
  await navigateTo(page, '功法');
  await page.locator('.gongfa-book-select').filter({hasText:'引元养真经'}).click();
  const detail = page.getByRole('dialog', { name: '引元养真经' });
  const upgrade = detail.getByRole('button',{name:'升级',exact:true});
  if (width === 375 && !await upgrade.isVisible()) await detail.getByRole('button', {name:/下一页/}).click();
  await upgrade.scrollIntoViewIfNeeded();
  const box = () => page.locator('.gongfa-stage-background').boundingBox();
  const before = await box();
  expect(before).not.toBeNull();
  let release!:()=>void;
  const gate = new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/sync/gongfa-v1',async route=>{
    if(route.request().postData()?.includes('upgrade')) await gate;
    await route.continue();
  });
  const sent = page.waitForRequest(req=>req.url().includes('/api/sync/gongfa-v1') && !!req.postData()?.includes('upgrade'));
  try {
    await upgrade.click();
    await sent;
    await expect(upgrade).toBeDisabled();
    expect(await box()).toEqual(before);
  } finally { release(); }
  await expect(detail).toContainText('2/3 层');
  expect(await box()).toEqual(before);
});

async function selectDummy(page: import('@playwright/test').Page, name: RegExp) {
  const options=page.getByRole('button',{name:/^选择木人 ·/});
  if(await options.isVisible()) await options.click();
  await page.getByRole('radio',{name}).check();
  const targets=page.getByRole('dialog',{name:'演武目标'});
  if(await targets.isVisible())await targets.getByRole('button',{name:'关闭',exact:true}).click();
}

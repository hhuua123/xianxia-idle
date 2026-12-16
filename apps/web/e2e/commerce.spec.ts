import { enterWithPlayer, settledPlayer, loginAs } from './accountHelpers';
import { expect, test, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import type { PlayerState } from '@xianxia/shared';
import { navigateTo } from './lobbyHelpers';

const g = (
  'default' in sharedModule ? sharedModule.default : sharedModule
) as typeof sharedModule;
const { COMMERCE_CONFIG, unitsToMicros } = g;
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const saved = (page: Page) => settledPlayer(page);

async function seed(page: Page, player: PlayerState) {
  player.mapProgress.lessons=[...g.GUIDE_MODULES];
  await enterWithPlayer(page, player);
}

for (const width of [375, 1280]) {
  test(`商盟外苑、易宝会、门仪与六件货架 ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const player = g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
    player.age = 33;
    player.immortalFate = 21;
    player.resources.spiritStone = unitsToMicros(100_000);
    await seed(page, player);
    await page.goto('/');
    await navigateTo(page, '坊市');
    const modes = page.getByRole('navigation', { name: '商盟区域' });
    const destinations = page.getByRole('navigation', { name: '外苑地点' });
    await expect(modes.getByRole('button')).toHaveCount(2);
    await expect(destinations.getByRole('button')).toHaveCount(5);
    expect(await destinations.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:test.info().outputPath('destinations.png')});
    await expect(destinations.getByRole('button', { name: /奇物灵兽坊|百宝商盟/ })).toHaveCount(0);
    const shelf = page.getByRole('region', { name: '炼气器铺' });
    const shop = page.getByRole('dialog', { name: '炼气器铺' });
    if (width === 375) await button(page, '炼气器铺 · 6 件').click();
    await expect(shelf.getByRole('listitem',{includeHidden:true})).toHaveCount(6);
    if (width === 375) {
      const first = await shelf.getByRole('listitem').count();
      await shop.getByRole('button',{name:/下一页/}).click();
      await expect(shelf.getByRole('listitem')).toHaveCount(6 - first);
      await shop.getByRole('button',{name:/上一页/}).click();
    }
    const registered = g.ITEMS.filter(i=>i.id.startsWith('commerce_qi_')&&i.group==='equipment');
    expect(registered).toHaveLength(6);
    for (const item of registered) await expect(shelf.locator('img[src="'+item.icon+'"]')).toHaveCount(1);
    const ratio = await page
      .locator('.commerce-core')
      .evaluate((el) => el.getBoundingClientRect().height / innerHeight);
    if (width > 375) expect(ratio).toBeGreaterThanOrEqual(0.6);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    for (const dark of [false, true]) {
      await page.evaluate(
        (value) => document.documentElement.classList.toggle('dark', value),
        dark,
      );
      await page.screenshot({
        path: `/private/tmp/xianxia-t411-outer-${width}-${dark ? 'dark' : 'light'}.png`,
      });
    }
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    if (width === 375) await shop.getByRole('button',{name:'关闭',exact:true}).click();
    await button(page, '万宝主阁').click();
    await expect(
      page.getByRole('status').filter({ hasText: '需击败木甲人' }),
    ).toBeVisible();

    await expect(
      page.getByRole('heading', { name: '天川易宝会', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('商盟开库', { exact: true })).toBeVisible();
    await expect(button(page, '购入秘境残图')).toHaveCount(0);
    await expect(button(page, '购入须弥渡引')).toHaveCount(0);
    await expect(button(page, '购入元婴阶延寿丹')).toHaveCount(0);

    await expect(destinations.getByRole('button', { name: '须弥渡 金丹开放' })).toBeDisabled();
    await button(page, '天地灵池 金丹开放').click();
    await expect(page.getByText(/天地灵池需达到/).first()).toBeVisible();
    await button(page, '姻缘台 元婴开放').click();
    await expect(page.getByText(/姻缘台需达到/).first()).toBeVisible();
    await button(page, '商盟大门').click();
    if (width === 375) await button(page, '炼气器铺 · 6 件').click();
    await button(page, '购入流泉剑').click();
    const afterBuy = await saved(page);
    if (width === 375) await shop.getByRole('button',{name:'关闭',exact:true}).click();
    expect(afterBuy.resources.spiritStone).toBe(
      player.resources.spiritStone -
        unitsToMicros(COMMERCE_CONFIG.locations[0].goods[0].price),
    );
    await button(page, '私下打点 · 贿赂入阁').click();
    const confirm = page.getByRole('dialog', { name: '私下打点 · 确认入阁' });
    await confirm.getByRole('button', { name: '关闭' }).click();
    expect((await saved(page)).commerce.unlockedFloor).toBe(0);
    await button(page, '私下打点 · 贿赂入阁').click();
    await button(page, '确认交付门仪').click();
    const admitted = await saved(page);
    expect(admitted.commerce).toMatchObject({
      unlockedFloor: 1,
      bribedGate: true,
      defeatedGolems: [],
    });
    expect(admitted.resources.spiritStone).toBe(
      afterBuy.resources.spiritStone - unitsToMicros(COMMERCE_CONFIG.bribeSpiritStones),
    );
    await button(page, '前往万宝主阁').click();
    await expect(destinations).toHaveCount(0);
    if (width === 375) await button(page, '筑基毕业器物 · 6 件').click();
    await expect(page.getByRole('region', { name: '筑基毕业器物' }).getByRole('listitem',{includeHidden:true})).toHaveCount(6);
    if (width === 375) await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /二层 · 金丹阁/ })).toBeEnabled();
    const floors = page.getByRole('navigation',{name:'主阁楼层翻页'});
    if (width === 375) await floors.getByRole('button',{name:/下一页/}).click();
    await expect(page.getByRole('button', { name: /三层 · 元婴阁/ })).toBeDisabled();
    if (width === 375) await floors.getByRole('button',{name:/上一页/}).click();
    await expect
      .poll(() =>
        page
          .locator('.commerce-core img')
          .evaluateAll((images) =>
            images.every(
              (image) =>
                image instanceof HTMLImageElement &&
                image.complete &&
                image.naturalWidth > 0,
            ),
          ),
      )
      .toBe(true);
    await page.locator('.commerce-banner').evaluate(async (banner) => {
      const background = getComputedStyle(banner).backgroundImage;
      const src = background.match(/url\("([^"]*market_pavilion_bg\.webp)"\)/)?.[1];
      if (!src) throw new Error('主阁横幅缺失');
      const image = new Image();
      image.src = src;
      await image.decode();
    });
    await expect(page.locator('.floating-text')).toHaveCount(0,{timeout:8000});
    await page.screenshot({ path: `/private/tmp/xianxia-t411-pavilion-${width}.png` });

    await button(page,'返回外苑').click();
    await navigateTo(page, '纳戒');
    const owned = button(page, '查看流泉剑');
    await expect(owned.locator('img')).toHaveAttribute(
      'src',
      g.getItemConfig('commerce_qi_weapon')!.icon,
    );
    await owned.click();
    await button(page, '穿戴装备').click();
    await navigateTo(page, '内视');
    await expect(button(page, '管理武器').locator('img')).toHaveAttribute(
      'src',
      g.getItemConfig('commerce_qi_weapon')!.icon,
    );
    await expect(button(page, '管理护甲').locator('img')).toHaveAttribute(
      'src',
      '/assets/icons/slot_armor.png',
    );
    await page.reload();
    expect((await saved(page)).commerce.unlockedFloor).toBe(1);
  });
}

test('真实战报依次击败四甲，第四层保留守卫但隐藏预告', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let player = g.createInitialPlayerState();
  player.realm = { realmId: 'yuanying', periodIndex: 4, layer: 10, cultivationMicro: 0 };
  player.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  player = g.joinSect(player, 'yuling').nextState;
  for (const id of ['gf_yuling_origin_purple','gf_yuling_attack_blue_a','gf_yuling_attack_blue_b',
    'gf_yuling_attack_green','gf_yuling_defense_blue','gf_yuling_defense_white']) {
    g.grantGongfa(player,id);
    const skill = g.getGongfa(id)!;
    const form = skill.forms.at(-1)!;
    player.skills.learned[id] = { level: form.maxLevel, manualTier: form.tier };
    player.sect.manuals[id].level = form.maxLevel;
    for (const ranked of skill.forms) player.daoCodex.push(id + ':' + ranked.tier);
  }
  player.skills.originSkillId = 'gf_yuling_origin_purple';
  player.skills.activeSkillIds = ['gf_yuling_attack_green','gf_yuling_attack_blue_a','gf_yuling_attack_blue_b'];
  player.skills.passiveSkillIds = ['gf_yuling_defense_blue','gf_yuling_defense_white'];
  for (const slot of g.EQUIPMENT_SLOT_IDS) {
    const r = g.addItem(player, `commerce_yuanying_${slot}`);
    if (!r.ok) throw new Error(r.reason);
    player = g.equipGear(r.nextState, r.detail.instanceIds[0]).nextState;
    player.equipmentSlots[slot]!.enhanceLevel = 10;
  }
  await seed(page, player);
  await page.goto('/');
  await navigateTo(page, '坊市');
  for (const floor of COMMERCE_CONFIG.floors) {
    if (floor.level === 1) await button(page, '挑战木甲人').click();
    else
      await page
        .getByRole('button', { name: new RegExp(`挑战${floor.guard.name}`) })
        .click();
    const battle = page.getByRole('dialog', { name: `${floor.guard.name}战报` });
    await battle.getByRole('button', { name: '跳过直达结算' }).click();
    await expect(battle.locator('.battle-settlement')).toContainText('胜');
    await battle.getByRole('button', { name: '关闭' }).click();
    const outcome=page.getByRole('dialog',{name:'挑战胜利'});
    await expect(outcome).toContainText(floor.guard.name);
    await outcome.getByRole('button',{name:'关闭',exact:true}).click();
    expect((await saved(page)).commerce.unlockedFloor).toBe(floor.level);
    if (floor.level === 1) await button(page, '前往万宝主阁').click();
    if (floor.level === 2) await expect(page.getByText(/金丹起，若求更高/)).toBeVisible();
  }
  await expect(page.getByRole('heading', { name: '银甲人' })).toBeVisible();
  await expect(page.getByText(/金甲、玉甲傀儡/)).toHaveCount(0);
  await expect(page.locator('.commerce-shelf')).toHaveCount(0);
  expect((await saved(page)).commerce.defeatedGolems).toEqual([
    'wood',
    'iron',
    'copper',
    'silver',
  ]);
});

test('在线甲人战报使用真实服务端回执，刷新后保持入阁权限', async ({ page }) => {
  await page.goto('/');
  await loginAs(page, 'browser_commerce', 'browser-commerce-password');
  await expect(page.getByLabel('云端同步状态')).toContainText('已同步');
  await navigateTo(page, '坊市');
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/sync/gongfa-v1') &&
      r.request().method() === 'POST' &&
      (r.request().postData()?.includes('golemId') ?? false),
  );
  await button(page, '挑战木甲人').click();
  const settled = await response;
  expect(settled.status()).toBe(200);
  expect((await settled.json()).state.commerce.unlockedFloor).toBe(1);
  const report = page.getByRole('dialog', { name: '木甲人战报' });
  await report.getByRole('button', { name: '跳过直达结算' }).click();
  await expect(report.locator('.battle-settlement')).toContainText('胜');
  const name = await page.evaluate(() => JSON.parse(localStorage.getItem('xianxia-online-session-v1')!).profile.displayName as string);
  expect(name).not.toBe('无名散修');
  await report.getByRole('button', { name: /^战报全文/ }).click();
  const log = page.getByRole('log', {name:'逐回合战报'});
  await expect(log).toContainText(name);
  await expect(log).not.toContainText('无名散修');
  await page.getByRole('dialog', {name:'逐回合战报'}).getByRole('button', {name:'关闭',exact:true}).click();
  await expect(report).not.toContainText('无名散修');
  await report.getByRole('button', { name: '关闭' }).click();
  await page.reload();
  await navigateTo(page, '坊市');
  await expect(button(page, '前往万宝主阁')).toBeVisible();
});

for (const width of [375,1280]) test(`初入坊市战败给出当前可用的提升建议 ${width}`, async ({page}) => {
  await page.setViewportSize({width,height:width===375?667:800});
  await seed(page, g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState);
  await navigateTo(page, '坊市');
  await button(page,'挑战木甲人').click();
  await button(page,'跳过直达结算').click();
  const advice=page.locator('.battle-advice');
  await expect(advice).toContainText(/别气馁.*灵根.*功法.*境界/);
  await expect(advice).not.toContainText(/强化|灵兽/);
  await expect(advice).toBeInViewport();
  await button(page,'关闭').click();
  await expect(page.getByRole('dialog',{name:'挑战失利'})).toContainText('主阁进度不变');
});

for (const width of [375, 1280]) test('慢网多件购入，其他商品可继续选购 ' + width, async ({ page }) => {
  await page.setViewportSize({width,height:width===375?667:800});
  const player = g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
  player.resources.spiritStone=unitsToMicros(100000);
  await seed(page,player);
  await navigateTo(page,'坊市');
  if(width===375) await button(page,'炼气器铺 · 6 件').click();
  const shelf=page.getByRole('region',{name:'炼气器铺'});
  const controls=shelf.locator('.purchase-control:visible');
  const one=controls.nth(0), two=controls.nth(1);
  const orders:number[]=[];
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/sync/gongfa-v1',async route=>{
    const action=route.request().postDataJSON().actions?.[0];
    if(action?.kind==='commerce'&&action.command.type==='buy'){
      orders.push(action.command.quantity);
      if(orders.length===1) await hold;
    }
    await route.continue();
  });
  const buy=one.locator('.seal-button');
  await one.getByRole('spinbutton').fill('3');
  await expect(one.locator('.purchase-total')).toContainText('3,600 灵石');
  await page.screenshot({path:test.info().outputPath('shelf.png')});
  try {
    await buy.click();
    await expect(buy).toBeDisabled();
    await expect.poll(()=>orders.length).toBe(1);
    await two.getByRole('spinbutton').fill('2');
    await two.locator('.seal-button').click();
    await expect(two.locator('.seal-button')).toBeDisabled();
    expect(orders).toEqual([3]);
  } finally {release();}
  await expect.poll(()=>orders).toEqual([3,2]);
  const after=await saved(page);
  const [a,b]=COMMERCE_CONFIG.locations[0].goods;
  expect(after.resources.spiritStone).toBe(player.resources.spiritStone-unitsToMicros(a.price*3+b.price*2));
  expect(g.countUnlockedItem(after,a.itemId)).toBe(3);
  expect(g.countUnlockedItem(after,b.itemId)).toBe(2);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
});

for (const width of [375,1280]) test('天川易宝会按份结算 ' + width, async ({page})=>{
  await page.setViewportSize({width,height:width===375?667:800});
  const p=g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
  p.age=33;
  p.resources.spiritStone=unitsToMicros(100000);
  await seed(page,p);
  await navigateTo(page,'坊市');
  await expect(button(page,'百宝商盟')).toHaveCount(0);
  const after=await saved(page);
  const bundle=page.locator('.event-goods li').filter({hasText:g.getItemConfig('refined_herb')!.name});
  if (width===375) {
    const next=page.getByRole('navigation',{name:'商盟事务翻页'}).getByRole('button',{name:/下一页/});
    await expect(next).toBeVisible();
    for(let n=0;n<g.CYCLE_CONFIG.fairItems.length && !await bundle.getByRole('spinbutton').isVisible() && await next.isEnabled();n++)
      await next.click();
  }
  await bundle.getByRole('spinbutton').fill('3');
  await bundle.locator('.seal-button').scrollIntoViewIfNeeded();
  await page.screenshot({path:test.info().outputPath('fair.png')});
  await bundle.locator('.seal-button').click();
  await expect(bundle).toContainText('已购 3');
  await expect(bundle.getByRole('spinbutton')).toHaveAttribute('max','2');
  const last=await saved(page);
  expect(g.countUnlockedItem(last,'refined_herb')).toBe(g.countUnlockedItem(after,'refined_herb')+9);
  expect(after.resources.spiritStone-last.resources.spiritStone).toBe(unitsToMicros(300));
});

for(const width of [375,1280])test('祈仙阶全境界选购和落档 '+width,async({page},info)=>{
  await page.setViewportSize({width,height:800});
  const p=g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
  p.immortalFate=1500;
  await seed(page,p);
  await navigateTo(page,'坊市');
  await page.getByRole('navigation',{name:'外苑地点'}).getByRole('button',{name:/祈仙阶/}).click();
  if(width===375)await button(page,'仙缘货架').click();
  const shop=page.getByRole('region',{name:'仙缘货架'});
  await expect(shop).toContainText('大袋灵谷');
  await page.screenshot({path:info.outputPath('resources.png')});
  await shop.getByRole('button',{name:'购买大袋灵谷'}).click();
  await expect(shop).toContainText('今日剩余 98 / 99');
  await shop.getByRole('button',{name:'道具',exact:true}).click();
  if(width===375)await page.getByRole('navigation',{name:'货架翻页'}).getByRole('button',{name:/下一页/}).click();
  await shop.getByRole('button',{name:'购买次元芥子袋'}).click();
  await expect(shop).toContainText('永久剩余 3 / 4');
  await shop.getByRole('button',{name:'强化',exact:true}).click();
  await page.screenshot({path:info.outputPath('enhance.png')});
  if(width===375)await page.getByRole('navigation',{name:'货架翻页'}).getByRole('button',{name:/下一页/}).click();
  await shop.getByRole('button',{name:'购买五彩石'}).click();
  await expect(shop).toContainText('今日剩余 199 / 200');
  await shop.getByRole('button',{name:'系统',exact:true}).click();
  await shop.getByRole('button',{name:'购买赤铁系统碎片'}).click();
  await expect(shop).toContainText('白银系统碎片');
  await expect(shop).not.toContainText('赤铁系统碎片');
  await page.screenshot({path:info.outputPath('systems.png')});
  const s=await saved(page);
  expect(s.immortalFate).toBe(999);
  expect(g.inventoryCapacity(s)).toBe(43);
  expect(g.countUnlockedItem(s,'secret_rainbow_stone')).toBe(1);
  expect(s.commerce.qixian!.lifetime.fragment_iron).toBe(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
});

for(const width of [375,1280])test('祈仙阶商品配图 '+width,async({page},info)=>{
  await page.setViewportSize({width,height:800});
  const p=g.testSpiritRoots(g.createInitialPlayerState(),7,19).nextState;
  p.immortalFate=1500;
  await seed(page,p);
  await navigateTo(page,'坊市');
  await page.getByRole('navigation',{name:'外苑地点'}).getByRole('button',{name:/祈仙阶/}).click();
  if(width===375)await button(page,'仙缘货架').click();
  const shop=page.getByRole('region',{name:'仙缘货架'});
  const sources = new Set<string>();
  for (const [tab, count] of Object.entries({物资: 5, 道具: 4, 强化: 4, 系统: 1})) {
    await shop.getByRole('button',{name:tab,exact:true}).click();
    const size = width === 375 ? 2 : count;
    for (let offset = 0; offset < count; offset += size) {
      if (offset) await shop.getByRole('button',{name:/下一页/}).click();
      const icons = shop.locator('.commerce-product img');
      await expect(icons).toHaveCount(Math.min(size, count - offset));
      const urls = await icons.evaluateAll(async images => Promise.all(images.map(async image => {
        const icon = image as HTMLImageElement;
        await icon.decode();
        return icon.currentSrc;
      })));
      urls.forEach(url => sources.add(url));
      await page.screenshot({path:info.outputPath(tab + offset + '.png')});
    }
  }
  expect(sources.size).toBe(14);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
});

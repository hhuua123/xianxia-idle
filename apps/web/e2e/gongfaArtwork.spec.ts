import { enterWithPlayer } from './accountHelpers';
import { expect, test, type Locator, type Page } from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import { navigateTo, toggleTheme } from './lobbyHelpers';

const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;
const ids = ['gf_qingyun_origin_green', 'gf_qingyun_attack_white',
  'gf_qingyun_defense_white', 'gf_qingyun_origin_purple'] as const;
// 功法页只列出已习功法（六派图鉴浏览已移除），本门与公共功法预先授予为已习；
// 存档只允许本门派传承，故不再在同一存档内覆盖他派图鉴。
const browsed = [...ids, 'gf_common_origin', 'gf_common_attack', 'gf_common_defense'];
const filename = (id: string, size: 'main' | 'thumb') =>
  `/assets/gongfa/manuals_v2/${size === 'thumb' ? 'thumbs/' : ''}${id}.webp`;

async function seed(page: Page) {
  let player = g.createInitialPlayerState();
  player.realm = {realmId:'yuanying',periodIndex:0,layer:1,cultivationMicro:0};
  player.lifespan.base = g.getRealmConfig('yuanying').baseLifespan;
  player = g.joinSect(player, 'qingyun').nextState;
  for (const id of ids)
    player = g.addItem(player, g.getGongfa(id)!.manualItemId).nextState;
  for (const id of browsed) g.grantGongfa(player, id);
  if (player.qiV2) player.qiV2.rootTested = true;
  player.mapProgress.lessons = [...g.GUIDE_MODULES];
  await enterWithPlayer(page, player);
}

async function artwork(image: Locator, path: string, size: number, squareBox = true) {
  await expect(image).toHaveAttribute('src', path);
  await image.evaluate(async (element) => {
    if (!(element instanceof HTMLImageElement)) throw Error('Expected manual artwork');
    await element.decode();
  });
  const layout = await image.evaluate((element: HTMLImageElement) => {
    const rect = element.getBoundingClientRect(), css = getComputedStyle(element);
    return { pixels:[element.naturalWidth, element.naturalHeight], ratio:rect.width / rect.height,
      fit:css.objectFit, filter:css.filter, blend:css.mixBlendMode };
  });
  expect(layout.pixels).toEqual([size,size]);
  // 已习列表缩略图框为竖版（object-fit: contain 不变形），其余位置为方框。
  if (squareBox) expect(layout.ratio).toBeCloseTo(1, 1);
  expect(layout).toMatchObject({fit:'contain',filter:'none',blend:'normal'});
}

for (const width of [375,1280]) for (const night of [false,true]) {
  test(`典籍 ${width} ${night ? '夜' : '昼'}：书、卷、简、纳戒与藏书阁`, async ({page}, info) => {
    await page.setViewportSize({width,height:width===375 ? 812 : 800});
    await seed(page);
    const requests: string[] = [], bad: string[] = [];
    page.on('response', (r) => {
      const path = new URL(r.url()).pathname;
      if (/\/assets\/gongfa\//.test(path)) {
        requests.push(path);
        if (r.status() >= 400) bad.push(path);
      }
    });
    await page.goto('/');
    if (night) await toggleTheme(page);
    await navigateTo(page,'功法');
    const stage = page.locator('.gongfa-origin-stage img');
    const onStage = await stage.getAttribute('data-gongfa-art');
    expect(onStage).toBeTruthy();
    await artwork(stage, filename(onStage!, 'main'), 512);
    expect(requests.filter((path) => path.includes('/manuals_v2/') && !path.includes('/thumbs/')).length).toBeLessThanOrEqual(1);

    for (const [index, [id, tab]] of [
      [ids[0],'本源心法'], [ids[1],'攻击功法'], [ids[2],'防御功法'], [ids[3],'本源心法'],
      ['gf_common_origin','本源心法'], ['gf_common_attack','攻击功法'], ['gf_common_defense','防御功法'],
    ].entries()) {
      const name = g.getGongfa(id)!.name;
      if (index) await page.getByRole('button',{name:tab,exact:true}).click();
      const row = page.locator('.gongfa-book-select').filter({hasText:name});
      await row.scrollIntoViewIfNeeded();
      await artwork(row.locator('img'), filename(id,'thumb'), 128, false);
      await row.click();
      const detail = page.getByRole('dialog',{name,exact:true});
      await artwork(detail.locator('img[data-gongfa-art]'), filename(id,'main'), 512);
      expect(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.screenshot({path:info.outputPath(`${id}.png`),animations:'disabled'});
      await page.keyboard.press('Escape');
    }

    await page.getByRole('button',{name:'返回大厅',exact:true}).click();
    await navigateTo(page,'纳戒');
    await page.getByRole('navigation',{name:'纳戒分类'}).getByRole('button',{name:/^功法/}).click();
    const name = g.getItemConfig(g.getGongfa(ids[2])!.manualItemId)!.name;
    const item = page.getByRole('button',{name:`查看${name}`,exact:true});
    await artwork(item.locator('img'), filename(ids[2],'thumb'), 128);
    await item.click();
    await artwork(page.locator('img[data-inventory-art]'), filename(ids[2],'main'), 512);
    await page.screenshot({path:info.outputPath('bag.png'),animations:'disabled'});
    if (width === 375) await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'返回大厅',exact:true}).click();
    await navigateTo(page,'宗门');
    await openLibrary(page);
    await page.getByRole('navigation',{name:'典籍境界'}).getByRole('button',{name:'筑基'}).click();
    await page.getByRole('list',{name:'藏书目录'}).getByRole('button',{name:new RegExp(g.getGongfa(ids[0])!.name)}).click();
    await artwork(page.locator(width===375?'.library-mobile-detail img[data-gongfa-art]':'.library-detail img[data-gongfa-art]'), filename(ids[0],'main'), 512,false);
    await page.screenshot({path:info.outputPath('sect.png'),animations:'disabled'});
    expect(bad).toEqual([]);
    expect(requests.every((path)=>path.endsWith('.webp'))).toBe(true);
  });
}

// 藏书阁改为先与长老交流，再从对话进入「学习功法」。
async function openLibrary(page: Page) {
  await page.getByRole('button', { name: '藏书阁', exact: true }).click();
  await page.getByRole('button', { name: '与其交流', exact: true }).click();
  await page.getByRole('button', { name: '学习功法', exact: true }).filter({ visible: true }).first().click();
}

test('藏书阁主图失败一次回到同 ID 旧图，连续切换后恢复 V2',async({page})=>{
  await page.setViewportSize({width:1280,height:900});
  await seed(page);
  let calls = 0;
  await page.route(`**${filename(ids[1],'main')}`, (route) => {
    calls++;
    return calls === 1 ? route.abort() : route.continue();
  });
  await page.goto('/');
  await navigateTo(page,'宗门');
  await openLibrary(page);
  const image = page.locator('.library-detail img[data-gongfa-art]');
  await artwork(image, `/assets/gongfa/${ids[1]}.webp`, 512,false);
  const list = page.getByRole('list',{name:'藏书目录'});
  await list.getByRole('button',{name:new RegExp(g.getGongfa(ids[2])!.name)}).click();
  await artwork(image, filename(ids[2],'main'),512,false);
  await list.getByRole('button',{name:new RegExp(g.getGongfa(ids[1])!.name)}).click();
  await artwork(image, filename(ids[1],'main'),512,false);
  expect(calls).toBe(2);
});

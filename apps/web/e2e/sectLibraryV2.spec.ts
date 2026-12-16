import { enterWithPlayer } from './accountHelpers';
import {test,expect,type Locator} from '@playwright/test';
import * as sharedModule from '@xianxia/shared';
import {navigateTo,toggleTheme} from './lobbyHelpers';
test.use({actionTimeout:10000});

async function closeMobileDetail(dialog: Locator) {
  const close = dialog.getByRole('button', {name:'关闭', exact:true});
  await expect(close).toBeInViewport({ratio:1});
  const box = await close.boundingBox();
  const paper = await dialog.locator('.scroll-modal-page').boundingBox();
  const title = await dialog.locator('.scroll-modal-title').boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  const inset = paper!.x + paper!.width - box!.x - box!.width;
  expect(inset).toBeGreaterThanOrEqual(0);
  expect(inset).toBeLessThanOrEqual(16);
  expect(box!.y + box!.height / 2).toBeGreaterThanOrEqual(title!.y);
  expect(box!.y + box!.height / 2).toBeLessThan(title!.y + title!.height);
  await close.click();
  await expect(dialog).toBeHidden();
}

const g=('default' in sharedModule?sharedModule.default:sharedModule) as typeof sharedModule;
for(const width of [375,1280])for(const dark of [false,true])test(`藏书阁与丹堂境界隐藏 ${width} ${dark}`,async({page})=>{
 let p=g.createInitialPlayerState();p.realm.realmId='qi';p.lifespan.base=g.getRealmConfig('qi').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p.sect.rank=2;p.sect.contribution=1000;
 p.mapProgress.lessons=[...g.GUIDE_MODULES];
 await enterWithPlayer(page, p);
 await page.setViewportSize({width,height:width===375?667:900});await page.goto('/');if(dark)await toggleTheme(page);await navigateTo(page,'宗门');
 await page.getByRole('button',{name:'宗门大殿',exact:true}).click();
 const people=page.getByRole('complementary',{name:'在场人物'});
 await people.getByRole('button').last().click();await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByRole('button',{name:'与其交流',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await expect(page.locator('.npc-dialogue-player img')).toHaveAttribute('src','/assets/npc/npc_youth_m1.webp');
 await page.getByRole('button',{name:'交谈',exact:true}).click();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('button',{name:'交谈',exact:true})).toBeVisible();
 await page.keyboard.press('Escape');
 await people.getByRole('button').first().click();await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByRole('button',{name:'宗门坊市',exact:true}).click();
 await expect(page.getByRole('region',{name:'宗门坊市货架'})).toHaveCount(0);
 await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'购买物资',exact:true}).click();
 await expect(page.locator('.sect-market-page')).toBeVisible();
 await expect(page.locator('.sect-shell .game-back')).toHaveCount(1);await expect(page.getByRole('complementary',{name:'在场人物'})).toHaveCount(0);

 const market=page.getByRole('region',{name:'宗门坊市货架'});await expect(market).toBeVisible();
 await expect(market.getByRole('navigation',{name:'商品境界'}).getByRole('button',{name:'筑基',exact:true})).toHaveCount(0);
 await market.getByRole('button',{name:'查看流泉剑',exact:true}).click();
 const goodsDetail=width===375?page.getByRole('dialog',{name:'物资详情',exact:true}):market.getByRole('region',{name:'物资详情'});
 await expect(goodsDetail).toContainText('流泉剑');await expect(goodsDetail.locator('img')).toBeVisible();
 if(width===375)await closeMobileDetail(goodsDetail);
 await page.screenshot({path:`/private/tmp/sect-market-${width}-${dark?'dark':'light'}.png`});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.getByRole('button',{name:'返回宗门',exact:true}).click();
 await expect(page.getByRole('region',{name:'宗门坊市货架'})).toHaveCount(0);
 await page.getByRole('button',{name:'藏书阁',exact:true}).click();
 await expect(page.getByRole('list',{name:'藏书目录'})).toHaveCount(0);
 await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'学习功法',exact:true}).click();
 const catalogue=page.getByRole('list',{name:'藏书目录'});
 await expect(catalogue).not.toContainText('青冥御炁经');await expect(catalogue).toContainText('流云御剑诀');await expect(catalogue).not.toContainText('太玄');await expect(page.locator('.library-page-top')).toBeVisible();
 for(const entry of g.getSectLibraryCatalogue(p,g.SECTS.find(x=>x.id==='qingyun')!))expect(g.canViewRealmGoods(p,entry.realmId)).toBe(true);
 await expect(page.getByRole('navigation',{name:'典籍境界'}).getByRole('button',{name:'筑基',exact:true})).toHaveCount(0);
 await expect(catalogue).not.toContainText('凌霄破罡诀');
 await catalogue.getByRole('button',{name:/流云御剑诀/}).click();
 const detail=width===375?page.getByRole('dialog',{name:'典籍详情',exact:true}):page.getByRole('region',{name:'典籍详情'});
 await expect(detail.locator('img[data-gongfa-art]')).toBeVisible();await expect.poll(()=>detail.locator('img[data-gongfa-art]').evaluate((e:HTMLImageElement)=>e.complete&&e.naturalWidth>0)).toBe(true);
 await expect(detail.getByRole('button',{name:'兑换入纳戒'})).toHaveCount(0);
 if(width===375){
   await expect(page.locator('.action-notice-stack')).not.toContainText('处理中');
   await detail.screenshot({path:test.info().outputPath('manual-detail.png')});
   await closeMobileDetail(detail);
   await expect(catalogue).toBeVisible();
 }
 await page.screenshot({path:`/private/tmp/library-v2-${width}-${dark?'dark':'light'}.png`});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.getByRole('button',{name:'返回宗门',exact:true}).click();await page.getByRole('button',{name:'炼丹房',exact:true}).click();await page.getByRole('button',{name:'与其交流',exact:true}).click();await page.getByRole('button',{name:'丹方与丹药',exact:true}).click();const shop=page.getByRole('region',{name:'长老丹药铺'});
 // 练气先展示在售成丹，切到丹方后仍可查看一品。
 await expect(shop.getByText("启灵通窍丹",{exact:true}).first()).toBeVisible();
 await expect(shop.getByText("今日可购 30 / 30 颗",{exact:true}).first()).toBeVisible();
 await expect(shop.getByRole('button',{name:'购买丹药'})).toHaveAttribute('aria-pressed','true');
 await shop.getByRole('button',{name:'求购丹方'}).click();
 await expect(shop).toBeVisible();const grades=shop.getByRole('navigation',{name:'货架品阶'}).getByRole('button');await expect(grades).toHaveCount(1);await expect(grades).toHaveText('一品');
});

test('手机丹方与丹药详情关闭后留在长老商店',async({page})=>{
  let player=g.createInitialPlayerState();
  player.realm.realmId='foundation';
  player.lifespan.base=g.getRealmConfig('foundation').baseLifespan;
  player=g.joinSect(player,'qingyun').nextState;
  player.mapProgress.lessons=[...g.GUIDE_MODULES];
  await page.setViewportSize({width:375,height:667});
  await enterWithPlayer(page,player);
  await navigateTo(page,'宗门');
  for(const name of ['炼丹房','与其交流','丹方与丹药']){
    await page.getByRole('button',{name,exact:true}).click();
  }
  const shop=page.getByRole('region',{name:'长老丹药铺'});
  for(const name of ['求购丹方','购买丹药']){
    await shop.getByRole('button',{name}).click();
    await shop.locator('.alch-shop-select').first().click();
    await closeMobileDetail(page.getByRole('dialog',{name:'丹药货品详情'}));
    await expect(shop).toBeVisible();
  }
});

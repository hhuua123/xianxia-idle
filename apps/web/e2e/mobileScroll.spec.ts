import { test, expect, type Locator, type Page } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer } from './accountHelpers';
import { inspectAtlasNode, navigateTo } from './lobbyHelpers';

const g = ('default' in shared ? shared.default : shared) as typeof shared;
test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 } });

async function seed(page: Page, realm: 'qi' | 'foundation' = 'qi') {
  let p = g.createInitialPlayerState();
  p.realm.realmId = realm;
  p.lifespan.base = g.getRealmConfig(realm).baseLifespan;
  p = g.joinSect(p, 'qingyun').nextState;
  p.mapProgress.lessons = [...g.GUIDE_MODULES];
  p.mapProgress.currentMapNodeId = 'qingshilin';
  p.mapProgress.realms.qingshilin.exploration = 29;
  await enterWithPlayer(page, p);
}

// 直接发触摸事件，避免 scrollIntoView 或鼠标滚轮绕开手势命中和滚动链。
async function swipe(area: Locator, down = false) {
  const page = area.page();
  const point = await area.evaluate((el, reverse) => {
    const r = el.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2);
    const y = reverse ? Math.ceil(Math.max(120, r.top) + 24) : Math.floor(Math.min(innerHeight, r.bottom) - 24);
    if (!el.contains(document.elementFromPoint(x,y))) throw Error('起滑位置未命中目标区域');
    return {x,y};
  }, down);
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[point]});
    for (let i=1; i<=10; i++) {
      await session.send('Input.dispatchTouchEvent', {
        type:'touchMove', touchPoints:[{x:point.x, y:point.y+(down?1:-1)*i*22}],
      });
    }
    await session.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
  } finally {
    await session.detach();
  }
}

for (const [building, action, cards] of [
  ['宗门坊市','购买物资','.market-goods-grid'],
  ['藏书阁','学习功法','.library-cards'],
]) test(building+'触屏翻页可见最后一项，无须上滑',async({page})=>{
  await seed(page);
  await navigateTo(page,'宗门');
  for (const name of [building,'与其交流',action]) await page.getByRole('button',{name,exact:true}).click();
  const list = page.locator(cards);
  const root = page.locator('.sect-library-page');
  await expect(list).toBeVisible();
  const last = list.locator(':scope > *').last();
  const turns = page.getByRole('navigation', { name: '目录翻页' });
  const next = turns.getByRole('button', { name: /下一页/ });
  for (let i=0; i<15 && !(await last.isVisible()); i++) {
    await expect(next).toBeEnabled();
    await next.tap();
  }
  await expect(last).toBeInViewport({ratio:1});
  await expectFixed(root);
  await expectFixed(list.locator('..'));
});

test('青石林行程笺同屏操作，触摸不带动地图',async({page})=>{
  await seed(page);
  await navigateTo(page,'大地图');
  await inspectAtlasNode(page,'青石林');
  const root = page.locator('.atlas-content.is-atlas');
  const card = page.locator('.atlas-itinerary');
  await expect(card).toContainText('青石林');
  await expect(card.locator('.atlas-panel-actions')).toBeInViewport({ratio:1});
  await swipe(card);
  await swipe(card,true);
  await expectFixed(root);
  await expectFixed(card.locator('..'));
  await page.getByRole('dialog', { name: /青石林/ }).getByRole('button', {name:'关闭'}).tap();
  await expect(page.getByLabel('选择地图地点')).toBeInViewport({ratio:1});
});

async function expectFixed(root: Locator) {
  const actual = await root.evaluate(el=>({
    x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight, top: el.scrollTop,
  }));
  expect(actual.x).toBeLessThanOrEqual(1);
  expect(actual.y).toBeLessThanOrEqual(1);
  expect(actual.top).toBe(0);
}

test('本命法宝候选装备和温养复核无需上滑',async({page})=>{
  await seed(page,'foundation');
  await navigateTo(page,'内视');
  await page.getByRole('button',{name:'前往温养 ›'}).tap();
  await page.getByRole('button',{name:'选择材料 · 温养'}).tap();
  const list = page.locator('.ns-material-list');
  await expect(list).toBeInViewport({ratio:1});
  await expectFixed(list);
  await page.getByRole('button',{name:'玄铁与复核'}).tap();
  await expectFixed(page.locator('.ns-main'));
  await expect(page.getByRole('button',{name:'复核温养'})).toBeInViewport({ratio:1});
});

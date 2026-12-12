import { test, expect } from '@playwright/test';
import * as shared from '@xianxia/shared';
import { enterWithPlayer } from './accountHelpers';
import published from '../cos-published.json' with { type: 'json' };

const game = ('default' in shared ? shared.default : shared) as typeof shared;

test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
test('安装包使用 COS 展示首页，手动预存后只恢复缓存', async ({page}) => {
  test.skip(!process.env.E2E_PREVIEW_DIR || !process.env.E2E_IPHONE_COS, '需按 iPhone 参数构建并连接 COS');
  const requests: string[] = [];
  const images = new Set<string>();
  page.on('request', req => {
    if (req.resourceType() === 'fetch' && /\/assets\/.*\.(png|webp|avif|svg|gif|jpe?g)\b/i.test(req.url()))
      requests.push(req.url());
    if (req.resourceType() === 'image' && req.url().startsWith(published.origin + '/')) images.add(req.url());
  });
  const state = game.testSpiritRoots(game.createInitialPlayerState(), 7, 19).nextState;
  state.mapProgress.lessons = game.availableLessons(state);
  await enterWithPlayer(page,state,{autoFlush:false});
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const bg = page.locator('.lv2-bg.is-day img');
  await expect.poll(() => bg.evaluate(el => (el as HTMLImageElement).currentSrc)).toContain(published.origin + '/assets/img/');
  await expect.poll(() => bg.evaluate(el => (el as HTMLImageElement).naturalWidth), {timeout:12000}).toBeGreaterThan(0);
  const button = (name: string) => page.getByRole('button',{name,exact:true});
  const section = page.getByRole('region',{name:'素材下载'});
  const showDownloads = async () => {
    await button('设置').click();
    const next = page.getByRole('navigation',{name:'系统设置翻页'}).getByRole('button',{name:/下一页/});
    await expect(next).toBeVisible();
    if (!(await section.isVisible())) await next.click();
    await expect(section).toBeVisible();
  };
  await showDownloads();
  await expect(button('预存素材')).toBeVisible();
  console.log('COS 图片数', images.size, '自动预存请求数', requests.length);
  expect(images.size).toBeGreaterThan(0);
  expect(requests).toHaveLength(0);
  await button('预存素材').click();
  await expect.poll(() => requests.length).toBeGreaterThan(1);
  await section.getByRole('button',{name:'暂停',exact:true}).click();
  await expect(section).toContainText('下载已暂停');
  const progress = await section.locator('strong').innerText();
  expect(progress).toMatch(/· [1-9]\d* \//);
  requests.length=0;
  console.log('暂停时进度', progress);
  await page.reload({waitUntil:'domcontentloaded'});
  await showDownloads();
  await expect(section).toContainText('下载已暂停');
  await expect(section.locator('strong')).toHaveText(progress);
  expect(requests).toHaveLength(0);
});

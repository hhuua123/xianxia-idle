import {test, expect} from '@playwright/test';
import {enterWithPlayer} from './accountHelpers';

test('发布包首次下载、暂停续传和刷新复用', async({page})=>{
  test.skip(!process.env.E2E_PREVIEW_DIR, '需要指定发布目录');
  test.setTimeout(120000);
  let fetched=0;
  page.on('request', request=>{
    if(request.resourceType()==='fetch' && request.url().includes('/assets/')) fetched++;
  });
  await enterWithPlayer(page,undefined,{autoFlush:false});
  const settings=()=>page.getByRole('button',{name:'设置',exact:true}).click();
  await settings();
  const panel=page.getByLabel('素材下载');
  await panel.getByText('暂停',{exact:true}).click();
  await expect(panel).toContainText('下载已暂停');
  await panel.getByText('继续下载').click();
  await expect(panel).toContainText('已缓存到本机浏览器',{timeout:90000});
  expect(fetched).toBeGreaterThan(1000);
  console.log('首次写入',fetched);
  fetched=0;
  await page.reload();
  await settings();
  await expect(panel).toContainText('已缓存到本机浏览器',{timeout:15000});
  expect(fetched).toBe(0);
  await expect(page.locator('img[src^="blob:"]').first()).toBeAttached();
});

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const { chromium } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('@playwright/test');
const { GAME_ORIGIN: game, VITE_STATIC_ORIGIN: cos } = process.env;
const dist = process.argv[2];
const mixed = process.env.COS_PUBLISHED_ONLY === '1';
if (!game || !cos) throw Error('需要 GAME_ORIGIN 与 VITE_STATIC_ORIGIN');
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [path, width] of [['/', 375], ['/', 1280], ['/materials.html', 1280], ['/?tribulationPreview=1', 1280]]) {
    const page = await browser.newPage({ viewport: { width, height: 820 } });
    const errors = [];
    const counts = { script: 0, stylesheet: 0, image: 0 };
    if (dist) {
      const file = path === '/materials.html' ? 'materials.html' : 'index.html';
      if (process.env.VITE_LOCAL_SCRIPTS === '1') {
        await page.route(game + '/assets/*.js', route => {
          const filename = new URL(route.request().url()).pathname.split('/').pop();
          return route.fulfill({ path: resolve(dist, 'assets', filename), contentType: 'text/javascript' });
        });
      }
      await page.route(game + path, route => route.fulfill({ path: resolve(dist, file), contentType: 'text/html' }));
    }
    page.on('pageerror', e => errors.push(e.message));
    page.on('requestfailed', r => errors.push(r.url() + ' ' + r.failure()?.errorText));
    page.on('response', r => {
      const type = r.request().resourceType();
      if (!Object.hasOwn(counts, type) || !r.url().startsWith('http')) return;
      const local = mixed && (type !== 'image' || /\?v=[a-f0-9]{20}$/.test(r.url()));
      const origin = local || (type === 'script' && process.env.VITE_LOCAL_SCRIPTS === '1') ? game : cos;
      if (!r.ok() || !r.url().startsWith(origin + '/assets/')) errors.push(r.status() + ' ' + r.url());
      else counts[type]++;
    });
    await page.goto(game + path, { waitUntil: 'networkidle', timeout: 60000 });
    await page.locator('#root > *').first().waitFor({ state: 'attached', timeout: 5000 });
    if (path === '/materials.html' && await page.getByText('返回游戏').getAttribute('href') !== '/')
      errors.push('图鉴返回游戏链接异常');
    console.log(path, width, counts, errors.slice(0, 5));
    if (errors.length || !counts.image || !counts.stylesheet || counts.script < (path.includes('?') ? 3 : 2))
      process.exitCode = 1;
    await page.close();
  }
} finally {
  await browser.close();
}

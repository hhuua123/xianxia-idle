// Run after pnpm --filter web build. No accounts or live saves are used.
import { chromium, webkit } from '@playwright/test';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const {rulesVersion: gameRulesVersion} = JSON.parse(await readFile(new URL('../../../packages/shared/config/gameRelease.json', import.meta.url), 'utf8'));
let release = 'first';
let downloads = 0;
const server = createServer(async (req,res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/health') return res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({status:'ok',gameRulesVersion}));
  try {
    const file = path === '/' ? '/index.html' : path;
    let body = await readFile(new URL('../dist' + file, import.meta.url));
    if (file === '/index.html') body = body.toString().replace('</head>', '<meta name="test-version" content="'+release+'"></head>');
    if (file === '/game-sw.js') {
      const index = (await readFile(new URL('../dist/index.html', import.meta.url),'utf8')).replace('</head>', '<meta name="test-version" content="'+release+'"></head>');
      const digest = createHash('sha256').update(index).digest('hex');
      body = body.toString().replace(/"\/index.html":"\w+"/, '"/index.html":"' + digest + '"');
      body = body.toString().replace(/const release = '[^']+'/, "const release = '" + release + "'");
      if (release === 'broken') body = body.replace(/"\/index.html":"\w+"/, '"/index.html":"bad"');
    }
    if (path.startsWith('/assets/') && /\.(js|css)$/.test(path)) downloads++;
    const mime = {js:'text/javascript',css:'text/css',html:'text/html',webp:'image/webp',webmanifest:'application/manifest+json'};
    res.writeHead(200, {'Content-Type':mime[file.split('.').at(-1)] || 'application/octet-stream', 'Cache-Control':'no-store'}).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const url = process.argv[2] || 'http://127.0.0.1:' + server.address().port;
try {
  for (const engine of process.env.WEBKIT ? [webkit] : [chromium]) {
    const browser = await engine.launch(engine === chromium ? {channel:'chrome'} : {});
    try {
      for (const width of [375,1280]) {
        release = 'first';
        const page = await browser.newPage({viewport:{width,height:width===375?667:800},isMobile:width===375});
        page.setDefaultTimeout(25000);
        page.on('pageerror', e=>console.error(e.message));
        await page.goto(url,{waitUntil:'domcontentloaded'});
        const check = page.getByRole('button',{name:'检查更新'});
        await check.waitFor();
        assert.equal(await page.locator('meta[name=apple-mobile-web-app-status-bar-style]').getAttribute('content'), 'black-translucent');
        assert.match(await page.locator('meta[name=viewport]').getAttribute('content'), /viewport-fit=cover/);
        await page.waitForFunction(()=>navigator.serviceWorker.controller);
        await check.click();
        await page.getByText('已是最新版本').waitFor();
        assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.gate-stage button')].every(b=>b.getBoundingClientRect().right<=innerWidth+1)));
        console.log(engine.name(),width,await page.evaluate(()=>caches.keys()));
        await page.screenshot({path:'/tmp/xianxia-pwa-'+width+'.png'});
        if (!process.argv[2] && width===375) {
          downloads=0;
          release='broken';
          await check.click();
          await page.locator('.game-update-error').waitFor();
          assert.deepEqual(await page.evaluate(()=>caches.keys()),['xianxia-web-first']);
          release='second';
          await check.click();
          const apply = page.getByRole('button',{name:'更新并重载'});
          await apply.waitFor();
          assert.equal(downloads,0);
          await Promise.all([page.waitForEvent('domcontentloaded'),apply.click()]);
          await check.waitFor();
        assert.equal(await page.locator('meta[name=apple-mobile-web-app-status-bar-style]').getAttribute('content'), 'black-translucent');
        assert.match(await page.locator('meta[name=viewport]').getAttribute('content'), /viewport-fit=cover/);
          assert((await page.evaluate(()=>caches.keys())).includes('xianxia-web-second'));
          const version = () => page.locator('meta[name=test-version]').getAttribute('content');
          assert.equal(await version(),'second');
          await page.goto(url+'/?previous=1');
          assert.equal(await version(),'first');
          await page.goto(url);
          assert.equal(await version(),'second');
          console.log('corrupt rejected, unchanged JS/CSS downloads 0, reload and fallback passed');
        }
        await page.close();
      }
    } finally {await browser.close();}
  }
} finally {server.close();}

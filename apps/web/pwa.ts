import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const read = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)));
const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

export function gamePwa(): Plugin {
  const local = !process.env.VITE_STATIC_ORIGIN || process.env.COS_PUBLISHED_ONLY === '1';
  return {
    name: 'game-pwa',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html, ctx) {
      if (ctx.path !== '/index.html') return;
      return html.replace('<div id="root"></div>', `<div id="root"></div>
    <script>
      setTimeout(() => {
        if (document.getElementById('root')?.childElementCount) return;
        const recovery = document.createElement('a');
        recovery.href = location.search.includes('previous') ? '/' : '/?previous=1';
        recovery.textContent = '加载超时，点此尝试切换版本';
        document.body.prepend(recovery);
      }, 15000);
    </script>`).replace('</head>', `  <link rel="manifest" href="/manifest.webmanifest">
    ${local ? '<meta name="game-worker" content="enabled">' : ''}
    <link rel="apple-touch-icon" href="/game-512.png">
    <meta name="apple-mobile-web-app-title" content="川国修仙录">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="theme-color" content="#203831">
  </head>`);
    },
    generateBundle(_, bundle) {
      const manifest = read('./pwa/manifest.webmanifest');
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest });
      for (const size of [192, 512]) {
        this.emitFile({ type: 'asset', fileName: `game-${size}.png`, source: read(`./pwa/game-${size}.png`) });
      }
    },
    writeBundle({ dir }, bundle) {
      if (!dir) this.error('缺少 Web 输出目录');
      // Full COS builds use cross-origin scripts. Never advertise a local offline snapshot there.
      if (!local) return;
      const files = Object.fromEntries(Object.values(bundle)
        .filter(f => f.fileName === 'index.html' || /\.(js|css)$/.test(f.fileName))
        .map(f => ['/' + f.fileName, hash(readFileSync(join(dir, f.fileName)))]));
      if (!files['/index.html']) this.error('缺少游戏入口');
      const worker = read('./pwa/worker.js').toString();
      const version = hash(JSON.stringify(files) + worker).slice(0, 16);
      writeFileSync(join(dir, 'game-sw.js'), `const release = '${version}', files = ${JSON.stringify(files)};\n${worker}`);
    },
  };
}

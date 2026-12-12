import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import published from './cos-published.json';
import type { Plugin } from 'vite';

/** Only change rendered URLs. Save data, server rules and desktop package paths stay canonical. */
export function imageCache(): Plugin {
  const root = fileURLToPath(new URL('./public', import.meta.url));
  const runtime = fileURLToPath(new URL('./src/lib/imageRuntime.ts', import.meta.url));
  const admin = process.env.XX_ADMIN_BUILD === '1';
  const staticOrigin = admin ? '' : process.env.VITE_STATIC_ORIGIN || '';
  // Keep BASE_URL local for navigation and game paths. Only built files use COS.
  const localScripts = process.env.VITE_LOCAL_SCRIPTS === '1';
  const origin = admin ? '' : staticOrigin || process.env.VITE_IMAGE_ORIGIN || '';
  const indexed = staticOrigin && process.env.COS_PUBLISHED_ONLY === '1';
  const uploaded = new Set(published.images);
  const revisions: Record<string, string> = {};
  function scan(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) scan(path);
      else if (entry.isFile() && /\.(?:png|webp|svg|jpe?g|avif|gif)$/i.test(path)) {
        const key = '/' + relative(root, path).split(sep).join('/');
        const digest = createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 20);
        const remote = 'assets/img/' + digest + key.slice(key.lastIndexOf('.')).toLowerCase();
        // @ marks a same-origin file in an otherwise remote image manifest.
        const local = key + '?v=' + digest;
        revisions[key] = !staticOrigin ? local
          : indexed && !uploaded.has(remote) ? '@' + local : '/' + remote;
      }
    }
  }
  return {
    name: 'web-image-revisions',
    enforce: 'pre',
    apply: 'build',
    config() {
      if (origin && (!origin.startsWith('https://') || new URL(origin).origin !== origin))
        throw Error('VITE_STATIC_ORIGIN / VITE_IMAGE_ORIGIN 必须是无路径的 HTTPS 来源');
      if (indexed && staticOrigin !== published.origin) throw Error('静态来源与已验证 COS 清单不符');
      scan(join(root, 'assets'));
      return {
        experimental: {
          // Resolve after CSS imports and Vite's public asset expansion, before output hashing.
          renderBuiltUrl(filename) {
            const key = '/' + filename;
            if (staticOrigin && !indexed && (filename.endsWith('.css') || (!localScripts && filename.endsWith('.js'))))
              return staticOrigin + key;
            const url = revisions[key];
            if (url) return url.startsWith('@') ? url.slice(1) : origin + url;
          },
        },
        define: {
          __GAME_IMAGE_REVISIONS__: JSON.stringify(revisions),
          __GAME_IMAGE_ORIGIN__: JSON.stringify(origin),
        },
      };
    },
    resolveId(id, importer) {
      if (
        id === 'react/jsx-runtime' &&
        importer?.endsWith('.tsx') &&
        importer.includes('/src/') &&
        !importer.includes('/node_modules/')
      )
        return runtime;
    },
  };
}

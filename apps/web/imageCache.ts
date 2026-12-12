import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/** Only change rendered URLs. Save data, server rules and desktop package paths stay canonical. */
export function imageCache(): Plugin {
  const root = fileURLToPath(new URL('./public', import.meta.url));
  const runtime = fileURLToPath(new URL('./src/lib/imageRuntime.ts', import.meta.url));
  const origin = process.env.XX_ADMIN_BUILD === '1' ? '' : process.env.VITE_IMAGE_ORIGIN || '';
  const revisions: Record<string, string> = {};
  function scan(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) scan(path);
      else if (entry.isFile() && /\.(?:png|webp|svg|jpe?g|avif|gif)$/i.test(path)) {
        const key = '/' + relative(root, path).split(sep).join('/');
        revisions[key] = createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 20);
      }
    }
  }
  return {
    name: 'web-image-revisions',
    enforce: 'pre',
    apply: 'build',
    config() {
      if (origin && (!origin.startsWith('https://') || new URL(origin).origin !== origin))
        throw Error('VITE_IMAGE_ORIGIN 必须是 HTTPS 来源');
      scan(join(root, 'assets'));
      return {
        experimental: {
          // Resolve after CSS imports and Vite's public asset expansion, before output hashing.
          renderBuiltUrl(filename) {
            const key = '/' + filename;
            if (revisions[key]) return origin + key + '?v=' + revisions[key];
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

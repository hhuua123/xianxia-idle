import { gamePwa } from './pwa';
import { imageCache } from './imageCache';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { materialCatalogPlugin } from './materialCatalog';

// 多端响应式：手机竖屏与 Mac 横屏共用一套代码（Phase 1 仅骨架自检页）
export default defineConfig({
  plugins: [process.env.XX_DESKTOP_BUILD !== '1' && process.env.XX_ADMIN_BUILD !== '1' && gamePwa(), process.env.XX_DESKTOP_BUILD !== '1' && imageCache(), react(), tailwindcss(), materialCatalogPlugin()],
  build: {
    copyPublicDir: process.env.XX_ADMIN_BUILD !== '1' || process.env.XX_DESKTOP_BUILD === '1',
    rollupOptions: {
      input: process.env.XX_ADMIN_BUILD === '1' && process.env.XX_DESKTOP_BUILD !== '1'
        ? {admin:fileURLToPath(new URL('./admin.html', import.meta.url))}
        : {
        game: fileURLToPath(new URL('./index.html', import.meta.url)),
        ...(process.env.XX_DESKTOP_BUILD === '1' ? {} : { materials: fileURLToPath(new URL('./materials.html', import.meta.url)) }),
      },
    },
  },
  server: {
    host: 'localhost',
    port: 5190,
    strictPort: true,
    proxy: Object.fromEntries(['/api', '/health'].map((path) =>
      [path, process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:3000'],
    )),
  },
});

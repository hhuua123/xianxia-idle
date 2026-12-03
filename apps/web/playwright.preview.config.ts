import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * 生产构建预览验收：先 `vite build`，再用 `vite preview` 托管 dist（preview 沿用 server.proxy），
 * 后端仍是隔离的 tests/browserServer.ts。用法：
 *   PLAYWRIGHT_CHANNEL=chrome pnpm --filter web exec playwright test -c playwright.preview.config.ts petSync.spec.ts petYard.spec.ts
 */
export default defineConfig({
  ...base,
  outputDir: './test-results-preview',
  webServer: [
    {
      command: 'pnpm --filter server exec tsx tests/browserServer.ts',
      url: 'http://127.0.0.1:3184/health',
      reuseExistingServer: false,
    },
    {
      command: 'pnpm build && API_PROXY_TARGET=http://127.0.0.1:3184 pnpm preview --host 127.0.0.1 --port 5184 --strictPort',
      url: 'http://127.0.0.1:5184',
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
});

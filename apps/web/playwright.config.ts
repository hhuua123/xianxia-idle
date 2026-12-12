import { defineConfig } from '@playwright/test';

// 默认 3184/5184；多个工作树并行时用 E2E_API_PORT / E2E_WEB_PORT 换端口。
const apiPort = Number(process.env.E2E_API_PORT ?? 3184);
const webPort = Number(process.env.E2E_WEB_PORT ?? 5184);
const api = `http://127.0.0.1:${apiPort}`;
const web = `http://127.0.0.1:${webPort}`;
process.env.E2E_API_URL ??= api;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers: 1,
  reporter: 'list',
  outputDir: './test-results',
  use: {
    baseURL: web,
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    viewport: { width: 375, height: 900 },
  },
  webServer: [
    {
      command: `E2E_API_PORT=${apiPort} E2E_WEB_ORIGIN=${web} pnpm --filter server exec tsx tests/browserServer.ts`,
      url: `${api}/health`,
      reuseExistingServer: false,
    },
    {
      command: process.env.E2E_PREVIEW_DIR
        ? `API_PROXY_TARGET=${api} pnpm exec vite preview --outDir "${process.env.E2E_PREVIEW_DIR}" --host 127.0.0.1 --port ${webPort} --strictPort`
        : `API_PROXY_TARGET=${api} __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=gongfa-http.test pnpm dev --host 127.0.0.1 --port ${webPort} --strictPort`,
      url: web,
      reuseExistingServer: false,
    },
  ],
});

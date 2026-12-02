import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers: 1,
  reporter: 'list',
  outputDir: './test-results',
  use: {
    baseURL: 'http://127.0.0.1:5184',
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    viewport: { width: 375, height: 900 },
  },
  webServer: [
    {
      command: 'pnpm --filter server exec tsx tests/browserServer.ts',
      url: 'http://127.0.0.1:3184/health',
      reuseExistingServer: false,
    },
    {
      command:
        'API_PROXY_TARGET=http://127.0.0.1:3184 __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=gongfa-http.test pnpm dev --host 127.0.0.1 --port 5184 --strictPort',
      url: 'http://127.0.0.1:5184',
      reuseExistingServer: false,
    },
  ],
});

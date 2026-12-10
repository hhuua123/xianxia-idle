import { defineConfig } from '@playwright/test';

// Independent gallery checks never load the game or its persisted save.
export default defineConfig({
  testDir: './e2e',
  testMatch: 'materialGallery.spec.ts',
  workers: 1,
  reporter: 'list',
  outputDir: './test-results/materials',
  use: { baseURL: 'http://127.0.0.1:5186', browserName: 'chromium', channel: process.env.PLAYWRIGHT_CHANNEL || undefined },
  webServer: {
    command: 'pnpm dev --host 127.0.0.1 --port 5186 --strictPort',
    url: 'http://127.0.0.1:5186/materials.html',
    reuseExistingServer: false,
  },
});

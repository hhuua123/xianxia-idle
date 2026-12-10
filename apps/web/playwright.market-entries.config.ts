import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e', testMatch: 'marketEntries.spec.ts', workers: 1, reporter: 'list',
  outputDir: './test-results/market-entries',
  use: { baseURL: 'http://localhost:5198', browserName: 'chromium', channel: 'chrome' },
  webServer: { command: 'pnpm dev --host localhost --port 5198 --strictPort', url: 'http://localhost:5198', reuseExistingServer: false },
});

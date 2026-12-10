import { defineConfig } from '@playwright/test';
export default defineConfig({testDir:'./e2e',testMatch:'sumeru.spec.ts',workers:1,reporter:'list',outputDir:'./test-results/sumeru',use:{baseURL:'http://localhost:5197',browserName:'chromium',channel:'chrome'},webServer:{command:'pnpm dev --host localhost --port 5197 --strictPort',url:'http://localhost:5197',reuseExistingServer:false}});

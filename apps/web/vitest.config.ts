import { configDefaults, defineConfig } from 'vitest/config';

// UI 逻辑层（gameStore）测试：Node 环境 + 内存 localStorage 适配 zustand persist
export default defineConfig({
  test: {
    environment: 'node',
    exclude: [...configDefaults.exclude, 'e2e/**'],
    setupFiles: ['./src/__tests__/setup.ts'],
  },
});

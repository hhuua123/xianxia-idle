import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const mode = process.argv[2];
if (!['dev', 'build'].includes(mode)) throw new Error('Expected dev or build');
const child = spawn(
  'pnpm',
  [
    '--filter',
    '@xianxia/web',
    mode,
    ...(mode === 'dev' ? ['--host', 'localhost', '--strictPort'] : []),
  ],
  {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    stdio: 'inherit',
    env: {
      ...process.env,
      XX_DESKTOP_BUILD: "1",
      VITE_API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://127.0.0.1:3000',
    },
  },
);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});

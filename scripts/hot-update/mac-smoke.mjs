// Opt-in real WebView exercise. No production credentials, login, uploads or player saves.
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { pack } from './release.mjs';

if (process.platform !== 'darwin') throw Error('需要 macOS');
const id = 'com.hhuua.xianxia-smoke-' + randomUUID().toLowerCase();
const temp = mkdtempSync(join(tmpdir(), 'xianxia-smoke-'));
const appData = join(homedir(), 'Library', 'Application Support', id);
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const pub = Buffer.from(publicKey.export({format:'jwk'}).x, 'base64url');
const store = join(appData, 'updates-v1/dev', createHash('sha256').update(pub).digest('hex'));
const stateFile = join(store, 'state.json');
const out = join(temp, 'public');
const dist = join(temp, 'dist');
let bytes = 0, checks = 0, child;
const server = createServer((req, res) => {
  if (!/^\/updates\/(dev\.json|objects\/[a-f0-9]{64})$/.test(req.url)) return res.writeHead(404).end();
  const file = join(out, req.url.slice('/updates/'.length));
  if (!existsSync(file)) return res.writeHead(404).end();
  const data = readFileSync(file);
  if (req.url.endsWith('dev.json')) checks++;
  else bytes += data.length;
  res.end(data);
});

async function until(label, predicate, timeout = 25_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (child.exitCode !== null || child.signalCode !== null) throw Error('测试窗口意外关闭');
    const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
    if (predicate(state)) {
      console.log(label, { current: state.current, staged: state.staged, trial: state.trial, bytes });
      return;
    }
    await delay(100);
  }
  throw Error('超时 ' + label);
}
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const closed = once(child, 'exit');
    child.kill('SIGTERM');
    await closed;
  }
}
const start = () => { child = spawn(join(temp, 'test-game'), [], { stdio:'inherit' }); };

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const target = process.env.CARGO_TARGET_DIR || 'apps/desktop/src-tauri/target';
  execFileSync('pnpm', ['--filter', '@xianxia/desktop', 'tauri', 'build', '--debug', '--no-bundle',
    '--config', JSON.stringify({ identifier: id, productName: '热更新演练' })], {
    env: { ...process.env, XX_SIGNING_KEY: '', XX_UPDATE_CHANNEL: 'dev', XX_UPDATE_PUBLIC_KEY: pub.toString('hex'),
      XX_UPDATE_URL: 'http://127.0.0.1:' + server.address().port + '/updates', VITE_API_BASE_URL: 'https://api.test.invalid' },
    stdio: 'inherit',
  });
  copyFileSync(join(target, 'debug/xianxia-idle'), join(temp, 'test-game'));
  cpSync('apps/web/dist', dist, { recursive: true });
  const entry = join(dist, 'assets', readdirSync(join(dist, 'assets')).find(f => /^game-.*\.js$/.test(f)));
  const original = readFileSync(entry);
  const publish = version => pack({ dist, out, version, channel: 'dev', key: privateKey });

  // Only a temporary signed fixture auto-clicks the real login-page control.
  appendFileSync(entry, `
    const testApply = setInterval(() => {
      const button = document.querySelector('.game-update .seal-jade');
      if (button && !button.disabled) { clearInterval(testApply); button.click(); }
    }, 100);
  `);
  copyFileSync(join(dist, 'assets/lobby/scene_night.webp'), join(dist, 'assets/lobby/scene_dawn.webp'));
  const first = publish('0.2.1');
  start();
  await until('后台准备', s => s.staged === '0.2.1');
  if (bytes >= first.total / 2 || !bytes) throw Error('未按文件增量更新');
  await stop();

  writeFileSync(entry, original);
  publish('0.2.2');
  start();
  await until('冷启动后在同一进程内切换第二版', s => s.current === '0.2.2' && s.previous === '0.2.1');
  await stop();

  writeFileSync(entry, 'throw new Error("intentional boot failure")');
  publish('0.2.3');
  start();
  await until('准备坏包', s => s.staged === '0.2.3');
  await stop();
  start();
  await until('未确认版本', s => s.trial === '0.2.3');
  const before = checks;
  await until('回退后恢复运行', s => s.current === '0.2.2' && s.failed === '0.2.3' && !s.trial && checks > before, 45_000);
  console.log('Mac 热更新演练通过');
} finally {
  await stop();
  server.close();
  rmSync(temp, {recursive:true, force:true});
  rmSync(appData, {recursive:true, force:true});
}

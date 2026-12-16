// Run on the development Mac with the already prepared server release directory.
// The existing backend driver owns backup, locking, rollback and health checks.
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { existsSync, linkSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const [dir] = process.argv.slice(2);
if (!dir || process.platform !== 'darwin') throw Error('用法：pnpm release:server-mac <已备份的发布目录>');
const root = resolve(dir),
  cwd = join(root, 'release'),
  driver = join(root, 'server.sh');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const backend = readFileSync(join(root, 'index.cjs'));
assert(backend.equals(readFileSync(join(cwd, 'apps/server/dist/index.cjs'))), '后端构建与发布包不一致');
const config = JSON.parse(readFileSync(join(cwd, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'));
const feed = join(homedir(), 'Library/Application Support', config.identifier, 'local-feed');
const pointer = join(feed, 'dev.json');
const key = readFileSync(join(homedir(), '.xianxia-signing/mac-local.ed25519.pem'));
const pub = createPublicKey(key);
function manifest(bytes) {
  const { payload, signature } = JSON.parse(bytes);
  assert(verify(null, Buffer.from(payload), pub, Buffer.from(signature, 'hex')), 'Mac 签名不匹配');
  const m = JSON.parse(payload);
  assert.equal(m.channel, 'dev');
  return m;
}
const before = readFileSync(pointer);
const previous = manifest(before);
const [major, minor, patch] = previous.version.split('.').map(Number);
const version = [major, minor, patch + 1].join('.');
const archive = join(feed, 'dev-' + version + '.json');
assert(!existsSync(archive), '该版本已有签名清单');
const { pack, rules } = await import(pathToFileURL(join(cwd, 'scripts/hot-update/release.mjs')));
assert.equal(config.version, previous.minShell, '客户端底包版本变化，请先核对底包兼容性');
const api = new URL(process.env.VITE_API_BASE_URL || 'https://xiuxian.hhuua.cloud');
assert(api.protocol === 'https:' && api.href === api.origin + '/');
execFileSync(process.execPath, ['scripts/desktop-web.mjs', 'build'], {
  cwd,
  stdio: 'inherit',
  env: { ...process.env, VITE_MAC_LOCAL_FEED: '1', VITE_API_BASE_URL: api.origin },
});
const temp = mkdtempSync(join(feed, '.candidate-'));
try {
  pack({ dist: join(cwd, 'apps/web/dist'), out: temp, channel: 'dev', version, key });
  const signed = readFileSync(join(temp, 'dev.json'));
  const m = manifest(signed);
  assert.equal(m.version, version);
  assert.equal(m.rules, rules);
  for (const f of m.files) {
    const object = join(feed, 'objects', f.hash);
    if (!existsSync(object)) linkSync(join(temp, 'objects', f.hash), object);
    const bytes = readFileSync(object);
    assert.equal(bytes.length, f.size);
    assert.equal(hash(bytes), f.hash);
  }
  console.log('Mac candidate verified', version, m.files.length);
  assert(before.equals(readFileSync(pointer)), '本机已有新版本');
  execFileSync('bash', [driver, 'switch'], { stdio: 'inherit' });
  // The driver prints the running container bundle SHA and checks the public API.
  const report = execFileSync('bash', [driver, 'verify'], { encoding: 'utf8' });
  console.log(report);
  assert(report.split(/\s+/).includes(hash(backend)), '线上后端与候选版本不符');
  assert(report.split(/\s+/).includes(rules), '线上规则版本与候选版本不符');
  assert(before.equals(readFileSync(pointer)), '本机已有新版本');
  linkSync(join(temp, 'dev-' + version + '.json'), archive);
  renameSync(join(temp, 'dev.json'), pointer);
  assert(readFileSync(pointer).equals(signed));
  console.log('本机签名更新已就绪', version);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

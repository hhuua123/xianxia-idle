import { createHash, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync, existsSync, realpathSync } from 'node:fs';
import { basename, dirname, resolve, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('../../', import.meta.url));
const config = file => JSON.parse(readFileSync(join(root, file), 'utf8'));
const shell = config('apps/desktop/src-tauri/tauri.conf.json').version;
export const rules = config('packages/shared/config/gameRelease.json').rulesVersion;
const sha = data => createHash('sha256').update(data).digest('hex');
const channels = ['dev', 'stable'];
const publicHex = key => {
  const { crv, x } = createPublicKey(key).export({ format: 'jwk' });
  if (crv !== 'Ed25519') throw Error('需要 Ed25519 密钥');
  return Buffer.from(x, 'base64url').toString('hex');
};

function checkVersion(version, channel) {
  if (!channels.includes(channel) || !/^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(version ?? '') ||
    (channel === 'dev' && !version.startsWith('0.'))) throw Error('版本格式应为 x.y.z，开发通道限定 0.x.y');
}

function newer(a, b) {
  const diff = a.split('.').map((v, i) => Number(v) - Number(b.split('.')[i]));
  return diff.find(n => n !== 0) > 0;
}

// 发布目录只放清单与哈希对象，私钥放仓库和发布目录以外。
export function pack({ dist, out, version, channel, minShell = shell, key, now = Date.now() }) {
  for (const v of [version, minShell, rules]) checkVersion(v, channel);
  if (newer(minShell, version)) throw Error('内容版本过低');
  const pointer = join(out, channel + '.json');
  if (existsSync(pointer)) {
    const previous = JSON.parse(JSON.parse(readFileSync(pointer, 'utf8')).payload);
    if (!newer(version, previous.version)) throw Error('更新必须使用更高版本号');
  }
  mkdirSync(join(out, 'objects'), { recursive: true });
  const files = [];
  let total = 0, written = 0;
  function visit(dir) {
    for (const entry of readdirSync(join(dist, dir), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const path = dir + entry.name;
      if (entry.isDirectory()) { visit(path + '/'); continue; }
      if (!entry.isFile() || !/^(index\.html|assets\/(?:[\w-]+\/)*[\w.-]+\.(js|css|webp|png|svg|jpg|jpeg|woff2|json))$/.test(path)) {
        throw Error('不支持的构建文件 ' + path);
      }
      const bytes = readFileSync(join(dist, path));
      total += bytes.length;
      if (bytes.length === 0 || bytes.length > 32 * 1024 ** 2 || total > 512 * 1024 ** 2 ||
        files.length >= 10000 || path.length > 240) throw Error('资源超出限制 ' + path);
      const hash = sha(bytes);
      files.push({ path, hash, size: bytes.length });
      const object = join(out, 'objects', hash);
      if (existsSync(object) && sha(readFileSync(object)) === hash) continue;
      atomic(object, bytes);
      written += bytes.length;
    }
  }
  visit('');
  if (!files.some(f => f.path === 'index.html') || !files.some(f => f.path.endsWith('.js'))) throw Error('缺少游戏入口');
  const payload = JSON.stringify({ format: 1, channel, version, minShell, rules,
    expires: Math.floor(now / 1000) + 90 * 86400, files });
  const signature = sign(null, Buffer.from(payload), key).toString('hex');
  const envelope = JSON.stringify({ payload, signature });
  if (Buffer.byteLength(envelope) > 2 * 1024 ** 2) throw Error('清单过大');
  // Keep immutable signed history for the managed feed. The directory must stay private in this mode.
  const archive = join(out, channel + '-' + version + '.json');
  writeFileSync(archive, envelope, { flag:'wx' });
  atomic(pointer, envelope);
  return { channel, version, minShell, rules, files: files.length, total, written, pointer };
}

function atomic(file, bytes) {
  const tmp = file + '.' + process.pid + '.part';
  writeFileSync(tmp, bytes, { flag: 'wx' });
  renameSync(tmp, file);
}

function checkApi(value) {
  const api = new URL(value);
  if (api.protocol !== 'https:' || api.origin + '/' !== api.href) throw Error('请指定 HTTPS 游戏 API 根地址');
}

function cli([action, value]) {
  const channel = process.env.XX_UPDATE_CHANNEL || 'dev';
  if (!channels.includes(channel)) throw Error('通道应为 dev 或 stable');
  const out = resolve(process.env.XX_UPDATE_OUT || join(root, '.hot-update/public'));
  const keyFile = process.env.XX_SIGNING_KEY;
  if (action === 'shell') {
    checkVersion(shell, channel);
    const url = new URL(process.env.XX_UPDATE_URL);
    checkApi(process.env.VITE_API_BASE_URL);
    if (config('apps/desktop/package.json').version !== shell || config('apps/web/package.json').version !== shell ||
        !readFileSync(join(root, 'apps/desktop/src-tauri/Cargo.toml'), 'utf8').includes('\nversion = "' + shell + '"\n'))
      throw Error('桌面、Web、Cargo 和 Tauri 的底包版本不一致');
    if (url.protocol !== 'https:' ||
      url.search || url.hash || url.username || url.password ||
      !/^[0-9a-f]{64}$/.test(process.env.XX_UPDATE_PUBLIC_KEY ?? '')) throw Error('底包须指定 HTTPS 更新目录、API 和公钥');
    return execFileSync('pnpm', ['build:mac'], {
      cwd: root, stdio: 'inherit', env: { ...process.env, XX_UPDATE_CHANNEL: channel, XX_SIGNING_KEY: '' },
    });
  }
  if (!keyFile) throw Error('请指定 XX_SIGNING_KEY 私钥路径');
  const path = existsSync(keyFile) ? realpathSync(keyFile) : join(realpathSync(dirname(resolve(keyFile))), basename(keyFile));
  const publicDir = existsSync(out) ? realpathSync(out) : out;
  if (path.startsWith(realpathSync(root) + sep) || path.startsWith(publicDir + sep)) throw Error('私钥应放在仓库和发布目录外');
  if (action === 'keygen') {
    const pair = generateKeyPairSync('ed25519');
    writeFileSync(path, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
    console.log('XX_UPDATE_PUBLIC_KEY=' + publicHex(pair.privateKey));
    return;
  }
  if (action !== 'pack') throw Error('操作应为 keygen、shell 或 pack');
  checkVersion(value, channel);
  const key = readFileSync(path);
  if (publicHex(key) !== process.env.XX_UPDATE_PUBLIC_KEY) throw Error('签名密钥与底包公钥不匹配');
  checkApi(process.env.VITE_API_BASE_URL);
  execFileSync(process.execPath, ['scripts/desktop-web.mjs', 'build'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, XX_SIGNING_KEY: '' },
  });
  console.log(pack({ dist: join(root, 'apps/web/dist'), out, version: value, channel, minShell: process.env.XX_MIN_SHELL, key }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) cli(process.argv.slice(2));

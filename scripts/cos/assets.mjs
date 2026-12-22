// Only release Vite game chunks and versioned images. Never copy HTML, source maps or admin builds.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const types = { js: 'text/javascript', css: 'text/css', webp: 'image/webp', png: 'image/png',
  svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', avif: 'image/avif', gif: 'image/gif' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export function collect(dist, origin) {
  if (!origin?.startsWith('https://') || new URL(origin).origin !== origin)
    throw Error('设置 VITE_STATIC_ORIGIN 为无路径的 HTTPS 来源');
  const html = ['index.html', 'materials.html'].map(name =>
    readFileSync(join(dist, name), 'utf8')).join('\n');
  const localScripts = process.env.VITE_LOCAL_SCRIPTS === '1';
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]);
  // PWA 清单和安装图标始终由入口站点提供，音乐 Worker 跟随游戏脚本发布。
  const remoteRefs = refs.filter(url => url !== '/manifest.webmanifest' && url !== '/game-512.png' &&
    !(localScripts && /^\/assets\/[\w-]+\.js$/.test(url)));
  if (!remoteRefs.length || !remoteRefs.every(url => url.startsWith(origin + '/assets/')))
    throw Error('入口引用与目标域名不一致，请先构建游戏 Web');
  const files = new Map();
  function visit(dir, root = false) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name);
      if (entry.isDirectory()) { visit(file); continue; }
      if (!entry.isFile() || entry.name.startsWith('.')) continue;
      const ext = entry.name.split('.').at(-1).toLowerCase();
      if (!Object.hasOwn(types, ext)) continue;
      if (localScripts && ext === 'js') continue;
      const chunk = ext === 'js' || ext === 'css';
      if (chunk && (!root || !/^(game|client|materials|\w+Preview)-[\w-]{8}\.(js|css)$/.test(entry.name) &&
        !/^musicWorker-[\w-]{8}\.js$/.test(entry.name)))
        throw Error('未识别构建文件 ' + file);
      const bytes = readFileSync(file);
      const digest = sha(bytes);
      const key = chunk ? 'assets/' + entry.name : 'assets/img/' + digest.slice(0, 20) + '.' + ext;
      if (files.has(key) && files.get(key).sha256 !== digest) throw Error('内容冲突 ' + key);
      files.set(key, { key, sha256: digest, size: bytes.length, type: types[ext], file });
    }
  }
  visit(join(dist, 'assets'), true);
  for (const url of remoteRefs) if (!files.has(url.slice(origin.length + 1))) throw Error('缺少入口文件 ' + url);
  return [...files.values()];
}

export function prepare(dist, origin, output, previous) {
  const files = collect(dist, origin);
  const old = previous && JSON.parse(readFileSync(previous, 'utf8'));
  if (old && old.origin !== origin) throw Error('上次清单属于其他域名');
  const known = new Map(old?.files.map(f => [f.key, f.sha256]));
  if (existsSync(output)) throw Error('请使用新的发布目录，避免混入旧资源');
  mkdirSync(output, { recursive: true });
  let count = 0;
  for (const { file, key, sha256 } of files) {
    if (known.has(key)) {
      if (known.get(key) !== sha256) throw Error('禁止覆盖内容不同的旧版本 ' + key);
      continue;
    }
    const dest = join(output, key);
    mkdirSync(join(dest, '..'), { recursive: true });
    const bytes = readFileSync(file);
    if (sha(bytes) !== sha256) throw Error('文件在发布中发生变化 ' + key);
    writeFileSync(dest, bytes, { flag: 'wx' });
    count++;
  }
  writeFileSync(join(output, 'manifest.json'), JSON.stringify({
    origin, files: files.map(({ file, ...metadata }) => metadata),
  }, null, 2));
  return { count, total: files.length };
}

async function verify(dist, origin, gameOrigin) {
  if (!gameOrigin || new URL(gameOrigin).origin !== gameOrigin) throw Error('请指定游戏来源 GAME_ORIGIN');
  const files = collect(dist, origin);
  const failures = [];
  let index = 0;
  async function worker() {
    while (index < files.length) {
      const f = files[index++];
      try {
        const r = await fetch(origin + '/' + f.key, {
          headers: { Origin: gameOrigin }, redirect: 'error', signal: AbortSignal.timeout(30000),
        });
        if (r.status !== 200) throw Error('HTTP ' + r.status);
        const mime = r.headers.get('content-type')?.split(';')[0];
        if (mime !== f.type && !(f.type === 'text/javascript' && mime === 'application/javascript'))
          throw Error('Content-Type ' + mime);
        if (r.headers.get('access-control-allow-origin') !== gameOrigin) throw Error('CORS');
        if (sha(Buffer.from(await r.arrayBuffer())) !== f.sha256) throw Error('SHA-256');
      } catch (e) { failures.push(f.key + ' ' + e.message); }
      if (failures.length >= 10) break;
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  if (failures.length) throw Error(failures.slice(0, 10).join('\n'));
  console.log('验证通过', files.length);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , command, dist, output, previous] = process.argv;
  const origin = process.env.VITE_STATIC_ORIGIN;
  if (command === 'prepare' && output) console.log(prepare(resolve(dist), origin, resolve(output), previous));
  else if (command === 'verify' && dist) await verify(resolve(dist), origin, process.env.GAME_ORIGIN);
  else throw Error('prepare <dist> <输出目录> [已验证的旧清单] 或 verify <dist>');
}

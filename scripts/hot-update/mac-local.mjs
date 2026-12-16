// Personal development Mac only. Never install a network listener or relax remote release checks.
import { execFileSync } from 'node:child_process';
import { createPublicKey } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pack } from './release.mjs';

const [action, version] = process.argv.slice(2);
if (process.platform !== 'darwin' || !['shell', 'pack'].includes(action))
  throw Error('用法：pnpm mac:local shell 或 pnpm mac:local pack 0.x.y');
const api = new URL(process.env.VITE_API_BASE_URL || 'https://xiuxian.hhuua.cloud');
if (!['https:', 'http:'].includes(api.protocol) || api.href !== api.origin + '/')
  throw Error('请指定游戏服务器根地址 VITE_API_BASE_URL');
const config = JSON.parse(readFileSync('apps/desktop/src-tauri/tauri.conf.json', 'utf8'));
const out = join(homedir(), 'Library/Application Support', config.identifier, 'local-feed');
const dir = join(homedir(), '.xianxia-signing');
const keyFile = join(dir, 'mac-local.ed25519.pem');
if (!existsSync(keyFile)) {
  if (action !== 'shell' || existsSync(join(out, 'dev.json'))) throw Error('缺少原本机签名密钥');
  mkdirSync(dir, {recursive:true, mode:0o700});
  execFileSync(process.execPath, ['scripts/hot-update/release.mjs', 'keygen'], {
    env: {...process.env, XX_SIGNING_KEY:keyFile, XX_UPDATE_OUT:out},
  });
}
const key = readFileSync(keyFile);
const { x, crv } = createPublicKey(key).export({format:'jwk'});
if (crv !== 'Ed25519') throw Error('本机更新需要 Ed25519 密钥');
const env = {...process.env, VITE_API_BASE_URL:api.origin, XX_SIGNING_KEY:'', XX_UPDATE_CHANNEL:'dev',
  VITE_MAC_LOCAL_FEED:'1', XX_UPDATE_URL:'local-dev', XX_UPDATE_PUBLIC_KEY:Buffer.from(x,'base64url').toString('hex')};
if (action === 'shell') {
  execFileSync('pnpm', ['--filter','@xianxia/desktop','exec','tauri','build','--bundles','app'], {env,stdio:'inherit'});
} else {
  execFileSync(process.execPath, ['scripts/desktop-web.mjs','build'], {env,stdio:'inherit'});
  console.log(pack({dist:'apps/web/dist', out, version, channel:'dev', key}));
}

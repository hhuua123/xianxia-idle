// Isolated macOS sandbox. Do not read the project's .env or accept a DB override.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { pack, rules } from './hot-update/release.mjs';

process.umask(0o077);
const dir = join(homedir(), '.local', 'share', 'xianxia-ops-sandbox');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const name = '@embedded-postgres/darwin-arm64';
const pg = resolve('.ops-local/node_modules', name);
const bin = (file) => join(pg, 'native/bin', file);
const run = (cmd, args, env = process.env) => execFileSync(cmd, args, { env, stdio: 'inherit' });
if (!existsSync(bin('initdb'))) {
  run('npm', [
    'install',
    '--prefix',
    '.ops-local',
    '--no-audit',
    '--no-fund',
    '--ignore-scripts',
    name + '@16.14.0-beta.17',
  ]);
}
execFileSync(process.execPath, ['scripts/hydrate-symlinks.js'], { cwd: pg });
const data = join(dir, 'data'),
  pw = join(dir, 'password');
if (!existsSync(pw)) writeFileSync(pw, randomBytes(30).toString('hex'));
if (!existsSync(join(data, 'PG_VERSION'))) {
  run(bin('initdb'), [
    '-D',
    data,
    '-U',
    'sandbox',
    '--auth-host=scram-sha-256',
    '--auth-local=trust',
    '--pwfile=' + pw,
    '-E',
    'UTF8',
    '--locale=C',
  ]);
}
if (process.argv.includes('--stop')) {
  run(bin('pg_ctl'), ['-D', data, 'stop']);
  process.exit(0);
}
try {
  execFileSync(bin('pg_ctl'), ['-D', data, 'status']);
} catch {
  run(bin('pg_ctl'), [
    '-D',
    data,
    '-l',
    join(dir, 'pg.log'),
    '-o',
    '-h 127.0.0.1 -p 55491 -k "' + dir + '"',
    'start',
  ]);
}
const secret = readFileSync(pw, 'utf8').trim();
const env = {
  ...process.env,
  DATABASE_URL: 'postgresql://sandbox:' + secret + '@127.0.0.1:55491/postgres?schema=public',
};
const server = ['--filter', '@xianxia/server'];
run('pnpm', [...server, 'db:generate'], env);
run('pnpm', [...server, 'db:migrate'], env);
if (process.argv.includes('--db')) process.exit(0);
if (process.argv.includes('--test')) {
  run('pnpm', [...server, 'exec', 'tsx', 'tests/ops.integration.ts'], env);
  process.exit(0);
}
const catalog = join(dir, 'releases', rules),
  dist = join(dir, 'game');
if (!existsSync(join(catalog, 'dev-0.2.6.json'))) {
  run('pnpm', ['--filter', '@xianxia/web', 'exec', 'vite', 'build', '--outDir', dist, '--emptyOutDir'], {
    ...process.env,
    XX_DESKTOP_BUILD: '1',
    VITE_API_BASE_URL: 'http://127.0.0.1:3191',
  });
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const pub = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('hex');
  mkdirSync(catalog, { recursive: true });
  writeFileSync(join(catalog, 'public'), pub);
  for (const version of ['0.2.4', '0.2.5', '0.2.6']) {
    writeFileSync(join(dist, 'assets/sandbox.json'), JSON.stringify({ version }));
    pack({ dist, out: catalog, version, channel: 'dev', key: privateKey });
  }
}
const api = spawn('pnpm', [...server, 'exec', 'tsx', 'src/ops/local.ts'], { stdio: 'inherit', env });
const web = spawn(
  'pnpm',
  ['--filter', '@xianxia/web', 'exec', 'vite', '--host', 'localhost', '--port', '5191', '--strictPort'],
  { stdio: 'inherit', env: { ...process.env, VITE_API_BASE_URL: '', API_PROXY_TARGET: 'http://127.0.0.1:3191' } },
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    api.kill(signal);
    web.kill(signal);
  });
for (const child of [api, web])
  child.once('exit', (code) => {
    api.kill();
    web.kill();
    process.exitCode = code ?? 1;
  });

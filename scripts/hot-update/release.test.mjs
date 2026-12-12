import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pack } from './release.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'game-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dist = join(dir, 'dist'), out = join(dir, 'public');
  const { privateKey: key, publicKey } = generateKeyPairSync('ed25519');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<script src="/assets/game.js"></script>');
  writeFileSync(join(dist, 'assets/game.js'), 'export default 1');
  writeFileSync(join(dist, 'assets/hero.webp'), '111');
  writeFileSync(join(dist, 'assets/.DS_Store'), 'ignored');
  return { dist, publicKey, build: version => pack({ dist, out, version, channel: 'dev', key }) };
}

test('每版可独立解析，增量写入单张新图并签名', t => {
  const { dist, publicKey, build } = fixture(t);
  const first = build('0.2.1');
  assert.equal(first.files, 3);
  assert.equal(first.total, first.written);
  writeFileSync(join(dist, 'assets/hero.webp'), '2222');
  const next = build('0.2.5');
  assert.equal(next.written, 4);
  const { payload, signature } = JSON.parse(readFileSync(next.pointer));
  assert.equal(verify(null, Buffer.from(payload), publicKey, Buffer.from(signature, 'hex')), true);
  assert.equal(verify(null, Buffer.from(payload + ' '), publicKey, Buffer.from(signature, 'hex')), false);
  assert.equal(JSON.parse(payload).files.length, 3);
});

test('拒绝重复和降级，开发通道限定 0.x，构建异常不移动清单', t => {
  const { dist, build } = fixture(t);
  const result = build('0.2.10');
  for (const version of ['0.2.9','0.2.10','0.2.11-dev','1.0.0','01.0.0']) assert.throws(() => build(version));
  writeFileSync(join(dist, 'private.pem'), 'invalid');
  assert.throws(() => build('0.2.11'));
  assert.equal(JSON.parse(JSON.parse(readFileSync(result.pointer)).payload).version, '0.2.10');
});

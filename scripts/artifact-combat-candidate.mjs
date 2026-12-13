// Run from the repository root. Only a fresh, disposable copy receives the candidate strength.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const strength = Number(process.argv[2]);
assert(Number.isInteger(strength) && strength > 0 && strength <= 100, 'Expected integer strength 1..100');
const scratch = mkdtempSync(join(tmpdir(), 'artifact-combat-'));
try {
  const source = 'packages/shared';
  const script = 'scripts/artifact-combat-balance.ts';
  for (const path of ['config', 'engine', 'types', 'index.ts', 'version.ts', 'package.json']) {
    cpSync(join(source, path), join(scratch, source, path), { recursive: true });
  }
  symlinkSync(resolve(source, 'node_modules'), join(scratch, source, 'node_modules'), 'dir');
  cpSync(script, join(scratch, script));
  const config = join(scratch, source, 'config', 'artifacts.json');
  const data = JSON.parse(readFileSync(config, 'utf8'));
  assert.equal(data.triggers[1].name, '周天运转');
  data.triggers[1].strength = strength;
  writeFileSync(config, JSON.stringify(data));
  execFileSync('pnpm', ['--filter', '@xianxia/server', 'exec', 'tsx', join(scratch, script), '1000'], {
    stdio: 'inherit',
  });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

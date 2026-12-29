// Runs the self-test of scripts/odoo-dev-bed.sh in CI (#2373). It needs no bed and no Docker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bedScript = fileURLToPath(new URL('./odoo-dev-bed.sh', import.meta.url));
const selfTest = (script) => spawnSync('bash', [script, '--self-test'], { encoding: 'utf8', timeout: 30_000 });

test('the bed script self-test passes', () => {
  const result = selfTest(bedScript);
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.match(result.stdout, /self-test passed/);
});

// Each break is applied to a throwaway copy, so the self-test is shown to notice it.
for (const [name, from, to, complaint] of [
  ['a refused password is accepted', 'mismatch) return 1 ;;', 'mismatch) return 0 ;;', /refusal should be 1/],
  ['`up` skips the settings check', '\n    check_bed_accepts_settings\n    seed\n', '\n    seed\n', /before seed/],
]) {
  test(`the bed script self-test fails when ${name}`, (t) => {
    const source = readFileSync(bedScript, 'utf8');
    assert.equal(source.split(from).length, 2, `expected exactly one place to break: ${from}`);
    const dir = mkdtempSync(path.join(tmpdir(), 'odoo-dev-bed-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const broken = path.join(dir, 'odoo-dev-bed.sh');
    writeFileSync(broken, source.replace(from, to));
    const result = selfTest(broken);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, complaint);
  });
}

// The two Claude hooks that hold docs/burst.md: the pointer brings it into context for build work,
// and the gate refuses a worker brief that does not carry it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const run = (name, payload) => execFileSync('bash', [fileURLToPath(new URL(`../.claude/hooks/${name}`, import.meta.url))],
  { input: JSON.stringify(payload), encoding: 'utf8' });

test('the pointer adds docs/burst.md to a request for build work across tickets or workers', () => {
  for (const prompt of ['drive this project overnight', '/ask-matt what next', 'start the workers', 'build these tickets in a batch']) {
    assert.match(run('burst-pointer.sh', { prompt }), /additionalContext.*Batches: many builds/s, prompt);
  }
});

test('the pointer stays quiet on other requests', () => {
  for (const prompt of ['status update please', 'what is the script test?', '']) assert.equal(run('burst-pointer.sh', { prompt }), '', prompt);
});

test('the gate refuses a worker started from a brief that does not name docs/burst.md, and passes one that does', () => {
  const dir = mkdtempSync(join(tmpdir(), 'brief-'));
  const bad = join(dir, 'bad.md'); writeFileSync(bad, 'Build the ticket. Push nothing.');
  const good = join(dir, 'good.md'); writeFileSync(good, 'Read CLAUDE.md and docs/burst.md step 2: they bind you.');
  const start = (f) => run('burst-gate.sh', { tool_input: { command: `orca orchestration worker-start --run r --spec-file ${f} --agent codex` } });
  assert.match(start(bad), /"deny"/);
  assert.equal(start(good), '');
  assert.equal(run('burst-gate.sh', { tool_input: { command: 'echo orca worker-start --spec-file x' } }), '');
});

// #3400 — e2e-local.sh's no-reset path must not run a browser proof on a database older than
// the checked-out migrations. The runner compares supabase_migrations.schema_migrations (the
// applied pairs, read from the DB at run time) with supabase/migrations/ on the checked-out
// head; a match keeps the fast path, drift resets under the net lock's exclusive hold. The
// comparison core lives in scripts/lib/migration-drift.mjs so these proofs can cover both a
// match and a mismatch without a database — the end-to-end drift→reset proof runs on the test
// box (a reused slot reset on an older commit first), which these unit proofs cannot replace.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, filePair, filePairs } from './lib/migration-drift.mjs';

const CLI_PATH = path.join(path.dirname(new URL(import.meta.url).pathname), 'lib', 'migration-drift.mjs');

/** Fixture migrations dir: three real migrations, the rollback subdirectory, a stray file. */
function fixtureDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migration-drift-test-'));
  for (const name of ['0001_init_schema.sql', '2959_project_orders_read.sql', '2960_outbox_setup_refusal_terminal.sql']) {
    fs.writeFileSync(path.join(dir, name), 'select 1;\n');
  }
  fs.mkdirSync(path.join(dir, 'rollback'));
  fs.writeFileSync(path.join(dir, 'rollback', '2960_down.sql'), 'select 0;\n');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a migration\n');
  return dir;
}

test('filePair reads the same version|name pair the DB stores, rejects names the CLI would not run', () => {
  assert.equal(filePair('0001_init_schema.sql'), '0001|init_schema');
  assert.equal(filePair('2959_project_orders_read.sql'), '2959|project_orders_read');
  assert.equal(filePair('2960_outbox_setup_refusal_terminal.sql'), '2960|outbox_setup_refusal_terminal');
  assert.equal(filePair('notes.txt'), null, 'no version prefix — not a migration the CLI would apply');
  assert.equal(filePair('0001.sql'), null, 'version-only name has no slug — not a migration name');
  assert.equal(filePair('rollback'), null);
});

test('filePairs lists only depth-1 migration files; subdirectories and non-migrations never leak in', () => {
  const entries = filePairs(fixtureDir());
  const names = entries.map((e) => e.name);
  assert.deepEqual(names, ['0001_init_schema.sql', '2959_project_orders_read.sql', '2960_outbox_setup_refusal_terminal.sql']);
  assert.deepEqual(entries.map((e) => e.pair), ['0001|init_schema', '2959|project_orders_read', '2960|outbox_setup_refusal_terminal']);
});

test('MATCH: applied pairs identical to the head directory keep the fast path (#3400 keeps this cheap)', () => {
  const files = filePairs(fixtureDir());
  const applied = ['0001|init_schema', '2959|project_orders_read', '2960|outbox_setup_refusal_terminal'];
  const verdict = compare(applied, files);
  assert.equal(verdict.drift, false);
  assert.deepEqual(verdict.reasons, []);
});

test('MATCH ignores order and repeats: the DB query is order-free and the multiset is what decides', () => {
  const files = filePairs(fixtureDir());
  const applied = ['2960|outbox_setup_refusal_terminal', '0001|init_schema', '2959|project_orders_read'];
  assert.equal(compare(applied, files).drift, false);
  assert.equal(compare(['0001|init_schema', '0001|init_schema'], [{ name: '0001_init_schema.sql', pair: '0001|init_schema' }]).drift, true,
    'a duplicated applied row is drift: the multiset decides, not the set');
});

test('MISMATCH (the 4 Dec incident): a head migration the DB never applied names the gap', () => {
  const files = filePairs(fixtureDir());
  const applied = ['0001|init_schema', '2959|project_orders_read'];
  const verdict = compare(applied, files);
  assert.equal(verdict.drift, true);
  assert.equal(verdict.reasons.length, 1);
  assert.match(verdict.reasons[0], /not applied in the DB/);
  assert.match(verdict.reasons[0], /2960\|outbox_setup_refusal_terminal/);
  assert.doesNotMatch(verdict.reasons[0], /0001\|init_schema/, 'matching pairs are never named as drift');
});

test('MISMATCH: applied pairs with no file on this head (renumbered away) are named too', () => {
  const files = filePairs(fixtureDir());
  const verdict = compare(['0001|init_schema', '2958|hr_officer_marks_left', '2959|project_orders_read', '2960|outbox_setup_refusal_terminal'], files);
  assert.equal(verdict.drift, true);
  assert.match(verdict.reasons[0], /on this head/);
  assert.match(verdict.reasons[0], /2958\|hr_officer_marks_left/);
});

test('MISMATCH both directions at once reports both lists', () => {
  const files = filePairs(fixtureDir());
  const verdict = compare(['0001|init_schema', '1000_gone.sql'], files);
  assert.equal(verdict.drift, true);
  assert.equal(verdict.reasons.length, 2);
});

test('a migration file the CLI would not run is drift, never silently dropped', () => {
  const dir = fixtureDir();
  fs.writeFileSync(path.join(dir, 'readme.sql'), 'select 1;\n');
  const verdict = compare(['0001|init_schema', '2959|project_orders_read', '2960|outbox_setup_refusal_terminal'], filePairs(dir));
  assert.equal(verdict.drift, true);
  assert.match(verdict.reasons.join('\n'), /readme\.sql/);
});

test('a long drift names the first pairs and the total, not a thousand lines', () => {
  const files = Array.from({ length: 30 }, (_, i) => ({ name: `${3000 + i}_later.sql`, pair: `${3000 + i}|later` }));
  const verdict = compare(['0001|init_schema'], files);
  assert.equal(verdict.drift, true);
  const lines = verdict.reasons.join('\n').split('\n');
  assert.equal(lines.length, 2, 'one reason line per direction');
  assert.match(lines[0], /not applied in the DB \(30\)/);
  assert.match(lines[0], /3000\|later/, 'the first pairs are shown');
  assert.match(lines[0], /… and 18 more/, 'the tail is summarized, not enumerated');
  assert.doesNotMatch(lines[0], /3029\|later/);
});

test('CLI: match prints "match" (the fast-path verdict the shell compares), drift prints the reason', () => {
  const dir = fixtureDir();
  const match = spawnSync(process.execPath, [CLI_PATH, dir], {
    input: '0001|init_schema\n2959|project_orders_read\n2960|outbox_setup_refusal_terminal\n', encoding: 'utf8',
  });
  assert.equal(match.status, 0);
  assert.equal(match.stdout.trim(), 'match');

  const drift = spawnSync(process.execPath, [CLI_PATH, dir], {
    input: '0001|init_schema\n2959|project_orders_read\n', encoding: 'utf8',
  });
  assert.equal(drift.status, 0, 'drift is a verdict on stdout, not a tool failure — exit 2 is reserved for could-not-run');
  assert.match(drift.stdout, /not applied in the DB.*2960\|outbox_setup_refusal_terminal/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI: an empty DB answer against a migrated head is drift (fresh stack, down stack)', () => {
  const dir = fixtureDir();
  const out = spawnSync(process.execPath, [CLI_PATH, dir], { input: '\n', encoding: 'utf8' });
  assert.equal(out.status, 0);
  assert.match(out.stdout, /not applied in the DB/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI: unreadable migrations directory exits 2 so the shell can refuse instead of guessing', () => {
  const out = spawnSync(process.execPath, [CLI_PATH, path.join(os.tmpdir(), `migration-drift-missing-${process.pid}`)], {
    input: '0001|init_schema\n', encoding: 'utf8',
  });
  assert.equal(out.status, 2);
  assert.match(out.stderr, /not a migrations directory/);
});

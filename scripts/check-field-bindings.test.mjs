/** Tests for scripts/check-field-bindings.mjs (#3573). Run: node --test scripts/check-field-bindings.test.mjs */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { addedPackages, importedPackages, loadMeanings, makeReader, run, selfTest } from './check-field-bindings.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FX = 'scripts/field-bindings-fixtures';
const meanings = () => loadMeanings(join(HERE, 'field-bindings-fixtures/declared-meanings.json'));
const scan = (...names) => run({ meanings: meanings(), files: names.map((n) => `${FX}/${n}`) });
const cli = (args) => spawnSync('node', [join(HERE, 'check-field-bindings.mjs'), '--meanings', join(HERE, 'field-bindings-fixtures/declared-meanings.json'), ...args], { cwd: join(HERE, '..'), encoding: 'utf8' });

test('every fixture produces the recorded status and rule', () => assert.deepEqual(selfTest(), []));

test('typed internal codes, free currency, a stored label and a wrong source fail with their own rule', () => {
  const rules = (n) => scan(n).records.filter((r) => r.status === 'invalid').map((r) => r.rule);
  assert.deepEqual(rules('typed-code.tsx').sort(), ['typed-internal-code', 'typed-internal-code', 'typed-internal-code', 'typed-internal-code']);
  assert.deepEqual(rules('free-currency.tsx'), ['free-currency']);
  assert.deepEqual(rules('label-as-id.tsx'), ['label-saved-as-id', 'label-saved-as-id']);
  assert.deepEqual(rules('wrong-source.tsx'), ['wrong-source']);
  assert.deepEqual(rules('declared.tsx').sort(), ['wrong-currency', 'wrong-source']);
});

test('a note, a client reference, a fixed status, an amount with a currency label and a read-only currency pass', () => {
  const res = scan('legit.tsx');
  assert.equal(res.counts.invalid, 0);
  assert.equal(res.counts.advisory, 0);
  assert.equal(res.counts.unknown, 0);
  assert.ok(res.records.some((r) => r.rule === 'readonly-currency'));
});

test('indirect growing lists are found through an alias, a wrapper, generated controls and a configured filter', () => {
  const res = scan('indirect.tsx', 'WorkItemSelect.tsx');
  const adv = res.records.filter((r) => r.rule === 'growing-native-select');
  assert.ok(adv.some((r) => r.via.includes('alias:Pick')));
  assert.ok(adv.some((r) => r.via.includes('wrapper:WorkItemSelect')));
  assert.ok(adv.some((r) => r.via.includes('generated')));
  assert.ok(adv.some((r) => r.via.includes('config')));
  assert.equal(res.counts.invalid, 0);
});

test('an unresolved binding stays unknown and is never read as valid', () => {
  const res = scan('indirect.tsx');
  const open = res.records.filter((r) => r.status === 'unknown');
  assert.ok(open.some((r) => r.reason.includes('passed-in-by-caller')));
  assert.ok(open.length >= 2);
});

test('a name such as from, to or picked decides nothing: the options and the stored value do', () => {
  const res = scan('label-as-id.tsx', 'indirect.tsx');
  assert.ok(res.records.some((r) => r.keys.includes('to') && r.entity === 'warehouse' && r.status === 'invalid'));
  assert.ok(res.records.some((r) => r.keys.includes('picked') && r.entity === 'project' && r.status === 'advisory'));
});

test('a change to a shared wrapper names its consumers and the exact binding records that depend on it', () => {
  const res = run({ meanings: meanings(), changed: [`${FX}/WorkItemSelect.tsx`], roots: [FX] });
  assert.equal(res.mode, 'incremental');
  assert.ok(res.affected.some((a) => a.file === `${FX}/indirect.tsx` && a.reason === 'consumer-of-changed'));
  assert.ok(res.affectedRecords.includes(`${FX}/indirect.tsx:17`));
  assert.ok(res.affectedRecords.includes(`${FX}/WorkItemSelect.tsx:6`));
  assert.ok(!res.affected.some((a) => a.file === `${FX}/legit.tsx`));
  assert.match(res.revision, /^[0-9a-f]{40}$/);
  assert.ok(res.records.every((r) => r.dependsOn.length > 0));
});

test('an import a change adds is reported by package', () => {
  assert.deepEqual([...importedPackages("import x from 'react';\nimport { y } from '@scope/pkg/deep';\nimport z from './local';")].sort(), ['@scope/pkg', 'react']);
  assert.deepEqual(addedPackages("import a from 'react';", "import a from 'react';\nimport b from 'heavy-chart-lib';"), ['heavy-chart-lib']);
  assert.deepEqual(addedPackages("import a from 'react';", "import a from 'react';"), []);
});

test('the command exits 1 for a definite fault, 0 for legitimate and ambiguous uses, and 1 for an ambiguous use only with --strict', () => {
  assert.equal(cli(['--files', `${FX}/typed-code.tsx`, '--quiet']).status, 1);
  assert.equal(cli(['--files', `${FX}/legit.tsx`, '--quiet']).status, 0);
  assert.equal(cli(['--files', `${FX}/indirect.tsx`, '--quiet']).status, 0);
  assert.equal(cli(['--files', `${FX}/indirect.tsx`, '--quiet', '--strict']).status, 1);
  assert.equal(cli(['--files', `${FX}/typed-code.tsx`, '--quiet', '--no-fail']).status, 0);
});

test('a reference commit is scanned in place through git, not merged', () => {
  const rev = 'e418b5ede';
  const probe = spawnSync('git', ['cat-file', '-t', rev], { cwd: join(HERE, '..'), encoding: 'utf8' });
  if (probe.status !== 0) return; // the reference commit is not in this clone
  const res = run({ reader: makeReader(rev), files: ['pmo-portal/pages/MaterialRequestNew.tsx'] });
  assert.ok(res.records.some((r) => r.part === 'MaterialItemCombobox' && r.status === 'ok'));
});

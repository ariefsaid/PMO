// Static contract checks for migration 3039: canonical signatures and arity, rollback guards,
// isolation fixture and assistant schema facts. No database is touched.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import { parseFunctions, signatureOf, normaliseSignatureEntry } from './check-migration-registers.mjs';
import { unionDenominatorFragments } from './check-isolation-denominator.mjs';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const up = read('supabase/migrations/3039_work_order_cost_categories.sql');
const down = read('supabase/migrations/rollback/3039_work_order_cost_categories_down.sql');
const fixtures = read('scripts/isolation-fixtures.sql');
const canonicalSignatures = [
  'rename_work_order_cost_category_if_current(uuid,timestamp with time zone,text)',
  'set_work_order_cost_category_archived_if_current(uuid,timestamp with time zone,boolean)',
];

test('3039 RPC signatures use the supported SQL spelling, keep three arguments and match the denominator', () => {
  const { definitions } = parseFunctions(up);
  const byName = new Map(definitions.map((fn) => [fn.name, fn]));
  for (const [name, args] of [
    ['rename_work_order_cost_category_if_current', 3],
    ['set_work_order_cost_category_archived_if_current', 3],
  ]) {
    const fn = byName.get(name);
    assert.ok(fn, `${name} is defined`);
    assert.equal(fn.args, name === 'rename_work_order_cost_category_if_current'
      ? 'uuid,timestamp with time zone,text'
      : 'uuid,timestamp with time zone,boolean');
    assert.equal(fn.args.split(',').filter(Boolean).length, args);
    assert.match(up, new RegExp(`create function public\\.${name}\\([\\s\\S]*?p_expected_updated_at timestamp with time zone`));
    const sqlArgs = fn.args.split(',').map((arg) => arg.trim().replace(/ /g, '\\s+')).join(',\\s*');
    assert.match(up, new RegExp(`revoke all on function public\\.${name}\\(${sqlArgs}\\) from public, anon;`));
    assert.match(up, new RegExp(`grant execute on function public\\.${name}\\(${sqlArgs}\\) to authenticated;`));
  }
  const denominator = unionDenominatorFragments();
  for (const signature of canonicalSignatures) {
    assert.ok(denominator.definer_functions.includes(signature), `denominator carries ${signature}`);
    const fn = byName.get(signature.split('(')[0]);
    assert.equal(normaliseSignatureEntry(signature), signatureOf(fn), `${signature} matches migration identity`);
  }
  assert.ok(!denominator.definer_functions.some((entry) =>
    /^(rename|set)_work_order_cost_category.*\(uuid,text,timestamp with time zone/.test(entry)),
  'the stale four-argument shape is absent');
});

test('3039 rollback gates retirement, preserves populated history and checks unchanged bodies and dependencies first', () => {
  assert.match(down, /current_setting\('app\.allow_3039_rollback', true\) is distinct from 'yes'/);
  assert.match(down, /work_order_cost_categories has rows/);
  const bodyMd5 = new Map();
  for (const match of up.matchAll(/create function public\.([a-z_][a-z0-9_]*)[\s\S]*?\bas \$\$([\s\S]*?)\$\$;/gi)) {
    bodyMd5.set(match[1], createHash('md5').update(match[2]).digest('hex'));
  }
  assert.equal(bodyMd5.size, 4, 'all four 3039 functions have a pinned body');
  for (const [name, md5] of bodyMd5) {
    assert.match(down, new RegExp(`'${md5}'`), `rollback pins the ${name} body digest`);
  }
  assert.match(down, /to_regprocedure\(v\.signature\)/);
  const dependencyIndex = down.search(/pg_depend/);
  const firstDrop = down.search(/\bdrop\s+(?:function|table)\s+(?:if\s+exists\s+)?public\./i);
  assert.ok(dependencyIndex >= 0, 'rollback prefights dependencies');
  assert.ok(firstDrop > dependencyIndex, 'dependency preflight runs before the first drop');
  assert.doesNotMatch(down, /\bdrop\s+(?:function|table)\b[^;]*\bcascade\b/i);
});

test('3039 registers its isolation fixture row and denominator table expectations', () => {
  const table = unionDenominatorFragments().tables.find((entry) => entry.table === 'work_order_cost_categories');
  assert.deepEqual(table, {
    table: 'work_order_cost_categories', has_org: true, pk: 'id', columns: '*',
    b_read: 'own-org-only', by_id: 'applicable',
  });
  assert.match(fixtures, /insert into public\.work_order_cost_categories \(id, org_id, code, name\)[\s\S]*?'a6120000-0000-4000-8000-00000000036a'[\s\S]*?'a6120000-0000-4000-8000-00000000000a'/);
});

test('3039 assistant schema facts and classification are present and exact', () => {
  const facts = JSON.parse(read('supabase/functions/agent-chat/catalog/db-facts.generated.json'));
  const table = facts.tables.find((entry) => entry.name === 'work_order_cost_categories');
  assert.ok(table, 'table is in assistant db facts');
  assert.equal(table.kind, 'r');
  assert.deepEqual(table.primaryKey, ['id']);
  assert.deepEqual(table.columns.map((column) => [column.name, column.udt_name, column.ordinal, column.select]), [
    ['id', 'uuid', 1, true],
    ['org_id', 'uuid', 2, true],
    ['code', 'text', 3, true],
    ['name', 'text', 4, true],
    ['archived_at', 'timestamptz', 5, true],
    ['created_at', 'timestamptz', 6, true],
    ['updated_at', 'timestamptz', 7, true],
  ]);
  const functions = new Map(facts.functions
    .filter((entry) => ['create_work_order_cost_category', 'rename_work_order_cost_category_if_current',
      'set_work_order_cost_category_archived_if_current'].includes(entry.name))
    .map((entry) => [entry.name, entry]));
  assert.deepEqual(functions.get('create_work_order_cost_category'), {
    schema: 'public', name: 'create_work_order_cost_category', arguments: 'p_code text, p_name text',
    argumentNames: ['p_code', 'p_name'], execute: true,
  });
  assert.deepEqual(functions.get('rename_work_order_cost_category_if_current'), {
    schema: 'public', name: 'rename_work_order_cost_category_if_current',
    arguments: 'p_id uuid, p_expected_updated_at timestamp with time zone, p_name text',
    argumentNames: ['p_id', 'p_expected_updated_at', 'p_name'], execute: true,
  });
  assert.deepEqual(functions.get('set_work_order_cost_category_archived_if_current'), {
    schema: 'public', name: 'set_work_order_cost_category_archived_if_current',
    arguments: 'p_id uuid, p_expected_updated_at timestamp with time zone, p_archived boolean',
    argumentNames: ['p_id', 'p_expected_updated_at', 'p_archived'], execute: true,
  });
  const skipFiles = fs.readdirSync(new URL('../supabase/functions/agent-chat/catalog.d/', import.meta.url))
    .filter((file) => file.startsWith('skip.') && file.endsWith('.json'));
  const skips = skipFiles.flatMap((file) => JSON.parse(read(`supabase/functions/agent-chat/catalog.d/${file}`)).skips ?? []);
  assert.ok(skips.some((entry) => entry.table === 'work_order_cost_categories' && entry.reason === 'config'));
});

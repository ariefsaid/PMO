// Unit tests for the statement splitter behind check-migration-registers' parsers (#1129).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { topLevelStatements, parseLaAllow, LA_SWEEP_REL, parseFunctions, parseGrants, signatureOf, normaliseSignatureEntry } from './check-migration-registers.mjs';

test('a ; inside a single-quoted value does not split the statement', () => {
  const sql = "insert into la_fn_allow values ('a_fn', 'helper', 'reads x; then y'), ('b_fn', 'trigger', 'it''s; fine');";
  assert.equal(topLevelStatements(sql).filter((s) => s.trim()).length, 1);
  assert.deepEqual([...parseLaAllow(sql)].sort(), ['a_fn', 'b_fn']);
});

test('a ; inside a dollar-quoted body does not split, and the body is blanked', () => {
  const sql = "create function f() returns int as $b$ select 1; select 2; $b$ language sql; select 'x;y';";
  const parts = topLevelStatements(sql).filter((s) => s.trim());
  assert.equal(parts.length, 2);
  assert.ok(!parts[0].includes('select 1'));
  assert.ok(parts[1].includes("'x;y'"));
});

test('a ; in a comment and top-level ; still split as before', () => {
  const parts = topLevelStatements("select 1; -- not; a split\nselect 2;").filter((s) => s.trim());
  assert.equal(parts.length, 2);
});

test('parseLaAllow returns every row of the real 2711 allowlist', () => {
  const sql = fs.readFileSync(new URL(`../${LA_SWEEP_REL}`, import.meta.url), 'utf8');
  const rows = [...sql.matchAll(/^\s*\('([a-z_0-9]+)',\s*'(?:field_path|helper|trigger)'/gm)].map((m) => m[1]);
  const allow = parseLaAllow(sql);
  assert.ok(rows.length > 100);
  assert.deepEqual(rows.filter((r) => !allow.has(r)), []);
  assert.equal(allow.size, new Set(rows).size);
  assert.ok(allow.has('actor_shown_prices'));
});


test('timestamptz aliases and whitespace normalise identically for function and denominator signatures', () => {
  const canonical = 'rename_work_order_cost_category_if_current(uuid,timestamp with time zone,text)';
  const aliasEntry = 'public.rename_work_order_cost_category_if_current(uuid, timestamptz, text)';
  const sql = (type) => `create function public.rename_work_order_cost_category_if_current(
    p_id uuid, p_expected_updated_at ${type}, p_name text
  ) returns void language plpgsql security definer set search_path = public, pg_temp as $$ begin null; end $$;`;
  const fromAlias = parseFunctions(sql('timestamptz')).definitions[0];
  const fromSql = parseFunctions(sql('timestamp with time zone')).definitions[0];
  assert.equal(signatureOf(fromAlias), normaliseSignatureEntry(canonical));
  assert.equal(signatureOf(fromSql), normaliseSignatureEntry(canonical));
  assert.equal(normaliseSignatureEntry(aliasEntry), normaliseSignatureEntry(canonical));
  assert.notEqual(
    normaliseSignatureEntry('rename_work_order_cost_category_if_current(uuid,text,timestamp with time zone,text)'),
    normaliseSignatureEntry(canonical),
  );
  const grants = parseGrants('grant execute on function public.rename_work_order_cost_category_if_current(uuid, timestamp with time zone, text) to authenticated;');
  assert.equal(grants[0].args, signatureOf(fromSql).slice('rename_work_order_cost_category_if_current'.length + 1, -1));
});

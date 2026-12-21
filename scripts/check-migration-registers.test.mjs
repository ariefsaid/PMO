// Unit tests for the statement splitter behind check-migration-registers' parsers (#1129).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { topLevelStatements, parseLaAllow, LA_SWEEP_REL } from './check-migration-registers.mjs';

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

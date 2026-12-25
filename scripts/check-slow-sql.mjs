#!/usr/bin/env node
/**
 * Guard: a new migration does not ask who the caller is once per row (#3733).
 * `where t.org_id = public.auth_org_id()` runs the function for every row the filter tests.
 * `where t.org_id = (select public.auth_org_id())` runs it once for the statement.
 * Migrations up to LAST_OLD are not read: the wrapped form reaches them when they are next rewritten.
 * ponytail: text match, not a SQL parser. It also stops a harmless `if x = auth.uid()`; wrap that too, or use a variable.
 * Run: node scripts/check-slow-sql.mjs [--self-test]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../supabase/migrations/', import.meta.url));
const LAST_OLD = 3076;
const CALL = String.raw`(?:public\.)?auth_org_id\(\)|auth\.uid\(\)|(?:public\.)?auth_role\(\)`;
const BARE = new RegExp(String.raw`(?:(?<![:=<>!])=|<>|is\s+(?:not\s+)?distinct\s+from)\s*(?:${CALL})|(?<!select\s+)(?:${CALL})(?:::\w+)?\s*(?:=(?!>)|<>)`, 'i');

export function findBare(sql) {
  const text = sql.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/--[^\n]*/g, '');
  return text.split('\n').flatMap((line, i) => (BARE.test(line) ? [i + 1] : []));
}

if (process.argv.includes('--self-test')) {
  const cases = [
    ['where p.org_id = public.auth_org_id()', 1], ['and p.manager_id=auth.uid()', 1], ['where auth_org_id() = p.org_id', 1],
    ['where p.org_id = (select public.auth_org_id())', 0], ['v_org uuid := public.auth_org_id();', 0],
    ['-- where p.org_id = auth_org_id()', 0], ['foo(p_user => auth.uid())', 0], ['select public.auth_org_id() as id', 0],
  ];
  for (const [sql, want] of cases) if (findBare(sql).length !== want) { console.error(`check-slow-sql self-test failed: ${sql}`); process.exit(1); }
  console.log('check-slow-sql self-test OK');
} else {
  const found = readdirSync(DIR).filter((f) => f.endsWith('.sql') && Number.parseInt(f, 10) > LAST_OLD)
    .flatMap((f) => findBare(readFileSync(DIR + f, 'utf8')).map((n) => `supabase/migrations/${f}:${n}`));
  for (const at of found) console.error(`✗ ${at} asks for the caller once per row. Write (select public.auth_org_id()), or the same around auth.uid() or auth_role().`);
  if (found.length) process.exit(1);
  console.log('check-slow-sql OK');
}

#!/usr/bin/env node
/**
 * Guard: no NEW update or delete that does not check whether a row changed (#3799, REQ-07).
 *
 * PostgREST answers HTTP 200 with no error when row-level security or a filter leaves 0 rows. A save that only reads
 * `error` then reports success for a write that never happened (see `assertWriteLanded` in `pmo-portal/src/lib/appError.ts`).
 * A write is checked when it asks for the rows it touched (`.select(`) and its result is tested: `assertWriteLanded` /
 * `assertSaved`, `.length`, `.single()` / `.maybeSingle()`, or `{ count: 'exact' }` on the write.
 *
 * Files: `pmo-portal/src/lib/**`, without tests. Offenders (key = `file :: table #n`): a `.from(table)` chain with `.update(` or
 * `.delete(` whose window has no landing check. The WINDOW runs from the call to the next `.from(` / `.rpc(` or top-level `}` /
 * `export`, so `let q = …update(…); q = q.eq(…); const { data } = await q.select('id'); assertWriteLanded(data)` counts.
 *
 * Known ceilings:
 *   - `supabase/functions/**` is NOT scanned. Those writes run with the service key: row-level security cannot hide a row from
 *     them, so a 0-row result there means the filter matched nothing, which each caller already treats as its own case.
 *   - A check anywhere in the window counts, so a multi-write function can mask one write.
 *   - `Map.delete` / `Set.delete` are not matched: only chains that start at `.from(` or at a helper named `table()` / `table`.
 *
 * Every offender that is safe for another reason is in ALLOWLIST with that reason. A NEW offender fails; a STALE entry
 * (no longer an offender) fails too.
 *
 * Run: node scripts/check-landed-writes.mjs [--self-test]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['pmo-portal/src/lib'];
const WRITE = /\.(update|delete)\(/;
const SELECTS = /\.select\(/;
/** `{ count: 'exact' }` on the write asks for the number of rows it changed. */
const COUNTED = /count:\s*['"]exact['"]/;
const CHECK = /assertWriteLanded|assertSaved|\.length\b|\.single\(\)|\.maybeSingle\(\)/;

/** Statement text from `start` to the `;` at depth 0 (or EOF). */
function statementFrom(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { depth--; if (depth < 0) return src.slice(start, i); }
    else if (c === ';' && depth === 0) return src.slice(start, i);
  }
  return src.slice(start);
}

/** Offender keys for one source text. */
export function findOffenders(file, src) {
  const seen = {};
  const out = [];
  src = src.replace(/^\s*(\*|\/\*|\/\/).*$/gm, ''); // a write in a comment is not a write
  for (const m of src.matchAll(/\.from\(\s*((?:[^()]|\([^()]*\))*)\)|\b(table)(?:\(\))?(?=\s*\.(?:update|delete)\()/g)) {
    const stmt = statementFrom(src, m.index);
    if (!WRITE.test(stmt)) continue;
    const rest = src.slice(m.index + 1);
    const win = stmt + rest.slice(stmt.length - 1).split(/\.from\(|\.rpc\(|\n\}|\nexport /)[0];
    if ((SELECTS.test(win) && CHECK.test(win)) || COUNTED.test(win)) continue;
    const arg = m[1] ?? m[2];
    const literal = /^(['"`])([^'"`]+)\1$/.exec(arg.trim());
    const table = literal ? literal[2] : arg.replace(/\s+as\s.*$/, '').replace(/\s+/g, ' ');
    const k = `${file} :: ${table}`;
    seen[k] = (seen[k] ?? 0) + 1;
    out.push(`${k} #${seen[k]}`);
  }
  return out;
}

function listFiles(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = resolve(dir, n);
    if (statSync(p).isDirectory()) { if (!['__tests__', 'testing', 'node_modules'].includes(n)) out.push(...listFiles(p)); }
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.|\.d\.ts$|harness|fixture/i.test(n)) out.push(p);
  }
  return out;
}

/** Returns { fresh, stale } given offender keys and the allowlist keys. */
export function compare(offenders, allowKeys) {
  const allow = new Set(allowKeys);
  const found = new Set(offenders);
  return { fresh: offenders.filter((k) => !allow.has(k)), stale: [...allow].filter((k) => !found.has(k)) };
}

/** key -> one-line reason. */
const ALLOWLIST = {
  'pmo-portal/src/lib/adapterSeam/erpnext/ledgerMirrorFeed.ts :: external_sync_watermarks #1': 'service key: the delete clears a repair marker, and a marker that is already gone is the goal state',
  'pmo-portal/src/lib/db/orgRoleNames.ts :: org_role_names #1': 'idempotent reset on an Admin screen: resetting a name that is already the default is the goal state',
  'pmo-portal/src/lib/db/orgTerminology.ts :: org_terminology #1': 'idempotent reset on an Admin screen: resetting a word that is already the default is the goal state',
};

function selfTest() {
  const fails = [];
  const found = (src) => findOffenders('x.ts', src).join();
  const cases = [
    ['an update that reads only the error', "const { error } = await supabase.from('things').update({ a: 1 }).eq('id', id);", 'x.ts :: things #1'],
    ['a delete that reads only the error', "const { error } = await supabase.from('things').delete().eq('id', id);", 'x.ts :: things #1'],
    ['an update with a returned id that is not tested', "const { error } = await supabase.from('things').update({ a: 1 }).eq('id', id).select('id');", 'x.ts :: things #1'],
    ['an update checked by assertWriteLanded', "const { data, error } = await supabase.from('things').update({ a: 1 }).eq('id', id).select('id');\n  assertWriteLanded(data, 'x');", ''],
    ['an update checked by assertSaved', "const { data } = await supabase.from('things').delete().eq('id', id).select('id');\n  assertSaved(data);", ''],
    ['an update checked by length', "const { data } = await supabase.from('things').update({ a: 1 }).eq('id', id).select('id');\n  if (data?.length !== 1) throw new Error('x');", ''],
    ['an update checked by single', "const { data } = await supabase.from('things').update({ a: 1 }).eq('id', id).select('id').single();", ''],
    ['an update built in steps', "let q = supabase.from('things').update(v).eq('id', id);\n  q = q.is('x', null);\n  const { data } = await q.select('id');\n  assertWriteLanded(data, 'x');", ''],
    ['an update that counts the rows it changed', "const { count } = await table.update(v, { count: 'exact' }).eq('id', id);", ''],
    ['an insert', "await supabase.from('things').insert({ a: 1 });", ''],
    ['an unchecked write through a table helper', "const { error } = await table().update(fields).eq('id', id);", 'x.ts :: table #1'],
    ['a checked write through a table helper', "const { data } = await table().update(fields).eq('id', id).select('id');\n  assertSaved(data);", ''],
    ['a Set delete', 'seen.delete(id);', ''],
    ['a write in a comment', "// supabase.from('things').delete().eq('id', id);", ''],
    ['two updates, the second unchecked', "const a = await supabase.from('things').update(v).eq('id', 1).select('id');\n  assertWriteLanded(a.data, 'x');\n}\nexport async function g() {\n  await supabase.from('things').update(v).eq('id', 2);", 'x.ts :: things #1'],
  ];
  for (const [name, src, want] of cases) if (found(src) !== want) fails.push(`${name}: got "${found(src)}", want "${want}"`);
  const o = ['a #1'];
  if (compare(o, []).fresh.length !== 1) fails.push('new offender not reported');
  if (compare([], ['gone #1']).stale.length !== 1) fails.push('stale entry not reported');
  if (compare(o, o).fresh.length + compare(o, o).stale.length) fails.push('matched allowlist flagged');
  if (fails.length) { console.error('check-landed-writes self-test FAILED:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('check-landed-writes self-test OK');
}

if (process.argv.includes('--self-test')) selfTest();
else {
  const offenders = [];
  for (const d of DIRS) for (const f of listFiles(resolve(REPO, d))) {
    offenders.push(...findOffenders(relative(REPO, f).split('\\').join('/'), readFileSync(f, 'utf8')));
  }
  const { fresh, stale } = compare(offenders, Object.keys(ALLOWLIST));
  if (fresh.length || stale.length) {
    for (const k of fresh) console.error(`NEW unchecked write: ${k}\n  Add .select('id') and assertSaved(data) (pmo-portal/src/lib/appError.ts), or allowlist it here with the reason.`);
    for (const k of stale) console.error(`STALE allowlist entry (no longer an offender): ${k}`);
    process.exit(1);
  }
  console.log(`landed writes: ${offenders.length} unchecked write(s), all allowlisted with a reason`);
}

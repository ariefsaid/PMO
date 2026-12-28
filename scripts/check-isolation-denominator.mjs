#!/usr/bin/env node
/**
 * check-isolation-denominator — standing enumeration guard for the cross-org isolation probe (#612 item 1).
 *
 * `scripts/isolation-probe.sh` (#490) is the adversarial cross-org proof that runs against the hosted
 * project after every prod push. Its DENOMINATOR — which tables, SECURITY DEFINER functions, edge
 * functions and storage buckets it probes — used to be built ad hoc at run time, so a new `org_id`
 * table, definer function, edge function or bucket silently grew the attack surface while the
 * probe's "0 leaks" reported on a shrinking share of it.
 *
 * This guard makes the denominator a checked-in, self-cleaning contract
 * (`scripts/isolation-probe-denominator.json`) and fails the build in BOTH directions:
 *   • an actual table/definer/edge-function/bucket absent from the manifest is an UNLISTED surface;
 *   • a manifest entry absent from the real surface is STALE (the `check-e2e-skips.mjs` rule: a stale
 *     allowlist entry is itself a defect).
 *
 * Run with `--self-test` to prove it can redden on both, and that probe A-row ids must match each
 * table's real primary-key type (#2636). Same shape as check-e2e-skips.mjs.
 *
 * Usage:  node scripts/check-isolation-denominator.mjs
 *         node scripts/check-isolation-denominator.mjs --self-test
 *         node scripts/check-isolation-denominator.mjs --denominator <path>   (self-test internal; a fragment dir or one file)
 *         node scripts/check-isolation-denominator.mjs --emit <outfile>       (union of the fragments as one JSON, for the shell probes)
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// #2589: the manifest is a DIRECTORY of fragments (one JSON file per feature, same shape as the old
// single file, any subset of categories). Parallel PRs add separate files, so they never conflict.
// Readers always see the union; a duplicate entry across fragments is a hard failure.
export const DENOMINATOR_PATH = path.join(ROOT, 'scripts', 'isolation-probe-denominator.d');
export const FUNCTIONS_ROOT = path.join(ROOT, 'supabase', 'functions');
const DEFAULT_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

// ⚑ Non-shell-interpolated psql: bare `psql` on PATH (CI), `-v ON_ERROR_STOP=1` so a query error
// fails closed rather than emitting a partial catalog that compares "clean".
const TABLES_SQL = `
  SELECT json_build_object(
    'table', c.relname,
    'has_org', EXISTS (
      SELECT 1 FROM pg_attribute a
      WHERE a.attrelid = c.oid AND a.attname = 'org_id'
        AND a.attnum > 0 AND NOT a.attisdropped
    ),
    'pk', (
      SELECT a.attname
      FROM pg_index i
      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = c.oid AND i.indisprimary
      ORDER BY a.attnum
      LIMIT 1
    )
  )::text
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  ORDER BY c.relname;`;

const DEFINERS_SQL = `
  SELECT p.oid::regprocedure::text
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND p.prorettype <> 'trigger'::regtype
  ORDER BY p.oid::regprocedure::text;`;

const BUCKETS_SQL = `SELECT id FROM storage.buckets ORDER BY id;`;

// ⚑ Composite (multi-column) primary keys are kept, not rejected: the plan's own `pk` subquery uses
// `ORDER BY a.attnum LIMIT 1`, which yields the first key column, and that is exactly how the probe
// targets those tables today (they are in the 83-table denominator). The issue requires every public
// table enumerated, so a composite key is a valid single-column `pk`, not a blocker.

const CATEGORIES = ['tables', 'definer_functions', 'edge_functions', 'buckets', 'rpcs'];

function parseLines(out) {
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}

/**
 * One-line, paste-ready rendering of a single denominator entry, in the EXACT form the manifest
 * stores it — so an `add to <category>` / `remove from <category>` line is a valid manifest line.
 * Tables render as the `{table, has_org, pk}` object; every other category is a JSON-encoded string.
 * Table expectations render with their catalog tuple so regeneration preserves reviewed metadata.
 */
export function formatEntry(category, entry) {
  if (category === 'tables') {
    const base = { table: entry.table, has_org: entry.has_org, pk: entry.pk };
    for (const key of ['columns', 'b_read', 'by_id']) if (entry[key] != null) base[key] = entry[key];
    return JSON.stringify(base);
  }
  return JSON.stringify(entry);
}

function canonicalTable(t) {
  return `${t.table}\u0000${t.has_org}\u0000${t.pk}`;
}

/** Whether a same-named table tuple in `other` carries the same has_org/pk classification. */
function tupleOf(list, table) {
  return list.find((t) => t.table === table);
}

/**
 * Carry reviewed per-table probe metadata onto fresh catalog tuples. New tables remain incomplete
 * until their source-derived expectations are supplied; regeneration never invents them.
 */
export function preserveTableExpectations(actualTables, recordedTables) {
  return actualTables.map((t) => {
    const rec = recordedTables.find((r) => r.table === t.table);
    const metadata = {};
    for (const key of ['columns', 'b_read', 'by_id']) if (rec?.[key] != null) metadata[key] = rec[key];
    return { ...t, ...metadata };
  });
}

/**
 * Pure comparator — no fs, no psql, no disk. Returns structured findings:
 *   { kind: 'missing', category, entry, addLine }  (surfaces absent from the manifest)
 *   { kind: 'stale',   category, entry }           (manifest entries no longer real)
 */
export function compareDenominators(actual, recorded) {
  const findings = [];

  for (const category of ['definer_functions', 'edge_functions', 'buckets']) {
    const a = new Set(actual[category] ?? []);
    const r = new Set(recorded[category] ?? []);
    for (const entry of a) if (!r.has(entry)) findings.push({ kind: 'missing', category, entry, addLine: formatEntry(category, entry) });
    for (const entry of r) if (!a.has(entry)) findings.push({ kind: 'stale', category, entry });
  }

  for (const t of actual.tables) {
    // Missing unless the exact {table, has_org, pk} tuple is recorded. A same-named table whose
    // classification drifted is therefore reported as unlisted (this tuple) AND stale (the old one).
    const rec = tupleOf(recorded.tables, t.table);
    if (!rec || canonicalTable(rec) !== canonicalTable(t)) {
      findings.push({ kind: 'missing', category: 'tables', entry: t, addLine: formatEntry('tables', t) });
    }
  }
  for (const t of recorded.tables) {
    const act = tupleOf(actual.tables, t.table);
    if (!act || canonicalTable(act) !== canonicalTable(t)) {
      findings.push({ kind: 'stale', category: 'tables', entry: t });
    }
  }

  return findings;
}

/** Validate a parsed manifest object; returns it normalized. Throws on an invalid shape/duplicate. */
export function validateDenominator(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`invalid denominator: expected an object with ${CATEGORIES.join(', ')} arrays`);
  }
  for (const cat of CATEGORIES) {
    if (!Array.isArray(parsed[cat])) throw new Error(`invalid denominator: "${cat}" must be an array`);
  }
  // Enumeration plus explicit probe expectations; no unrecognized root key.
  const unexpected = Object.keys(parsed).filter((k) => !CATEGORIES.includes(k));
  if (unexpected.length) {
    throw new Error(`invalid denominator: unexpected root key(s) ${unexpected.join(', ')} — manifest holds only ${CATEGORIES.join(', ')}`);
  }
  const tableKeys = new Set();
  for (const t of parsed.tables) {
    if (!t || typeof t !== 'object' || typeof t.table !== 'string' || !t.table.trim()) {
      throw new Error('invalid denominator: each table needs a non-empty "table" string');
    }
    if (typeof t.has_org !== 'boolean') throw new Error(`invalid denominator: table ${t.table ?? '(unnamed)'} has_org must be a boolean`);
    if (typeof t.pk !== 'string' || !t.pk.trim()) throw new Error(`invalid denominator: table ${t.table} needs a non-empty "pk" string`);
    if (typeof t.columns !== 'string' || !/^(\*|[a-z_][a-z0-9_]*(,[a-z_][a-z0-9_]*)*)$/.test(t.columns)) {
      throw new Error(`invalid denominator: table ${t.table} columns must be an explicit SELECT list`);
    }
    if (!['own-org-only', 'parent-org-only', 'none', 'global-readable'].includes(t.b_read)) throw new Error(`invalid denominator: table ${t.table} b_read is required`);
    if (typeof t.by_id !== 'string' || !(t.by_id === 'applicable' || /^n\/a: \S.+/.test(t.by_id)) || (!t.has_org && t.by_id === 'applicable')) {
      throw new Error(`invalid denominator: table ${t.table} by_id must explain N/A for no-org tables`);
    }
    const key = t.table;
    if (tableKeys.has(key)) throw new Error(`invalid denominator: duplicate table tuple ${formatEntry('tables', t)}`);
    tableKeys.add(key);
  }
  for (const cat of ['definer_functions', 'edge_functions', 'buckets']) {
    const seen = new Set();
    for (const entry of parsed[cat]) {
      if (typeof entry !== 'string' || !entry.trim()) throw new Error(`invalid denominator: "${cat}" entries must be non-empty strings`);
      if (seen.has(entry)) throw new Error(`invalid denominator: duplicate ${cat} entry ${entry}`);
      seen.add(entry);
    }
  }
  const rpcNames = new Set();
  for (const r of parsed.rpcs) {
    if (!r || !/^[a-z_][a-z0-9_]*$/.test(r.name) || rpcNames.has(r.name)) throw new Error('invalid denominator: duplicate or invalid RPC name');
    rpcNames.add(r.name);
    if (!['inert', 'write', 'read'].includes(r.class)) throw new Error(`invalid denominator: RPC ${r.name} class is required`);
    if (!Array.isArray(r.expect_denial) || r.expect_denial.some(e => !e || ![400, 403, 500].includes(e.http) || !/^[A-Z0-9]{5}$/.test(e.sqlstate) || (e.sqlstate === '42501' ? e.http !== 403 : e.http !== (e.sqlstate === 'P0001' ? 400 : 500)))) {
      throw new Error(`invalid denominator: RPC ${r.name} expect_denial must declare SQLSTATE/HTTP pairs (never 401)`);
    }
    if (r.shape != null && !['empty-array', 'false', 'boolean', 'must-deny', 'null', 'own-org-no-foreign-ids'].includes(r.shape)) throw new Error(`invalid denominator: RPC ${r.name} shape is invalid`);
    if (!r.expect_denial.length && !r.shape) throw new Error(`invalid denominator: RPC ${r.name} expect_denial or shape is required`);
    if (!Array.isArray(r.source) || !r.source.length || r.source.some(s => !/^supabase\/migrations\/\d{4}_[a-z0-9_]+\.sql:[1-9][0-9]*$/.test(s))) throw new Error(`invalid denominator: RPC ${r.name} source citations are required`);
    const isDeclaredFunction = r.source.some(s => {
      const [file] = s.split(':');
      return fs.readFileSync(path.join(ROOT, file), 'utf8').includes(`function public.${r.name}(`);
    });
    if (!isDeclaredFunction) throw new Error(`invalid denominator: RPC ${r.name} source citations do not support its function definition`);
  }
  return parsed;
}

function validateExactRpcProbeCoverage(rpcs) {
  const script = fs.readFileSync(path.join(ROOT, 'scripts/isolation-probe.sh'), 'utf8');
  const probed = new Set([
    ...[...script.matchAll(/\$\(rpc ([a-z_][a-z0-9_]*)\b/g)].map(m => m[1]),
    ...[...script.matchAll(/"([a-z_][a-z0-9_]*):A_[A-Z_]+:p_[a-z_]+"/g)].map(m => m[1]),
  ]);
  const declared = new Set(rpcs.map(r => r.name));
  if (probed.size !== declared.size || [...probed].some(name => !declared.has(name))) {
    throw new Error('invalid denominator: RPC probe coverage must exactly match rpcs');
  }
}

/**
 * Union every `*.json` fragment in `dir` into one manifest object. Fragments are read in sorted file
 * order; each may carry any subset of CATEGORIES (a missing one is empty) and nothing else. A fragment
 * that is not valid JSON, not an object, or carries an unknown key fails. Cross-fragment duplicates
 * are NOT collapsed here: they survive into the union, where validateDenominator rejects them.
 */
export function unionDenominatorFragments(dir = DENOMINATOR_PATH) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  if (!files.length) throw new Error(`invalid denominator: no fragments in ${dir}`);
  const union = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
  for (const f of files) {
    let frag;
    try { frag = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (err) { throw new Error(`invalid denominator fragment ${f}: ${err.message}`, { cause: err }); }
    if (!frag || typeof frag !== 'object' || Array.isArray(frag)) throw new Error(`invalid denominator fragment ${f}: expected an object`);
    for (const k of Object.keys(frag)) {
      if (!CATEGORIES.includes(k)) throw new Error(`invalid denominator fragment ${f}: unexpected key ${k}`);
      if (!Array.isArray(frag[k])) throw new Error(`invalid denominator fragment ${f}: "${k}" must be an array`);
      union[k].push(...frag[k]);
    }
  }
  return union;
}

/** A path to a fragment directory or to a single manifest file (self-test internal). */
function loadRaw(p) {
  return fs.statSync(p).isDirectory() ? unionDenominatorFragments(p) : JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function readDenominator(filePath) {
  const raw = loadRaw(filePath);
  // Preserve the exact-coverage diagnostic for otherwise well-formed RPC name lists before
  // checking source citations. Invalid or duplicate names still go through the structural validator.
  if (Array.isArray(raw?.rpcs) && raw.rpcs.every((r, i, all) =>
    r && /^[a-z_][a-z0-9_]*$/.test(r.name) && all.findIndex(other => other?.name === r.name) === i
  )) validateExactRpcProbeCoverage(raw.rpcs);
  const parsed = validateDenominator(raw);
  for (const r of parsed.rpcs) {
    const cited = r.source.map(s => {
      const [file, line] = s.split(':');
      const text = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n')[Number(line) - 1];
      if (!text?.trim()) throw new Error(`invalid denominator: RPC ${r.name} source citation is stale`);
      return text;
    }).join('\n');
    for (const e of r.expect_denial) {
      if (!cited.includes(`'${e.sqlstate}'`) && !(e.sqlstate === '42501' && /revoke execute.*from public, anon, authenticated/.test(cited))) throw new Error(`invalid denominator: RPC ${r.name} source does not support ${e.sqlstate}`);
    }
  }
  return parsed;
}

// Tables whose primary key is an integer rather than a uuid (#2636). The probe's A-row id must
// match the table's REAL pk type: a positive integer for these, a uuid everywhere else. Keep in
// step with the denominator — stock_ledger (seq) and equipment_status_history (id), both bigint identities.
// Exported: fixture generators (and the probe driver) must derive id shapes from this map, not
// assume uuid.
export const INTEGER_PK_TABLES = new Set(['stock_ledger', 'equipment_status_history']);

export function validateProbeInputs(env = process.env) {
  const d = readDenominator(DENOMINATOR_PATH);
  if (Object.hasOwn(env, 'TABLES_JSON')) {
    let tables;
    try { tables = JSON.parse(fs.readFileSync(env.TABLES_JSON, 'utf8')); } catch { throw new Error('TABLES_JSON must name a readable, non-empty denominator override'); }
    const canonical = list => JSON.stringify(list.map(t => Object.fromEntries(Object.entries(t).sort())).sort((a, b) => a.table.localeCompare(b.table)));
    if (!Array.isArray(tables) || !tables.length || canonical(tables) !== canonical(d.tables)) throw new Error('TABLES_JSON must exactly match the checked-in denominator');
  }
  let rows;
  try { rows = JSON.parse(fs.readFileSync(env.A_ROWS_JSON, 'utf8')); } catch { throw new Error('A_ROWS_JSON must name a readable JSON row manifest'); }
  const seen = new Set();
  if (!Array.isArray(rows)) throw new Error('A_ROWS_JSON must contain an array');
  for (const row of rows) {
    const t = d.tables.find(t => t.table === row?.table);
    const idMatchesPk = INTEGER_PK_TABLES.has(t?.table)
      ? Number.isInteger(row?.id) && row.id > 0
      : /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row?.id);
    if (!t || t.by_id !== 'applicable' || row.pk !== t.pk || !idMatchesPk || seen.has(row.table)) throw new Error('A_ROWS_JSON must contain unique applicable {table,pk,id} records matching the denominator');
    seen.add(row.table);
  }
  return d;
}

/**
 * Read the live surface from the local catalog (psql) and the filesystem. Pure discovery — the
 * comparator stays separate so it is unit-tested without touching a database.
 */
export function readActualCatalog({
  databaseUrl = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
  functionsRoot = FUNCTIONS_ROOT,
  execFile = execFileSync,
} = {}) {
  const run = (sql) => execFile('psql', ['-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', databaseUrl, '-c', sql], { encoding: 'utf8' });

  const tables = parseLines(run(TABLES_SQL)).map((line) => {
    const raw = JSON.parse(line);
    return { table: String(raw.table), has_org: !!raw.has_org, pk: raw.pk == null ? null : String(raw.pk) };
  });

  const noPk = tables.filter((t) => !t.pk);
  if (noPk.length) {
    throw new Error(`table(s) have no primary key — make the probe's key strategy explicit: ${noPk.map((t) => t.table).join(', ')}`);
  }

  const definer_functions = parseLines(run(DEFINERS_SQL));
  const buckets = parseLines(run(BUCKETS_SQL));

  if (!fs.existsSync(functionsRoot)) throw new Error(`edge functions root not found: ${functionsRoot}`);
  // An edge function is a DEPLOYABLE unit: a directory with an `index.ts` entry point — the same
  // discovery rule `scripts/deno-typecheck-edge-fns.sh` and `supabase functions deploy` use. Support
  // directories under supabase/functions (`_shared`, Deno test harnesses like `tests/`) have no
  // entry point, are never deployed, and are not probe surface; counting them made the inventory
  // name a function that does not exist.
  const edge_functions = fs.readdirSync(functionsRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== '_shared')
    .filter((e) => fs.existsSync(path.join(functionsRoot, e.name, 'index.ts')))
    .map((e) => e.name)
    .sort();

  return { tables, definer_functions, edge_functions, buckets };
}

/** Render the denominator object with stable category order, sorted arrays, one entry per line. */
export function formatDenominator(d, cats = CATEGORIES) {
  const lines = ['{'];
  cats.forEach((cat, i) => {
    const entries = cat === 'tables'
      ? d[cat].map((t) => formatEntry('tables', t)).sort()
      : d[cat].map((e) => JSON.stringify(e)).sort();
    lines.push(`  "${cat}": [`);
    entries.forEach((e, j) => lines.push(`    ${e}${j < entries.length - 1 ? ',' : ''}`));
    const isLast = i === cats.length - 1;
    lines.push(`  ]${isLast ? '' : ','}`);
  });
  lines.push('}');
  return lines.join('\n');
}

/** Reads + compares a single denominator file against the live catalog. Returns exit code. */
export function runCli(denominatorPath) {
  let recorded;
  try {
    recorded = readDenominator(denominatorPath);
  } catch (err) {
    console.error(`✗ ${err.message}`);
    return 1;
  }
  let actual;
  try {
    actual = readActualCatalog({});
  } catch (err) {
    console.error(`✗ ${err.message}`);
    return 1;
  }
  const findings = compareDenominators(actual, recorded);
  if (findings.length) {
    for (const f of findings) {
      const tag = f.kind === 'missing' ? 'MISSING' : 'STALE';
      console.error(`✗ ${tag} ${f.category}: ${formatEntry(f.category, f.entry)}`);
      if (f.kind === 'missing') console.error(`    add to ${f.category}: ${f.addLine}`);
      else console.error(`    remove from ${f.category}: ${formatEntry(f.category, f.entry)}`);
    }
    return 1;
  }
  console.log(`PASS isolation denominator: tables=${actual.tables.length} definers=${actual.definer_functions.length} edge_functions=${actual.edge_functions.length} buckets=${actual.buckets.length}`);
  return 0;
}

/**
 * Redistribute a merged manifest across the existing fragments: each fragment keeps the entries that
 * are still in `merged` (stale ones drop out, table tuples refresh); surface the fragments did not
 * hold goes to `written.json`, so `--write` never rewrites one big file.
 */
function writeFragments(merged, dir = DENOMINATOR_PATH) {
  const key = (cat, e) => (cat === 'tables' ? e.table : cat === 'rpcs' ? e.name : e);
  const remaining = Object.fromEntries(CATEGORIES.map((c) => [c, new Map(merged[c].map((e) => [key(c, e), e]))]));
  const out = {};
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
    const frag = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const next = {};
    for (const cat of CATEGORIES) {
      if (!frag[cat]) continue;
      next[cat] = frag[cat].map((e) => key(cat, e)).filter((k) => remaining[cat].has(k)).map((k) => { const e = remaining[cat].get(k); remaining[cat].delete(k); return e; });
    }
    out[f] = next;
  }
  const extra = {};
  for (const cat of CATEGORIES) if (remaining[cat].size) extra[cat] = [...remaining[cat].values()];
  if (Object.keys(extra).length) out['written.json'] = extra;
  for (const [f, frag] of Object.entries(out)) {
    const cats = CATEGORIES.filter((c) => frag[c]?.length);
    if (!cats.length) { fs.rmSync(path.join(dir, f), { force: true }); continue; }
    fs.writeFileSync(path.join(dir, f), `${formatDenominator(Object.fromEntries(CATEGORIES.map((c) => [c, frag[c] ?? []])), cats)}\n`);
  }
}

function selfTest() {
  const child = (args) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { encoding: 'utf8' });

  // Control: the shipped manifest must pass the live catalog before we trust the mutations.
  const control = child([]);
  if (control.status !== 0) {
    throw new Error('self-test: shipped manifest does not pass the live catalog — fix the baseline before self-testing');
  }

  // Extract the exact diagnostic lines (the `✗ …` and `add to / remove from …` lines) a child CLI
  // printed, so the self-test ECHOES what it caught rather than only summarising it.
  const diagnosticsOf = (res) =>
    (res.stderr ?? '').split('\n').filter((l) => /^\s*[✗→]|add to |remove from /.test(l));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-denom-self-test-'));
  try {
    const base = unionDenominatorFragments(DENOMINATOR_PATH);

    // Defect 1 — MISSING: remove an existing table from a copy of the manifest. The live catalog
    // still has it, so the guard must report it as unlisted surface.
    const missing = JSON.parse(JSON.stringify(base));
    const removed = missing.tables.pop();
    const missingPath = path.join(dir, 'missing.json');
    fs.writeFileSync(missingPath, JSON.stringify(missing));
    const m = child(['--denominator', missingPath]);
    if (m.status === 0 || !m.stderr.includes('MISSING') || !m.stderr.includes(removed.table)) {
      throw new Error(`self-test: missing-table defect NOT caught (status=${m.status})`);
    }
    console.log('✓ self-test caught MISSING surface (diagnostics echoed from the child CLI):');
    for (const line of diagnosticsOf(m)) console.log(`    ${line.trim()}`);

    // Defect 2 — STALE: add a fake definer function to a copy. It is not in the catalog, so the
    // guard must report it as a stale manifest entry.
    const stale = JSON.parse(JSON.stringify(base));
    const fake = 'public.__isolation_denominator_self_test__()';
    stale.definer_functions.push(fake);
    const stalePath = path.join(dir, 'stale.json');
    fs.writeFileSync(stalePath, JSON.stringify(stale));
    const s = child(['--denominator', stalePath]);
    if (s.status === 0 || !s.stderr.includes('STALE') || !s.stderr.includes(fake)) {
      throw new Error(`self-test: stale-definer defect NOT caught (status=${s.status})`);
    }
    console.log('✓ self-test caught STALE entry (diagnostics echoed from the child CLI):');
    for (const line of diagnosticsOf(s)) console.log(`    ${line.trim()}`);

    // Defect 3 — PK-TYPE (#2636): an A-row id must match its table's REAL primary-key type —
    // stock_ledger's pk is `seq` (bigint identity), not a uuid; every other by-id-applicable
    // table has a uuid pk. In-process: the validator reads the checked-in manifest, no database.
    const aRowsPath = (rows) => {
      const p = path.join(dir, 'a-rows.json');
      fs.writeFileSync(p, JSON.stringify(rows));
      return p;
    };
    const probeFindings = (rows) => {
      try { validateProbeInputs({ A_ROWS_JSON: aRowsPath(rows) }); return null; }
      catch (err) { return err.message; }
    };
    if (probeFindings([{ table: 'stock_ledger', pk: 'seq', id: 42 }]) !== null) {
      throw new Error('self-test: integer-pk A-row (stock_ledger.seq) NOT accepted');
    }
    for (const bad of [0, 1.5, '42']) {
      if (probeFindings([{ table: 'stock_ledger', pk: 'seq', id: bad }]) === null) {
        throw new Error(`self-test: non-integer A-row id ${JSON.stringify(bad)} NOT rejected for stock_ledger`);
      }
    }
    if (probeFindings([{ table: 'companies', pk: 'id', id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' }]) !== null) {
      throw new Error('self-test: uuid A-row id NOT accepted for a uuid-pk table');
    }
    if (probeFindings([{ table: 'companies', pk: 'id', id: 42 }]) === null) {
      throw new Error('self-test: integer A-row id NOT rejected for a uuid-pk table');
    }
    console.log('✓ self-test: probe A-row ids must match the real pk type (positive integer for stock_ledger.seq, uuid elsewhere).');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('✓ self-test: both missing and stale defects were caught.');
  return 0;
}

const isRunAsMain = import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
if (isRunAsMain) {
  const args = process.argv.slice(2);
  if (args[0] === '--validate-inputs') {
    try { validateProbeInputs(); process.exit(0); } catch (err) { console.error(`isolation-probe: ${err.message}`); process.exit(2); }
  }
  if (args[0] === '--self-test') {
    if (args.length !== 1) { console.error('usage: check-isolation-denominator.mjs --self-test'); process.exit(2); }
    try { process.exit(selfTest()); } catch (err) { console.error(`✗ ${err.message}`); process.exit(1); }
  }
  if (args[0] === '--write') {
    // Regenerate the manifest from the live catalog — the fix path when the guard reports MISSING/STALE.
    // Source-derived expectations stay reviewed data; a catalog cannot recreate them.
    if (args.length !== 1) { console.error('usage: check-isolation-denominator.mjs --write'); process.exit(2); }
    const actual = readActualCatalog({});
    const recorded = readDenominator(DENOMINATOR_PATH);
    const merged = { ...actual, tables: preserveTableExpectations(actual.tables, recorded.tables), rpcs: recorded.rpcs };
    validateDenominator(merged); // New surfaces need reviewed expectations, never inferred defaults.
    writeFragments(merged);
    console.log(`wrote ${path.relative(ROOT, DENOMINATOR_PATH)}/ from the live catalog — review the diff, then commit it with the surface it names`);
    process.exit(0);
  }
  if (args[0] === '--emit') {
    // Materialise the union as one JSON file for the shell probes (jq) — they never read fragments directly.
    if (args.length !== 2) { console.error('usage: check-isolation-denominator.mjs --emit <outfile>'); process.exit(2); }
    try { fs.writeFileSync(args[1], JSON.stringify(unionDenominatorFragments())); process.exit(0); } catch (err) { console.error(`✗ ${err.message}`); process.exit(1); }
  }
  if (args[0] === '--denominator') {
    if (args.length !== 2) { console.error('usage: check-isolation-denominator.mjs --denominator <path>'); process.exit(2); }
    process.exit(runCli(args[1]));
  }
  if (args.length !== 0) { console.error('usage: check-isolation-denominator.mjs [--self-test | --write | --emit <outfile> | --denominator <path>]'); process.exit(2); }
  process.exit(runCli(DENOMINATOR_PATH));
}

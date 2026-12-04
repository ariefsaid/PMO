// migration-drift.mjs — is the local DB at the checked-out head's migrations? (#3400)
//
// A browser proof on a reused slot can run against a database whose migrations are older than
// the branch the runner just checked out (4 Dec: a no-reset browser run tested an older schema
// and six journeys went red on error boards until a seeded `supabase db reset` on the same
// head). e2e-local.sh answers "is the DB at THIS head's migrations?" before every no-reset run:
// the applied `version|name` pairs from supabase_migrations.schema_migrations arrive on stdin,
// the checked-out list is read from supabase/migrations/, and the two are compared as
// multisets. A match keeps the run's fast path (no reset); drift names the difference so the
// caller can reset under the net lock's exclusive hold or refuse.
//
// The comparison is pure so scripts/e2e-local-migration-drift.test.mjs can cover both a match
// and a mismatch without a database; the CLI wrapper is what scripts/e2e-local.sh invokes.
//
//   printf '%s\n' "$applied" | node scripts/lib/migration-drift.mjs "$REPO/supabase/migrations"
//
// Exit 0 ALWAYS carries a verdict on stdout: `match`, or reason lines (one per direction).
// Exit 2 = the check itself could not run (bad/absent directory) — the caller refuses rather
// than guess.
import fs from 'node:fs';
import path from 'node:path';

// How many pairs each reason line names before summarizing the tail (a wholly stale slot could
// otherwise print a thousand lines into the run log).
const NAMED = 12;

/** `2959_project_orders_read.sql` → `2959|project_orders_read` — the exact pair
 * supabase_migrations.schema_migrations stores. Null for a file name the CLI would not run as
 * a migration (no `<version>_slug.sql` shape); reported as drift, never silently dropped. */
export function filePair(fileName) {
  const m = /^(\d+)_(.+)\.sql$/.exec(fileName);
  return m ? `${m[1]}|${m[2]}` : null;
}

/** Migration entries from the checked-out directory: depth-1 `*.sql` files only, sorted. The
 * CLI applies nothing else, so `rollback/`, subdirectories and non-`.sql` files never enter
 * the comparison (they could not be fixed by a reset either — including them would turn a
 * cosmetic file into a permanent reset tax). A `.sql` name without a `<version>_` prefix is
 * still an anomaly the run should hear about. */
export function filePairs(migrationsDir) {
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.sql'))
    .map((e) => e.name)
    .sort()
    .map((name) => ({ name, pair: filePair(name) }));
}

/** Pure: applied DB pairs vs checked-out file entries, as multisets (order-free — the psql
 * query is order-free and a duplicated applied row is still unaccounted). Returns
 * `{ drift: false, reasons: [] }` on a match; drift names the gaps: migrations on this head
 * the DB never applied (the 4 Dec shape), applied pairs with no file on this head (renumbered
 * away), and file names the CLI would not run. */
export function compare(appliedPairs, fileEntries) {
  const applied = new Map();
  for (const p of appliedPairs) applied.set(p, (applied.get(p) ?? 0) + 1);
  const files = new Map();
  const unrunnable = [];
  for (const e of fileEntries) {
    if (e.pair === null) {
      unrunnable.push(e.name);
      continue;
    }
    files.set(e.pair, (files.get(e.pair) ?? 0) + 1);
  }
  const reasons = [];
  const missing = [...files].filter(([p, n]) => (applied.get(p) ?? 0) < n).map(([p]) => p);
  if (missing.length > 0) reasons.push(nameList('not applied in the DB', missing));
  const extra = [...applied].filter(([p, n]) => (files.get(p) ?? 0) < n).map(([p]) => p);
  if (extra.length > 0) reasons.push(nameList('applied in the DB but not on this head', extra));
  if (unrunnable.length > 0) reasons.push(nameList('file names the CLI would not run as migrations', unrunnable));
  return { drift: reasons.length > 0, reasons };
}

/** One reason line: the count, the first NAMED pairs, and the tail summarized. */
function nameList(label, pairs) {
  const shown = pairs.slice(0, NAMED).join(', ');
  return `${label} (${pairs.length}): ${shown}${pairs.length > NAMED ? ` … and ${pairs.length - NAMED} more` : ''}`;
}

function main(argv) {
  const [dir] = argv;
  if (!dir) {
    console.error('usage: node scripts/lib/migration-drift.mjs <supabase/migrations dir> < applied pairs on stdin>');
    return 2;
  }
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.error(`migration-drift: ${dir} is not a migrations directory — refusing to compare`);
    return 2;
  }
  const applied = fs.readFileSync(0, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  const verdict = compare(applied, filePairs(dir));
  if (!verdict.drift) {
    console.log('match');
  } else {
    for (const r of verdict.reasons) console.log(r);
  }
  return 0;
}

// CLI only when executed directly (imported by the proof, invoked by e2e-local.sh).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  process.exit(main(process.argv.slice(2)));
}

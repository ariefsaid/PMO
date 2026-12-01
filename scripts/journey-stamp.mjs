#!/usr/bin/env node
// journey-stamp.mjs — the "journeys ran outside CI first" stamp (owner 2026-12-01; docs/ci-push-rules.md).
//   write -- <e2e-local args>   after a GREEN e2e-local run: record which affected specs passed on the tested tree
//   check <branch>              ci-e2e.sh: exit 1 + one line unless a stamp covers origin/<branch>'s tree
// Stamp = git note on the TREE object, one ref per tree (refs/notes/e2e-journeys/<tree>, so pushes never collide):
// {tree, affected, passed, date}. Affected = affected-e2e.mjs vs origin/dev. Guards against drift, not forgery:
// writing a note by hand is forging the owner's gate. Every git call runs in THIS script's repo, never the caller's cwd.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (args) => spawnSync('git', args, { encoding: 'utf8', cwd: root });
const out = (args) => { const r = git(args); return r.status === 0 ? r.stdout.trim() : null; };
const ref = (tree) => `e2e-journeys/${tree}`;

// Specs `affected-e2e` selects for this checkout against origin/dev (app-relative paths); null = could not tell.
function affected() {
  const r = spawnSync('node', [path.join(root, 'scripts/affected-e2e.mjs'), '--base', 'origin/dev'], { encoding: 'utf8', cwd: root });
  return r.status === 0 ? r.stdout.split('\n').filter((l) => /^e2e\/.*\.spec\.ts$/.test(l)) : null;
}

// A run counts only if every flag is on this list: anything else may narrow or skip the run.
const FLAGS = /^(--(workers|repeat-each|retries|output|trace|timeout|max-failures)=\S+|--headed|-x|--pass-with-no-tests|--project=(chromium|serial))$/;
// A `file:line` filter runs one test of a file, so it never counts either.
export const countable = (args) => args.every((a) => a.startsWith('-') ? FLAGS.test(a) : !/:\d+(:\d+)?$/.test(a));

// Spec files whose every test passed (a skipped, flaky or failed test fails the file). Input: Playwright JSON reports.
export function passedSpecs(reports) {
  const ok = new Map();
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      const file = `e2e/${spec.file}`;
      const good = (spec.tests ?? []).length > 0 && spec.tests.every((t) => t.status === 'expected');
      ok.set(file, (ok.get(file) ?? true) && good);
    }
    (suite.suites ?? []).forEach(walk);
  };
  reports.forEach((r) => (r.suites ?? []).forEach(walk));
  return [...ok].filter(([, v]) => v).map(([k]) => k).sort();
}

const readNote = (r, tree) => { try { return JSON.parse(out(['notes', `--ref=${r}`, 'show', tree]) ?? ''); } catch { return null; } };

function write() {
  const treeNow = out(['rev-parse', 'HEAD^{tree}']), dirty = git(['status', '--porcelain', '--untracked-files=no']).stdout.trim();
  const skip = (why) => console.log(`[journey-stamp] not stamping: ${why}`);
  const start = process.env.E2E_JOURNEY_START_TREE;
  if (!start) return skip('no start-of-run tree (only e2e-local.sh stamps)');
  if (start !== treeNow || dirty) return skip('the code changed during the run');
  if (process.env.E2E_JOURNEY_ARGS_OK !== '1') return skip('narrowed or unlisted playwright flags');
  const dir = process.env.E2E_JOURNEY_JSON_DIR;
  const reports = [];
  for (const f of dir && fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.json')) : []) {
    try { reports.push(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch { /* unreadable report */ }
  }
  if (!reports.length) return skip('no playwright report');
  if (git(['diff', '--quiet', 'origin/dev...HEAD', '--', 'supabase/']).status !== 0 && process.env.E2E_JOURNEY_RESET !== '1') {
    return skip('the branch changes supabase/ and this run did not reset the database');
  }
  const list = affected();
  if (!list) return skip('affected-e2e failed');
  const prev = readNote(ref(treeNow), treeNow);
  const passed = [...new Set([...(prev?.passed ?? []), ...passedSpecs(reports)])].filter((s) => list.includes(s)).sort();
  git(['notes', `--ref=${ref(treeNow)}`, 'add', '-f', '-m', JSON.stringify({ tree: treeNow, affected: list, passed, date: new Date().toISOString() }), treeNow]);
  console.log(`[journey-stamp] ${passed.length}/${list.length} affected specs passed on tree ${treeNow.slice(0, 9)}${passed.length < list.length ? ' (partial, not counting yet)' : ''}`);
}

// -> null when the tree is covered, else the one-line refusal. Notes for other trees or without lists are ignored.
export function verdict(tipTree, notes, localAffected) {
  const mine = notes.filter((n) => n && n.tree === tipTree && Array.isArray(n.affected) && Array.isArray(n.passed));
  if (!mine.length) {
    if (localAffected && !localAffected.length) return null; // this checkout is the tip and nothing is affected
    return `no journey stamp for tree ${tipTree.slice(0, 9)}: on that exact commit run \`node scripts/affected-e2e.mjs --run\` (or scripts/e2e-local.sh), then push refs/notes/e2e-journeys/* if it ran in the cloud`;
  }
  const passed = new Set(mine.flatMap((n) => n.passed));
  const missing = [...new Set(mine.flatMap((n) => n.affected))].filter((s) => !passed.has(s));
  return missing.length ? `journeys not yet passed outside CI on this code (${missing.length}): ${missing.join(' ')}` : null;
}

function check(branch) {
  if (git(['fetch', '-q', 'origin', branch]).status !== 0) return fail(`cannot fetch origin/${branch}`);
  const tipTree = out(['rev-parse', 'FETCH_HEAD^{tree}']);
  git(['fetch', '-q', 'origin', `+refs/notes/${ref(tipTree)}:refs/notes/origin/${ref(tipTree)}`]); // none yet is fine
  const notes = [ref(tipTree), `origin/${ref(tipTree)}`].map((r) => readNote(r, tipTree));
  const here = out(['rev-parse', 'HEAD^{tree}']) === tipTree ? affected() : null;
  const msg = verdict(tipTree, notes, here);
  if (msg) fail(msg);
}
const fail = (m) => { console.error(`ci-e2e: ${m}. Only bypass: --no-local-journeys "<the owner's words, for this run>"`); process.exitCode = 1; };

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) { // realpath: /var vs /private/var
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'write') write();
  else if (cmd === 'check' && arg) check(arg);
  else if (cmd === 'countable') process.exitCode = countable(process.argv.slice(3)) ? 0 : 1;
  else { console.error('usage: journey-stamp.mjs write | check <branch> | countable <e2e-local args>'); process.exitCode = 2; }
}

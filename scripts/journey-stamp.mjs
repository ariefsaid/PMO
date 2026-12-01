#!/usr/bin/env node
// journey-stamp.mjs — the "journeys ran outside CI first" stamp (owner 2026-12-01; docs/ci-push-rules.md).
//   write -- <e2e-local args>   after a GREEN e2e-local run: record which affected specs passed on HEAD
//   check <branch>              ci-e2e.sh: exit 1 + one line unless a stamp covers origin/<branch>'s tree
// Stamp = git note (refs/notes/e2e-journeys) on the tested commit: {tree, affected, passed, date, host}.
// A cloud session pushes the notes ref; `check` also reads origin's copy. Affected = affected-e2e.mjs vs origin/dev.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF = 'e2e-journeys', ORIGIN_REF = 'refs/notes/origin/e2e-journeys';
const git = (args, o = {}) => spawnSync('git', args, { encoding: 'utf8', cwd: o.cwd ?? process.cwd() });
const out = (args) => { const r = git(args); return r.status === 0 ? r.stdout.trim() : null; };

// Specs `affected-e2e` selects for this checkout against origin/dev (app-relative paths).
function affected() {
  if (process.env.E2E_JOURNEY_AFFECTED !== undefined) return process.env.E2E_JOURNEY_AFFECTED.split('\n').filter(Boolean); // test seam
  const r = spawnSync('node', [path.join(root, 'scripts/affected-e2e.mjs'), '--base', 'origin/dev'], { encoding: 'utf8', cwd: process.cwd() });
  if (r.status !== 0) return null;
  return r.stdout.split('\n').filter((l) => /^e2e\/.*\.spec\.ts$/.test(l));
}

// Which affected specs does this e2e-local invocation cover? null = narrowed run, counts for nothing.
export function covered(args, specs, isSerial = () => false) {
  if (args.some((a) => /^(-g|--grep|--grep-invert|--last-failed|--only-changed|--shard|--list|--project)$|^--(grep|shard)=/.test(a))) return null;
  const projects = args.filter((a) => a.startsWith('--project=')).map((a) => a.slice(10));
  const tokens = args.filter((a) => !a.startsWith('-')).map((a) => a.replace(/^pmo-portal\//, ''));
  return specs.filter((s) => (!projects.length || projects.some((p) => (p === 'serial') === isSerial(s) && (p === 'serial' || p === 'chromium')))
    && (!tokens.length || tokens.some((t) => s.includes(t))));
}

function write(args) {
  if (git(['status', '--porcelain', '--untracked-files=no']).stdout.trim()) return console.log('[journey-stamp] dirty tree, not stamping');
  const list = affected();
  if (!list) return console.log('[journey-stamp] affected-e2e failed, not stamping');
  let isSerial = () => false;
  if (args.some((a) => a.startsWith('--project='))) {
    const m = spawnSync('node', ['-e', `import('${path.join(root, 'scripts/affected-e2e.mjs')}').then(m=>{const x=m.serialTestMatch();console.log(JSON.stringify(process.argv.slice(1).map(f=>m.isSerialSpec(f,x))))})`, ...list], { encoding: 'utf8' });
    const flags = m.status === 0 ? JSON.parse(m.stdout) : null;
    if (!flags) return console.log('[journey-stamp] cannot read serial lane, not stamping');
    isSerial = (s) => flags[list.indexOf(s)];
  }
  const got = covered(args, list, isSerial);
  if (got === null) return console.log('[journey-stamp] narrowed run (grep/shard/project filter), not stamping');
  const head = out(['rev-parse', 'HEAD']), tree = out(['rev-parse', 'HEAD^{tree}']);
  let prev = {}; try { prev = JSON.parse(out(['notes', `--ref=${REF}`, 'show', head]) ?? '{}'); } catch { /* new note */ }
  const same = prev.tree === tree;
  const passed = [...new Set([...(same ? prev.passed ?? [] : []), ...got])].sort();
  const note = { tree, affected: list, passed, date: new Date().toISOString(), host: process.env.E2E_JOURNEY_HOST ?? 'local' };
  git(['notes', `--ref=${REF}`, 'add', '-f', '-m', JSON.stringify(note), head]);
  console.log(`[journey-stamp] ${passed.length}/${list.length} affected specs passed on ${head.slice(0, 9)}${passed.length < list.length ? ' (partial, not counting yet)' : ''}`);
}

// -> null when the tree is covered, else the one-line refusal.
export function verdict(tipTree, notes, localAffected) {
  const mine = notes.filter((n) => n && n.tree === tipTree);
  if (!mine.length) {
    if (localAffected && !localAffected.length) return null; // checkout is the tip and nothing is affected
    return `no journey stamp for tree ${tipTree.slice(0, 9)}: on that exact commit run \`node scripts/affected-e2e.mjs --run\` (or scripts/e2e-local.sh), then push refs/notes/e2e-journeys if it ran in the cloud`;
  }
  const missing = mine.map((n) => n.affected.filter((s) => !n.passed.includes(s)));
  if (missing.some((m) => !m.length)) return null;
  const least = missing.sort((a, b) => a.length - b.length)[0];
  return `journeys not yet passed outside CI on this code (${least.length}): ${least.join(' ')}`;
}

function check(branch) {
  git(['fetch', '-q', 'origin', `+refs/notes/${REF}:${ORIGIN_REF}`]); // none yet is fine
  if (git(['fetch', '-q', 'origin', branch]).status !== 0) return fail(`cannot fetch origin/${branch}`);
  const tipTree = out(['rev-parse', 'FETCH_HEAD^{tree}']);
  const notes = [];
  for (const ref of [`refs/notes/${REF}`, ORIGIN_REF]) {
    for (const line of (out(['notes', `--ref=${ref}`, 'list']) ?? '').split('\n').filter(Boolean)) {
      try { notes.push(JSON.parse(out(['cat-file', 'blob', line.split(' ')[0]]))); } catch { /* skip unreadable */ }
    }
  }
  const here = out(['rev-parse', 'HEAD^{tree}']) === tipTree ? affected() : null;
  const msg = verdict(tipTree, notes, here);
  if (msg) fail(msg);
}
const fail = (m) => { console.error(`ci-e2e: ${m}. Only bypass: --no-local-journeys "<the owner's words, for this run>"`); process.exitCode = 1; };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'write') write(rest[0] === '--' ? rest.slice(1) : rest);
  else if (cmd === 'check' && rest[0]) check(rest[0]);
  else { console.error('usage: journey-stamp.mjs write -- <args> | check <branch>'); process.exitCode = 2; }
}

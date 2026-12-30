#!/usr/bin/env node
// Refuses the next push after a red CI round until every red has a written root cause, evidence and correction (owner, 30 Dec 2026).
//   node scripts/ci-reds.mjs list <branch>    reads every red job of the last round and writes the notes file to fill in
//   node scripts/ci-reds.mjs check <branch>   called by scripts/ci-round.sh; exit 1 refuses the push
//   node scripts/ci-reds.mjs --self-test
// It reads the job LOGS: a step with continue-on-error shows "success" in the job although it failed. In v0.57.0 the skip
// check of `integration-full` failed that way in three rounds, and the red summary was taken for a copy of the other reds.
import { stripVTControlCharacters } from 'node:util';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const FIELDS = ['cause', 'evidence', 'fix'];
const MIN = 20;
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });

/** Every step of one job log that ended in an error, with the lines before the error. */
export function redsOf(job, log) {
  const reds = new Map();
  let step = 'job start';
  let recent = [];
  for (const raw of log.split('\n')) {
    const line = stripVTControlCharacters(raw).replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').trimEnd();
    const group = line.match(/^##\[group\]Run (.*)/);
    if (group) { step = group[1]; recent = []; continue; }
    if (line.startsWith('##[error]')) {
      const id = `${job} > ${step}`;
      const seen = reds.get(id) ?? { id, message: [] };
      seen.message = [...new Set([...seen.message, ...recent, line.slice(9)])].slice(-40);
      reds.set(id, seen);
      recent = [];
    } else if (line.trim() && !line.startsWith('##[')) {
      // The names of the failed tests stand far above the error line: keep them.
      const named = /^\s*\d+\) \[|^not ok |UNEXPLAINED SKIP/;
      recent = [...recent, line.trim().slice(0, 300)];
      if (recent.length > 40) recent = [...recent.slice(0, -6).filter((l) => named.test(l)), ...recent.slice(-6)];
    }
  }
  return reds.size ? [...reds.values()] : [{ id: `${job} > no error line in the log`, message: ['Open the job page.'] }];
}

/** Keeps the notes that are already written; adds the reds that have none. */
export function merge(run, reds, old) {
  const written = new Map((old?.reds ?? []).map((r) => [r.id, r]));
  return { run, reds: reds.map((r) => ({ ...r, ...Object.fromEntries(FIELDS.map((f) => [f, written.get(r.id)?.[f] ?? ''])) })) };
}

/** The reds whose cause, evidence or correction is still missing. */
export const open = (notes) => notes.reds.filter((r) => FIELDS.some((f) => String(r[f]).trim().length < MIN));

/** Pure: the refusal for a round, or '' when the push may go on. */
export function refusal(run, notes, file) {
  if (!run) return '';
  if (run.status !== 'completed') return `CI round ${run.databaseId} of this branch still runs: let it end and read every red first`;
  const left = open(notes);
  if (!left.length) return '';
  return `the last CI round (${run.databaseId}) has ${notes.reds.length} red steps and ${left.length} without a written cause, evidence and fix (${MIN} characters each):\n`
    + left.map((r) => `  - ${r.id}\n      ${r.message.at(-2) ?? r.message.at(-1)}`).join('\n')
    + `\nRead the log of each one, summary jobs included, and fill in ${file}`;
}

function lastRound(branch) {
  const run = JSON.parse(gh('run', 'list', '--branch', branch, '--workflow', 'ci.yml', '--event', 'pull_request', '--limit', '1', '--json', 'databaseId,status,conclusion'))[0];
  const dir = join(resolve(execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim()), 'ci-reds');
  const file = join(dir, `${run?.databaseId}.json`);
  if (!run || run.status !== 'completed') return { run, file, notes: { reds: [] } };
  const jobs = JSON.parse(gh('run', 'view', String(run.databaseId), '--json', 'jobs')).jobs.filter((j) => ['failure', 'timed_out', 'startup_failure'].includes(j.conclusion));
  const reds = jobs.flatMap((j) => redsOf(j.name, gh('api', '--allow-escape-sequences', `repos/{owner}/{repo}/actions/jobs/${j.databaseId}/logs`)));
  const notes = merge(run.databaseId, reds, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
  if (reds.length) { mkdirSync(dir, { recursive: true }); writeFileSync(file, `${JSON.stringify(notes, null, 2)}\n`); }
  return { run, file, notes };
}

function selfTest() {
  const is = (ok, what) => { if (!ok) throw new Error(`ci-reds self-test FAIL: ${what}`); };
  const log = ['2026-12-30T09:31:27.1Z ##[group]Run node scripts/check-e2e-skips.mjs a.json', '2026-12-30T09:31:27.2Z check-e2e-skips: 86 skipped, 2 unexplained',
    '2026-12-30T09:31:27.3Z \x1b[31m##[error]Process completed with exit code 1.', '2026-12-30T09:31:28.1Z ##[group]Run test "failure" = success', '2026-12-30T09:31:28.2Z ##[error]Process completed with exit code 1.'].join('\n');
  const reds = redsOf('integration-full', log);
  is(reds.length === 2 && reds[0].message.some((m) => m.includes('2 unexplained')), 'a failed step inside a summary job is listed with its message');
  is(redsOf('unit', 'nothing here').length === 1, 'a red job without an error line is still listed');
  const run = { databaseId: 7, status: 'completed' };
  const said = { cause: 'x'.repeat(MIN), evidence: 'x'.repeat(MIN), fix: 'x'.repeat(MIN) };
  is(refusal(run, merge(7, reds, null), 'f').includes('2 without'), 'no notes refuses');
  is(refusal(run, merge(7, reds, { reds: [{ id: reds[0].id, ...said }] }), 'f').includes('1 without'), 'one note of two refuses');
  is(refusal(run, merge(7, reds, { reds: reds.map((r) => ({ id: r.id, ...said, fix: 'ok' })) }), 'f') !== '', 'a too short correction refuses');
  is(refusal(run, merge(7, reds, { reds: reds.map((r) => ({ id: r.id, ...said })) }), 'f') === '', 'all notes written passes');
  is(refusal(run, { reds: [] }, 'f') === '' && refusal(undefined, { reds: [] }, 'f') === '', 'a green round and a first round pass');
  is(refusal({ databaseId: 7, status: 'in_progress' }, { reds: [] }, 'f') !== '', 'a round that still runs refuses');
  console.log('ci-reds self-test OK');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [mode, branch] = process.argv.slice(2);
  if (mode === '--self-test') selfTest();
  else if (['list', 'check'].includes(mode) && branch) {
    const { run, file, notes } = lastRound(branch);
    const no = refusal(run, notes, file);
    if (mode === 'list') console.log(notes.reds.length ? `${notes.reds.map((r) => `- ${r.id}\n    ${r.message.join('\n    ')}`).join('\n')}\nNotes: ${file}` : 'no red step in the last round');
    if (no) { console.error(no); if (mode === 'check') process.exit(1); }
  } else { console.error('usage: scripts/ci-reds.mjs list|check <branch>  |  --self-test'); process.exit(2); }
}

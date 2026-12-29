#!/usr/bin/env node
// Lists the tickets that merged pull requests say they finish, that shipped between two releases
// and that are still open (#2963). GitHub closes a ticket by itself only for the default branch.
// Usage: node scripts/shipped-open-tickets.mjs <older release> <newer release> [--close]
// Without --close it only prints. Read that list first: a ticket reopened on purpose is on it too.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { callGh, parseTickets } from './check-pr-tickets.mjs';

const callGit = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const PAGE = 100;

export function parseArgs(argv) {
  const releases = argv.filter((arg) => arg !== '--close');
  if (releases.length !== 2 || releases.some((arg) => arg.startsWith('-'))) {
    throw new Error('usage: shipped-open-tickets.mjs <older release> <newer release> [--close]');
  }
  return { from: releases[0], to: releases[1], close: argv.includes('--close') };
}

/** The pull requests whose merge commit is in the release range, whatever branch they went to. */
function shippedPulls({ from, to }, { gh, git }) {
  // A shallow clone gives a wrong range without an error.
  if (git(['rev-parse', '--is-shallow-repository']).trim() === 'true') {
    throw new Error('This clone has no full history. Run: git fetch --unshallow --tags origin');
  }
  const commits = git(['log', '--format=%H %ct', `${from}..${to}`, '--']).trim().split('\n').filter(Boolean).map((line) => line.split(' '));
  if (commits.length === 0) throw new Error(`No commits from ${from} to ${to}. Is the older release first?`);
  const shas = new Set(commits.map(([sha]) => sha));
  const oldest = commits.reduce((min, [, seconds]) => Math.min(min, seconds * 1000), Infinity);

  const pulls = [];
  for (let page = 1; ; page += 1) {
    const batch = JSON.parse(gh(['api', `repos/{owner}/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=${PAGE}&page=${page}`]));
    pulls.push(...batch.filter((pull) => pull.merged_at && pull.user?.type !== 'Bot' && shas.has(pull.merge_commit_sha)));
    // A merge updates the pull request, so one last updated before the range cannot be in it.
    if (batch.length < PAGE || Date.parse(batch.at(-1).updated_at) < oldest) return pulls;
  }
}

function readIssue(number, gh) {
  try {
    return JSON.parse(gh(['api', `repos/{owner}/{repo}/issues/${number}`]));
  } catch (error) {
    if (/HTTP (404|410)/.test(error.stderr ?? '')) return null;
    throw error;
  }
}

export function run(argv, { gh = callGh, git = callGit, log = console.log } = {}) {
  const { from, to, close } = parseArgs(argv);
  const byTicket = new Map();
  for (const pull of shippedPulls({ from, to }, { gh, git })) {
    for (const ticket of parseTickets(pull.body).tickets) byTicket.set(ticket, [...(byTicket.get(ticket) ?? []), pull.number]);
  }

  const open = [];
  for (const [number, pulls] of [...byTicket].sort(([a], [b]) => a - b)) {
    const by = pulls.sort((a, b) => a - b).map((n) => `#${n}`).join(', ');
    const issue = readIssue(number, gh);
    if (!issue) log(`#${number} not found (${by})`);
    else if (issue.state === 'open' && !issue.pull_request) open.push({ number, title: issue.title, by });
  }

  log(`${open.length} shipped ticket(s) still open from ${from} to ${to}`);
  for (const { number, title, by } of open) log(`#${number} ${title} (${by})`);
  if (!close) {
    if (open.length) log('Nothing was closed. Add --close to close these tickets.');
    return open;
  }
  for (const { number, by } of open) {
    const path = `repos/{owner}/{repo}/issues/${number}`;
    gh(['api', '-X', 'POST', `${path}/comments`, '-f', `body=Released in ${to} by ${by}.`]);
    gh(['api', '-X', 'PATCH', path, '-f', 'state=closed', '-f', 'state_reason=completed']);
    log(`closed #${number}`);
  }
  return open;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

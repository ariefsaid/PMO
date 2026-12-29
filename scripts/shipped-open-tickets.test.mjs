import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseArgs, run } from './shipped-open-tickets.mjs';

const pr = (number, sha, body, extra = {}) => ({
  number, body, merge_commit_sha: sha, merged_at: '2026-01-10T00:00:00Z', updated_at: '2026-01-10T00:00:00Z', user: { type: 'User' }, ...extra,
});

/** A GitHub and a git that answer from memory and record every write. */
function world({ pages, issues, commits = ['a1', 'b2'], shallow = false, squashed = {} }) {
  const writes = [];
  const reads = [];
  const fetched = [];
  const gh = (args) => {
    if (args.includes('-X')) { writes.push(args); return '{}'; }
    reads.push(args[1]);
    const page = /pulls\?.*&page=(\d+)$/.exec(args[1]);
    if (page) return JSON.stringify(pages[page[1] - 1] ?? []);
    const issue = issues[/issues\/(\d+)$/.exec(args[1])[1]];
    if (!issue) throw Object.assign(new Error('Command failed'), { stderr: 'gh: Not Found (HTTP 404)' });
    return JSON.stringify(issue);
  };
  const git = (args) => {
    if (args[0] === 'rev-parse') return `${shallow}\n`;
    if (args[0] === 'fetch') { fetched.push(args.at(-1)); return ''; }
    assert.deepEqual(args.toSpliced(2, 1), ['log', '--format=%H %ct', '--']);
    const [, tip] = args[2].split('v1..');
    return (tip === 'v2' ? commits : squashed[tip]).map((sha) => `${sha} ${Date.parse('2026-01-05T00:00:00Z') / 1000}\n`).join('');
  };
  const lines = [];
  return { gh, git, log: (line) => lines.push(line), lines, writes, reads, fetched };
}
const open = (title) => ({ state: 'open', title });
const example = () => world({
  pages: [[
    pr(10, 'a1', 'Closes #1, closes #2, closes #3, closes #4.'),
    pr(11, 'b2', 'Closes #1. Part of #5.'),
    pr(12, 'zz', 'Closes #6.'),
    pr(13, 'a1', 'Closes #6.', { merged_at: null }),
    pr(14, 'a1', 'Closes #6.', { user: { type: 'Bot' } }),
  ]],
  issues: { 1: open('Still open'), 2: { state: 'closed', title: 'Done' }, 3: { ...open('A pull request'), pull_request: {} }, 5: open('Part'), 6: open('Not shipped') },
});

test('prints the shipped tickets that are open and writes nothing', () => {
  const w = example();
  assert.deepEqual(run(['v1', 'v2'], w).map((t) => t.number), [1]);
  assert.deepEqual(w.writes, []);
  const text = w.lines.join('\n');
  assert.match(text, /#1 Still open \(#10, #11\)/);
  assert.match(text, /#4 .*not found/);
  assert.match(text, /--close/);
  assert.doesNotMatch(text, /#[56]\b/);
});

test('--close explains and closes only the printed tickets', () => {
  const w = example();
  run(['v1', 'v2', '--close'], w);
  assert.deepEqual(w.writes, [
    ['api', '-X', 'POST', 'repos/{owner}/{repo}/issues/1/comments', '-f', 'body=Released in v2 by #10, #11.'],
    ['api', '-X', 'PATCH', 'repos/{owner}/{repo}/issues/1', '-f', 'state=closed', '-f', 'state_reason=completed'],
  ]);
});

test('reads further pages until they are older than the release range', () => {
  const full = (updated_at) => Array.from({ length: 100 }, (_, i) => pr(200 + i, 'zz', '', { updated_at }));
  const w = world({
    pages: [full('2026-01-09T00:00:00Z'), [...full('2026-01-06T00:00:00Z').slice(1), pr(20, 'a1', 'Fixes #1', { updated_at: '2026-01-04T00:00:00Z' })], [pr(21, 'a1', 'Fixes #5')]],
    issues: { 1: open('On page two'), 5: open('Too old') },
  });
  assert.deepEqual(run(['v1', 'v2'], w).map((t) => t.number), [1]);
  assert.equal(w.reads.filter((path) => path.includes('pulls?')).length, 2);
});

test('looks inside a release pull request that was squashed into main', () => {
  const w = world({
    pages: [[
      pr(10, 'dev1', 'Closes #1.'),
      pr(30, 'a1', 'A release', { base: { ref: 'main' }, head: { sha: 'tip' } }),
      pr(31, 'b2', 'A merged release', { base: { ref: 'main' }, head: { sha: 'a1' } }),
    ]],
    issues: { 1: open('Shipped in a squash') },
    squashed: { tip: ['dev1', 'tip'] },
  });
  assert.deepEqual(run(['v1', 'v2'], w).map((t) => t.number), [1]);
  assert.deepEqual(w.fetched, ['refs/pull/30/head']);
});

test('stops on a shallow clone, an empty range and another GitHub error', () => {
  assert.throws(() => run(['v1', 'v2'], world({ pages: [], issues: {}, shallow: true })), /--unshallow/);
  assert.throws(() => run(['v1', 'v2'], world({ pages: [], issues: {}, commits: [] })), /No commits/);
  const w = example();
  const { gh } = w;
  w.gh = (args) => {
    if (/issues\/1$/.test(args[1])) throw Object.assign(new Error('Command failed'), { stderr: 'HTTP 500' });
    return gh(args);
  };
  assert.throws(() => run(['v1', 'v2', '--close'], w), /Command failed/);
  assert.deepEqual(w.writes, []);
});

test('takes two releases and only the --close flag', () => {
  assert.deepEqual(parseArgs(['v1', 'v2']), { from: 'v1', to: 'v2', close: false });
  for (const argv of [[], ['v1'], ['v1', 'v2', 'v3'], ['v1', 'v2', '--clos']]) assert.throws(() => parseArgs(argv), /usage/);
});

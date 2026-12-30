import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkPullRequest, parseTickets } from './check-pr-tickets.mjs';

const pull = (body, extra = {}) => ({ number: 7, base: { ref: 'dev' }, user: { type: 'User' }, body, ...extra });
const ghReturning = (pr) => (args) => {
  assert.deepEqual(args, ['api', 'repos/{owner}/{repo}/pulls/7']);
  return JSON.stringify(pr);
};

test('reads each finished ticket once, in order', () => {
  assert.deepEqual(parseTickets('Part of #1. Closes #2, closes #3.\r\n- **Fixes** #4\nResolves: #5, #6 and #2').tickets, [2, 3, 4, 5, 6]);
});

test('a mention that is not a statement of closing names no ticket', () => {
  for (const body of [
    'Part of #1. Refs #2.',
    'This does not close #3 yet.',
    'The timeout is fixed separately (#4).',
    '> Closes #5',
    '<!-- Closes #6 -->',
    'Write `Closes #7`.',
    '```\nCloses #8\n```',
    'Closes other/repo#9',
  ]) assert.deepEqual(parseTickets(body), { tickets: [], none: false }, body);
});

test('a pull request to dev passes when it names tickets or says none', () => {
  for (const body of ['Closes #2.', 'Text.\n\nCloses none.', 'Closes no ticket', 'Part of #9. Closes: none']) {
    assert.equal(checkPullRequest('7', ghReturning(pull(body))).ok, true, body);
  }
});

test('a pull request to dev fails when it says nothing, or says both', () => {
  for (const body of [null, '', 'Part of #3.']) {
    const result = checkPullRequest('7', ghReturning(pull(body)));
    assert.equal(result.ok, false);
    assert.match(result.message, /Closes #123.*Closes none/s);
  }
  const both = checkPullRequest('7', ghReturning(pull('Closes #2. Closes none.')));
  assert.equal(both.ok, false);
  assert.match(both.message, /both/);
});

test('another base and a bot are not checked', () => {
  assert.equal(checkPullRequest('7', ghReturning(pull('', { base: { ref: 'main' } }))).ok, true);
  assert.equal(checkPullRequest('7', ghReturning(pull('', { user: { type: 'Bot' } }))).ok, true);
});

test('the push rules give the two lines that pass', () => {
  const rules = readFileSync(new URL('../docs/ci-push-rules.md', import.meta.url), 'utf8');
  const lines = [...rules.matchAll(/^\| `(Closes [^`]+)` \|/gm)].map((match) => parseTickets(match[1]));
  assert.deepEqual(lines, [{ tickets: [123, 124], none: false }, { tickets: [], none: true }]);
});

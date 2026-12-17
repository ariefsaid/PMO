// The Claude hook that refuses git hook bypasses: denied spellings are denied, ordinary git is not.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const hook = fileURLToPath(new URL('../.claude/hooks/hook-bypass-gate.sh', import.meta.url));
const denied = (command) =>
  execFileSync('bash', [hook], { input: JSON.stringify({ tool_input: { command } }), encoding: 'utf8' }).includes('"deny"');

test('hook-bypass gate refuses every spelling that skips the git hooks', () => {
  for (const command of [
    'git push --no-verify origin fix/x',
    'git commit --no-verify -m x',
    'git commit -nm "x"',
    'git commit -anm x',
    'cd pmo-portal && git push --no-verif',
    'FOO=1 rtk git commit -n -m x',
    'git -c core.hooksPath=/dev/null commit -m x',
    'git -C ../other push --no-verify',
    'git config core.hooksPath /dev/null',
    'git config --unset core.hooksPath',
    'git config core.hookspath ./other',
    'git config unset core.hookspath',
    'git config --remove-section core',
    'git config --edit',
    'git -c CORE.HOOKSPATH=./other log',
    '/usr/bin/git commit -m x --no-verify',
  ]) assert.ok(denied(command), `should be refused: ${command}`);
});

test('hook-bypass gate leaves ordinary commands alone', () => {
  for (const command of [
    'git commit -m "explain why --no-verify is refused"',
    'git log -n 5',
    'git push origin fix/x',
    'git commit --no-edit --amend',
    'git commit -am x',
    'git grep -n "no-verify" -- scripts',
    'grep -rn -- "--no-verify" scripts',
    'echo git commit -n',
    'npm run check:guards',
    'git config --get core.hooksPath',
    'git config get core.hookspath',
    'git config core.hooksPath',
    '',
  ]) assert.ok(!denied(command), `should pass: ${command}`);
});

test('hook-bypass gate refuses git stash, which every worktree shares, but not reading it', () => {
  for (const command of ['git --config-env user.name=USER stash pop', 'git stash', 'git stash pop', 'git stash -q -- a.ts', 'cd x && git stash apply stash@{1}', 'git stash drop'])
    assert.ok(denied(command), `should be refused: ${command}`);
  for (const command of ['git stash list', 'git stash show -p stash@{0}', 'git log --oneline stash'])
    assert.ok(!denied(command), `should pass: ${command}`);
});

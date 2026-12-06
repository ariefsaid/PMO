// The CI-dispatch and cloud-database hooks refuse the command when it is RUN, not when it is mentioned.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const denied = (hook, command) =>
  execFileSync('bash', [fileURLToPath(new URL(`../.claude/hooks/${hook}`, import.meta.url))], {
    input: JSON.stringify({ tool_input: { command } }),
    encoding: 'utf8',
  }).includes('"deny"');

test('CI gate refuses a dispatch or a rerun that is run', () => {
  for (const command of [
    'gh workflow run ci.yml --ref dev',
    'cd pmo-portal && gh run rerun 123 --failed',
    'FOO=1 rtk gh workflow run ci.yml',
    'gh api repos/o/r/actions/workflows/ci.yml/dispatches -f ref=dev',
    'gh -R o/r workflow run ci.yml',
  ]) assert.ok(denied('ci-e2e-gate.sh', command), `should be refused: ${command}`);
});

test('CI gate leaves commands that only mention it alone', () => {
  for (const command of [
    'scripts/ci-e2e.sh fix/x --full',
    'grep -rn "gh workflow run" scripts',
    'git commit -m "docs: say when gh workflow run is refused"',
    'echo use scripts/ci-e2e.sh, not gh run rerun',
    'gh run view 123 --log-failed',
    'gh run list --workflow ci.yml',
    'gh workflow list',
    '',
  ]) assert.ok(!denied('ci-e2e-gate.sh', command), `should pass: ${command}`);
});

test('cloud-database gate refuses the CLI run with the linked flag, not a mention of it', () => {
  for (const command of ['supabase db push --linked', 'npx supabase migration list --linked', 'cd x && supabase db dump --linked -f a.sql']) {
    assert.ok(denied('prod-db-path-gate.sh', command), `should be refused: ${command}`);
  }
  for (const command of ['grep -rn "supabase.*--linked" docs', 'supabase db reset', 'git commit -m "never run supabase with --linked"', 'scripts/prod-read.sh -c "select 1"']) {
    assert.ok(!denied('prod-db-path-gate.sh', command), `should pass: ${command}`);
  }
});

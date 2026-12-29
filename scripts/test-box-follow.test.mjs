/**
 * test-box-follow.test.mjs: what ends a test-box run and what only ends the local follower (#3543).
 *
 * An agent session stops a background command after 2 hours. That TERM used to stop the run on the
 * box too, and its results were lost.
 *
 * Run:  node --test scripts/test-box-follow.test.mjs
 *
 * No real host is contacted. A fake `ssh`, first on the PATH, runs each command here with a temporary
 * folder as the box's home, and swaps the uploaded box script for a stub that waits to be told to end.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'test-box.sh');
// The box is Linux; its commands need setsid and GNU tail.
const opts = { skip: process.platform !== 'linux' && 'the box commands need Linux', timeout: 60_000 };

const FAKE_SSH = `#!/usr/bin/env bash
cmd="\${!#}"
printf '%s\\n' "$cmd" >> "$FAKE_BOX/calls"
export HOME="$FAKE_BOX"
case "$cmd" in
  *'cat > '*.sh) cat > /dev/null; bash -c "$cmd" < "$FAKE_BOX/stub" ;;
  *) exec bash -c "$cmd" ;;
esac
`;
const STUB = `echo "stub started: $*"
until [ -e "$HOME/finish" ]; do sleep 0.1; done
echo "stub finished"
exit 7
`;

async function until(check, what) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await sleep(100);
  }
  assert.fail(`timed out waiting for ${what}`);
}

function makeBox(t) {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'pmo-fake-box-'));
  fs.mkdirSync(path.join(box, 'bin'));
  fs.writeFileSync(path.join(box, 'bin', 'ssh'), FAKE_SSH, { mode: 0o755 });
  fs.writeFileSync(path.join(box, 'stub'), STUB);
  const started = [];
  const finish = () => fs.writeFileSync(path.join(box, 'finish'), '');
  const file = (id, ext) => path.join(box, '.tb', `${id}.${ext}`);
  const alive = (id) => {
    try {
      process.kill(Number(fs.readFileSync(file(id, 'pid'), 'utf8')), 0);
      return true;
    } catch {
      return false;
    }
  };
  t.after(async () => {
    for (const r of started) r.child.kill('SIGKILL');
    finish();
    await sleep(300);
    fs.rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const env = {};
  const start = (...args) => {
    const child = spawn('bash', [SCRIPT, ...args], {
      env: { ...process.env, PATH: `${path.join(box, 'bin')}:${process.env.PATH}`, FAKE_BOX: box, PMO_TEST_BOX: 'fake.invalid', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const r = { child, out: '', err: '' };
    child.stdout.on('data', (d) => (r.out += d));
    child.stderr.on('data', (d) => (r.err += d));
    r.exit = new Promise((resolve) => child.on('exit', (code, signal) => resolve(code ?? signal)));
    started.push(r);
    return r;
  };
  /** Start a run and wait until its output reaches this side. */
  const startRun = async () => {
    const r = start('some-branch', 'unit');
    await until(() => r.out.includes('stub started: some-branch unit'), 'the first log line');
    r.id = fs.readdirSync(path.join(box, '.tb')).find((f) => f.endsWith('.pid')).replace('.pid', '');
    return r;
  };
  const calls = () => (fs.existsSync(path.join(box, 'calls')) ? fs.readFileSync(path.join(box, 'calls'), 'utf8') : '');
  return { env, start, startRun, finish, alive, calls, file };
}

test('the start prints the run id and the log path on the box', opts, async (t) => {
  const box = makeBox(t);
  const run = await box.startRun();
  assert.match(run.err, new RegExp(`run ${run.id}\\b`));
  assert.ok(run.err.includes(`~/.tb/${run.id}.log`), run.err);
});

test('TERM stops only the local side; follow then takes the run to its exit code', opts, async (t) => {
  const box = makeBox(t);
  const run = await box.startRun();
  run.child.kill('SIGTERM');
  assert.equal(await run.exit, 143);
  await sleep(500);
  assert.ok(box.alive(run.id), 'the run on the box must continue after TERM');
  assert.match(run.err, new RegExp(`test-box\\.sh follow ${run.id}`));

  const follower = box.start('follow', run.id);
  await until(() => follower.out.includes('stub started'), 'the log from its first line');
  box.finish();
  assert.equal(await follower.exit, 7);
  await until(() => follower.out.includes('stub finished'), 'the last log line');
});

test('Ctrl-C stops the run on the box, from the first call and from follow', opts, async (t) => {
  for (const viaFollow of [false, true]) {
    const box = makeBox(t);
    const run = await box.startRun();
    let side = run;
    if (viaFollow) {
      side = box.start('follow', run.id);
      await until(() => side.out.includes('stub started'), 'the followed log');
    }
    side.child.kill('SIGINT');
    assert.equal(await side.exit, 130);
    await until(() => !box.alive(run.id), 'the run on the box to stop');
    assert.ok(!fs.existsSync(box.file(run.id, 'rc')), 'a stopped run has no exit code');
  }
});

test('follow ends with an error for a run that was stopped or never existed', opts, async (t) => {
  const box = makeBox(t);
  const run = await box.startRun();
  run.child.kill('SIGINT');
  await run.exit;
  await until(() => !box.alive(run.id), 'the run on the box to stop');
  const stopped = box.start('follow', run.id);
  assert.equal(await stopped.exit, 1);
  assert.match(stopped.err, /without an exit code/);

  const missing = box.start('follow', '20260101-000000-1');
  assert.equal(await missing.exit, 2);
  assert.match(missing.err, /no run 20260101-000000-1/);
});

test('follow refuses a malformed id before it contacts the box', opts, async (t) => {
  const box = makeBox(t);
  const bad = ['', 'unit', '20260101-000000', '20260101-000000-1;id', '$(id)', '../20260101-000000-1', '20260101-000000-1\n2', 'x20260101-000000-1'];
  for (const args of [[], ...bad.map((id) => [id]), ['20260101-000000-1', 'extra']]) {
    const r = box.start('follow', ...args);
    assert.equal(await r.exit, 2, JSON.stringify(args));
  }
  assert.equal(box.calls(), '');
});

test('a run that nobody follows for the set time stops, and follow says why', opts, async (t) => {
  const box = makeBox(t);
  box.env.TEST_BOX_UNFOLLOWED_STOP = '3';
  const run = await box.startRun();
  await sleep(5000);
  assert.ok(box.alive(run.id), 'a followed run must continue past the set time');
  run.child.kill('SIGTERM');
  assert.equal(await run.exit, 143);
  await sleep(500);
  assert.ok(box.alive(run.id), 'TERM alone must not stop the run');
  await until(() => !box.alive(run.id), 'the run nobody follows to stop');
  assert.ok(!fs.existsSync(box.file(run.id, 'rc')), 'a stopped run has no exit code');

  const late = box.start('follow', run.id);
  assert.equal(await late.exit, 1);
  assert.match(late.out, /nobody followed this run for 3 seconds/);
});

test('a follower whose connection dropped does not keep a quiet run alive', opts, async (t) => {
  const box = makeBox(t);
  box.env.TEST_BOX_UNFOLLOWED_STOP = '3';
  const run = await box.startRun();
  run.child.kill('SIGTERM');
  await run.exit;
  // sshd can hand tail a socket, and tail notices a closed socket only when it next writes to it.
  const dropped = spawn('tail', ['-n', '+1', '-f', box.file(run.id, 'log')], { stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => dropped.kill('SIGKILL'));
  await until(() => dropped.pid && dropped.stdout.readableLength > 0, 'the dropped follower to start');
  dropped.stdout.destroy();
  await until(() => !box.alive(run.id), 'the run nobody follows to stop');
});

test('a set time that is not a whole number is refused before the box is contacted', opts, async (t) => {
  const box = makeBox(t);
  for (const bad of ['0', '4h', '1;id', '-5']) {
    box.env.TEST_BOX_UNFOLLOWED_STOP = bad;
    assert.equal(await box.start('some-branch', 'unit').exit, 2, bad);
  }
  assert.equal(box.calls(), '');
});

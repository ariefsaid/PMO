// Self-tests for scripts/agent-git-shim/ — the dispatch guard binaries.
//
// Two mechanical rules live in this folder (AUDIT-rules-report.md rows 11 and 12):
//   - `git` refuses `git commit --no-verify` / `-n` (hook bypass) for Orca agent sessions;
//   - `pkill` / `killall` refuse name-based kills — kill by exact PID only (7 Oct killed 15
//     vite/vitest across projects; 25 Nov a worker pkill'ed by name again).
//
// Enforcement scope: the shims hold only shells that carry ORCA_AGENT_SESSION_ID (every Orca
// worker, sub-worker and the Director). Shells without it — the owner's own terminal — keep the
// escape hatch the git shim documents in its header, so wiring the folder onto PATH globally is
// safe.
//
// Each guard carries a mutation proof: a copy of the shim with the block neutered must let the
// forbidden action through, which is what proves these tests actually detect a broken guard
// (a suite that stays green while the guard is out is not a suite).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const shimDir = fileURLToPath(new URL('./agent-git-shim', import.meta.url));

const { ORCA_AGENT_SESSION_ID: _unused, ...processEnv } = process.env; // eslint-disable-line no-unused-vars

// Commit identity rides in the ENV, never in ~/.gitconfig: a fresh Linux box (or a runner
// container) has no global identity, so `git commit` dies with "Author identity unknown" (exit
// 128) and every case that asserts "the shim let this through" reads as a shim block — a false
// red that looks like a guard bug.
const gitIdentity = {
  GIT_AUTHOR_NAME: 'Shim Selftest',
  GIT_AUTHOR_EMAIL: 'shim-selftest@example.test',
  GIT_COMMITTER_NAME: 'Shim Selftest',
  GIT_COMMITTER_EMAIL: 'shim-selftest@example.test',
};
const humanEnv = { ...processEnv, ...gitIdentity };
const agentEnv = { ...humanEnv, ORCA_AGENT_SESSION_ID: 'shim-selftest-session' };

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function runShim(shimPath, args, env, cwd) {
  return spawnSync(shimPath, args, { env, cwd, encoding: 'utf8' });
}

function makeTempGitRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'agent-shim-git-'));
  const env = { ...humanEnv }; // identity is already in humanEnv — never from the box's gitconfig
  const git = (args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' });
  git(['init', '-q', '-b', 'main']);
  writeFileSync(join(dir, 'f'), '0');
  git(['add', 'f']);
  git(['commit', '-q', '-m', 'base']);
  return { dir, git, env };
}

const commitCount = (repo) => Number(repo.git(['rev-list', '--count', 'HEAD']).trim());

// A uniquely named killable process: name-based kill tests must only ever be able to match THIS
// process, never another session's (that is the very incident the shim exists for). A copied
// /bin/sleep gets SIGKILLed by macOS code-signing enforcement, so each instance is a copy of a
// tiny compiled sleeper, named uniquely — its kernel process name (p_comm) is the file name.
function compileSleeperTemplate(dir) {
  const c = join(dir, 'sleeper.c');
  writeFileSync(c, '#include <unistd.h>\nint main(void){for(;;){sleep(5);}return 0;}\n');
  const bin = join(dir, 'sleeper-template');
  for (const compiler of ['cc', 'gcc']) {
    const result = spawnSync(compiler, ['-o', bin, c], { encoding: 'utf8' });
    if (result.status === 0 && existsSync(bin)) return bin;
  }
  throw new Error('no C compiler (cc/gcc) available to build the unique sleeper process');
}

function spawnUniqueSleeper(dir) {
  const name = `pshim-${randomBytes(3).toString('hex')}`; // ≤15 chars: p_comm truncates at 15
  const bin = join(dir, name);
  const template = compileSleeperTemplate(dir);
  copyFileSync(template, bin);
  const proc = spawn(bin, [], { detached: true, stdio: 'ignore' });
  proc.unref();
  for (let i = 0; i < 100; i += 1) {
    try {
      process.kill(proc.pid, 0);
      return { name, pid: proc.pid };
    } catch {
      sleepSync(20);
    }
  }
  throw new Error(`sleeper ${name} never started`);
}

// The real kill tool, resolved the way a shell does it (`command -v`) over the PATH minus this
// shim's own folder — a global install puts the shim folder on PATH, and `command -v pkill` would
// then answer with the shim itself. The path is asked for, never assumed: /usr/bin is where Debian
// keeps psmisc and macOS keeps its own, but busybox images carry them in /bin.
function realKillTool(name) {
  const canonical = (dir) => {
    try { return realpathSync(dir); } catch { return dir; }
  };
  const selfDir = canonical(shimDir);
  const path = (processEnv.PATH ?? '')
    .split(':')
    .filter((dir) => dir && canonical(dir) !== selfDir)
    .join(':');
  const found = spawnSync('/bin/sh', ['-c', `command -v ${name}`], {
    env: { ...processEnv, PATH: path }, encoding: 'utf8',
  });
  const bin = found.status === 0 ? found.stdout.trim() : '';
  return bin && existsSync(bin) ? bin : null;
}

// Death/alive checks go through `pgrep -x <unique name>`, NOT through kill(pid, 0): a detached
// child that dies before this process reaps it still answers kill(pid, 0). `died` awaits (see
// there) so the child IS reaped, and the unique name can only ever match our own instance.
const pgrepName = (name) => spawnSync('pgrep', ['-x', name], { encoding: 'utf8' });

const alive = (name) => pgrepName(name).status === 0;

const died = async (name, withinMs = 5000) => {
  const end = Date.now() + withinMs;
  while (Date.now() < end) {
    if (!alive(name)) return true;
    // Await, never Atomics.wait: the signalled child stays a ZOMBIE until this process reaps it,
    // and a zombie keeps its name in the process table. macOS pgrep hides zombies, Linux pgrep
    // does not — so a blocked event loop read "still alive" only on Linux. Awaiting a timer lets
    // libuv's SIGCHLD handler reap the child, and the name disappears on both platforms.
    await delay(50);
  }
  return false;
};

const killExactPid = (pid) => {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
};

test('AC-SHIM-GIT-001: an agent session cannot commit with --no-verify', () => {
  const repo = makeTempGitRepo();
  try {
    const result = runShim(join(shimDir, 'git'), ['commit', '--no-verify', '-m', 'x'], agentEnv, repo.dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /no-verify/);
    assert.match(result.stderr, /blocked/i);
    assert.equal(commitCount(repo), 1);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-002: the short -n form is refused too', () => {
  const repo = makeTempGitRepo();
  try {
    const result = runShim(join(shimDir, 'git'), ['commit', '-n', '-m', 'x'], agentEnv, repo.dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /blocked/i);
    assert.equal(commitCount(repo), 1);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-003: benign git commands pass through to the real binary', () => {
  const repo = makeTempGitRepo();
  try {
    const result = runShim(join(shimDir, 'git'), ['status', '--porcelain'], agentEnv, repo.dir);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-004: a shell without ORCA_AGENT_SESSION_ID keeps the escape hatch', () => {
  const repo = makeTempGitRepo();
  try {
    writeFileSync(join(repo.dir, 'f'), '1');
    repo.git(['add', 'f']);
    const result = runShim(join(shimDir, 'git'), ['commit', '--no-verify', '-m', 'human'], humanEnv, repo.dir);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /blocked/i);
    assert.equal(commitCount(repo), 2);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-005: mutation proof — neutering the --no-v* case lets the bypass through', () => {
  const repo = makeTempGitRepo();
  const mutated = join(repo.dir, 'mutated-git');
  try {
    const source = readFileSync(join(shimDir, 'git'), 'utf8');
    assert.match(source, /--no-v\*\)/, 'shim no longer carries the --no-v* case — update this test');
    writeFileSync(mutated, source.replace('--no-v*)', '__mutation_never_matches__)'));
    chmodSync(mutated, 0o755);
    writeFileSync(join(repo.dir, 'f'), '1');
    repo.git(['add', 'f']);
    const result = runShim(mutated, ['commit', '--no-verify', '-m', 'mutated'], agentEnv, repo.dir);
    assert.equal(result.status, 0, `mutated shim still blocked: ${result.stderr}`);
    assert.equal(commitCount(repo), 2);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-PKILL-001: an agent session cannot pkill by name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-shim-pkill-'));
  const sleeper = spawnUniqueSleeper(dir);
  try {
    const result = runShim(join(shimDir, 'pkill'), [sleeper.name], agentEnv, dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /blocked/i);
    assert.match(result.stderr, /kill/);
    assert.ok(alive(sleeper.name), 'the shim must not have signalled the process');
  } finally {
    killExactPid(sleeper.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-PKILL-002: -f full-command patterns are refused as name-based kills', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-shim-pkill-'));
  const sleeper = spawnUniqueSleeper(dir);
  try {
    const result = runShim(join(shimDir, 'pkill'), ['-f', sleeper.name], agentEnv, dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /blocked/i);
    assert.ok(alive(sleeper.name));
  } finally {
    killExactPid(sleeper.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-PKILL-003: a shell without ORCA_AGENT_SESSION_ID reaches the real pkill', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-shim-pkill-'));
  const sleeper = spawnUniqueSleeper(dir);
  try {
    const result = runShim(join(shimDir, 'pkill'), ['-x', sleeper.name], humanEnv, dir);
    assert.equal(result.status, 0, `real pkill did not run: ${result.stderr}`);
    assert.ok(await died(sleeper.name), 'real pkill should have signalled the unique sleeper');
  } finally {
    killExactPid(sleeper.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-PKILL-004: mutation proof — a neutered pkill shim lets the name kill through', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-shim-pkill-'));
  const sleeper = spawnUniqueSleeper(dir);
  const mutated = join(dir, 'mutated-pkill');
  try {
    const realPkill = realKillTool('pkill');
    assert.ok(realPkill, 'no real pkill on PATH to prove the pass-through with');
    const source = readFileSync(join(shimDir, 'pkill'), 'utf8');
    assert.match(source, /exit 1/, 'pkill shim lost its block exit — update this test');
    writeFileSync(mutated, source.replace('exit 1', `exec ${realPkill} "$@"`));
    chmodSync(mutated, 0o755);
    const result = runShim(mutated, [sleeper.name], agentEnv, dir);
    assert.ok(await died(sleeper.name), `mutated shim still blocked the kill (status ${result.status})`);
  } finally {
    killExactPid(sleeper.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-PKILL-005: pass-through resolves the real binary by skipping the shim dir on PATH', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-shim-pkill-'));
  const fakeBin = join(dir, 'fakebin');
  try {
    mkdirSync(fakeBin);
    const fake = join(fakeBin, 'pkill');
    writeFileSync(fake, '#!/bin/sh\necho FAKE-PKILL-RAN\n');
    chmodSync(fake, 0o755);
    // Adversarial spellings of the shim dir ahead of the fake: //, a trailing slash, a duplicate.
    // Each is the same directory as the shim's own — none may hit the shim itself (a self-exec
    // would spin forever; the spawnSync timeout below turns that into a red, not a hang).
    const env = {
      ...humanEnv,
      PATH: `${shimDir}//:${shimDir}/:${shimDir}:${fakeBin}:${humanEnv.PATH}`,
    };
    const result = spawnSync(join(shimDir, 'pkill'), ['-x', 'anything'], {
      env, cwd: dir, encoding: 'utf8', timeout: 10000,
    });
    assert.ok(!result.error, `shim did not terminate cleanly: ${result.error}`);
    assert.equal(result.status, 0, `shim did not reach the next pkill on PATH: ${result.stderr}`);
    assert.match(result.stdout, /FAKE-PKILL-RAN/, 'shim must skip its own directory and exec the next real pkill');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-006: -n on subcommands other than commit passes through (F1)', () => {
  const repo = makeTempGitRepo();
  try {
    for (const args of [
      ['log', '-n', '1'],
      ['clean', '-n'],
      ['add', '-n', '.'],
      ['diff', '-n'],
      ['tag', '-n'],
      ['cherry-pick', '-n'],
      ['push', '-n'],
    ]) {
      const result = runShim(join(shimDir, 'git'), args, agentEnv, repo.dir);
      assert.doesNotMatch(result.stderr, /blocked/i, `git ${args.join(' ')} must not be refused`);
    }
    const log = runShim(join(shimDir, 'git'), ['log', '-n', '1'], agentEnv, repo.dir);
    assert.equal(log.status, 0, `git log -n 1 must succeed: ${log.stderr}`);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-007: clustered short flags containing n are refused on commit (F2)', () => {
  const repo = makeTempGitRepo();
  try {
    for (const args of [['commit', '-nm', 'x'], ['commit', '-anm', 'x'], ['commit', '-mn']]) {
      const result = runShim(join(shimDir, 'git'), args, agentEnv, repo.dir);
      assert.equal(result.status, 1, `git ${args.join(' ')} must be refused`);
      assert.match(result.stderr, /blocked/i);
    }
    assert.equal(commitCount(repo), 1);
    writeFileSync(join(repo.dir, 'f'), '1');
    repo.git(['add', 'f']);
    const benign = runShim(join(shimDir, 'git'), ['commit', '-am', 'benign'], agentEnv, repo.dir);
    assert.equal(benign.status, 0, `a cluster without n must pass: ${benign.stderr}`);
    assert.equal(commitCount(repo), 2);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-008: --no-v* abbreviations are refused on any subcommand (F2)', () => {
  const repo = makeTempGitRepo();
  try {
    for (const args of [['commit', '--no-verif', '-m', 'x'], ['commit', '--no-ver', '-m', 'x'], ['push', '--no-verify']]) {
      const result = runShim(join(shimDir, 'git'), args, agentEnv, repo.dir);
      assert.equal(result.status, 1, `git ${args.join(' ')} must be refused`);
      assert.match(result.stderr, /blocked/i);
    }
    assert.equal(commitCount(repo), 1);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-009: core.hooksPath is refused anywhere; benign -c passes (F2)', () => {
  const repo = makeTempGitRepo();
  try {
    for (const args of [
      ['-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'x'],
      ['-c', 'core.hooksPath=/dev/null', 'push', 'origin'],
      ['commit', '-c', 'core.hooksPath=/dev/null', '-m', 'x'],
    ]) {
      const result = runShim(join(shimDir, 'git'), args, agentEnv, repo.dir);
      assert.equal(result.status, 1, `git ${args.join(' ')} must be refused`);
      assert.match(result.stderr, /blocked/i);
    }
    assert.equal(commitCount(repo), 1);
    writeFileSync(join(repo.dir, 'f'), '1');
    repo.git(['add', 'f']);
    const benign = runShim(join(shimDir, 'git'), ['-c', 'color.ui=auto', 'commit', '-m', 'benign'], agentEnv, repo.dir);
    assert.equal(benign.status, 0, `a benign -c must pass: ${benign.stderr}`);
    assert.equal(commitCount(repo), 2);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-010: mutation proof — removing the commit scope refuses routine -n (F1 detector)', () => {
  const repo = makeTempGitRepo();
  const mutated = join(repo.dir, 'mutated-git-scope');
  try {
    const source = readFileSync(join(shimDir, 'git'), 'utf8');
    assert.match(source, /\[ "\$sub" = "commit" \]/, 'shim lost the commit scoping — update this test');
    // Simulate the F1 regression: the refusal no longer scoped to commit, so routine -n is refused.
    writeFileSync(mutated, source.replace('if [ "$sub" = "commit" ]; then', 'if true; then'));
    chmodSync(mutated, 0o755);
    const result = runShim(mutated, ['log', '-n', '1'], agentEnv, repo.dir);
    assert.match(result.stderr, /blocked/i, 'mutated shim did not catch the un-scoped -n refusal');
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-011: mutation proof — removing the cluster case lets -nm through (F2 detector)', () => {
  const repo = makeTempGitRepo();
  const mutated = join(repo.dir, 'mutated-git-cluster');
  try {
    const source = readFileSync(join(shimDir, 'git'), 'utf8');
    assert.match(source, /\*n\*\) refuse/, 'shim lost the cluster refusal — update this test');
    writeFileSync(mutated, source.replace('*n*) refuse ;;', '__mutation_never*) ;;'));
    chmodSync(mutated, 0o755);
    writeFileSync(join(repo.dir, 'f'), '1');
    repo.git(['add', 'f']);
    const result = runShim(mutated, ['commit', '-nm', 'mutated'], agentEnv, repo.dir);
    assert.equal(result.status, 0, `mutated shim still refused the cluster: ${result.stderr}`);
    assert.equal(commitCount(repo), 2);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-GIT-012: mutation proof — removing the hooksPath case lets the redirect through (F2 detector)', () => {
  const repo = makeTempGitRepo();
  const mutated = join(repo.dir, 'mutated-git-hooks');
  try {
    const source = readFileSync(join(shimDir, 'git'), 'utf8');
    assert.match(source, /\*core\.hooksPath\*\)/, 'shim lost the hooksPath case — update this test');
    writeFileSync(mutated, source.replace('*core.hooksPath*)', '__mutation_never_hooks__)'));
    chmodSync(mutated, 0o755);
    writeFileSync(join(repo.dir, 'f'), '1');
    repo.git(['add', 'f']);
    const result = runShim(mutated, ['-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'mutated'], agentEnv, repo.dir);
    assert.equal(result.status, 0, `mutated shim still refused hooksPath: ${result.stderr}`);
    assert.equal(commitCount(repo), 2);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-KILLALL-001: an agent session cannot killall by name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-shim-killall-'));
  const sleeper = spawnUniqueSleeper(dir);
  try {
    const result = runShim(join(shimDir, 'killall'), [sleeper.name], agentEnv, dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /blocked/i);
    assert.match(result.stderr, /kill/);
    assert.ok(alive(sleeper.name));
  } finally {
    killExactPid(sleeper.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-KILLALL-002: without the agent variable the real killall runs', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-shim-killall-'));
  const sleeper = spawnUniqueSleeper(dir);
  try {
    const realKillall = realKillTool('killall');
    if (!realKillall) return t.skip('killall not installed — dependency, not environment');
    const result = runShim(join(shimDir, 'killall'), [sleeper.name], humanEnv, dir);
    assert.equal(result.status, 0, `real killall did not run: ${result.stderr}`);
    assert.ok(await died(sleeper.name), 'real killall should have signalled the unique sleeper');
  } finally {
    killExactPid(sleeper.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('AC-SHIM-KILLALL-003: mutation proof — a neutered killall shim lets the name kill through', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-shim-killall-'));
  const sleeper = spawnUniqueSleeper(dir);
  const mutated = join(dir, 'mutated-killall');
  try {
    const realKillall = realKillTool('killall');
    if (!realKillall) return t.skip('killall not installed — dependency, not environment');
    const source = readFileSync(join(shimDir, 'killall'), 'utf8');
    assert.match(source, /exit 1/, 'killall shim lost its block exit — update this test');
    writeFileSync(mutated, source.replace('exit 1', `exec ${realKillall} "$@"`));
    chmodSync(mutated, 0o755);
    const result = runShim(mutated, [sleeper.name], agentEnv, dir);
    assert.ok(await died(sleeper.name), `mutated shim still blocked the kill (status ${result.status})`);
  } finally {
    killExactPid(sleeper.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

// Self-tests for scripts/setup-agent-shims.sh — the PATH wiring for the agent shims.
//
// The script syncs scripts/agent-git-shim/{git,pkill,killall} into $HOME/.orca/agent-shims and
// writes a managed PATH block into $HOME/.zshenv AND $HOME/.zprofile (zshenv alone loses on login
// shells: /etc/zprofile's path_helper re-prepends /usr/bin ahead of it — measured, not assumed).
// Every test runs the script with HOME pointed at a throwaway directory: this suite never touches
// the real home. The fresh-shell probes are the proof the wiring actually resolves the shims the
// way a newly spawned Orca worker would see it, with and without ORCA_AGENT_SESSION_ID.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./setup-agent-shims.sh', import.meta.url));
const shimNames = ['git', 'pkill', 'killall'];
const START = '# >>> agent-shims (scripts/setup-agent-shims.sh)';
const END = '# <<< agent-shims (scripts/setup-agent-shims.sh)';

const { ORCA_AGENT_SESSION_ID: _dropped, ...envWithoutAgentVar } = process.env; // eslint-disable-line no-unused-vars

const hasZsh = spawnSync('command', ['-v', 'zsh'], { shell: true }).status === 0;

function runSetup(args, home, env = process.env) {
  return spawnSync('bash', [script, ...args], { env: { ...env, HOME: home }, encoding: 'utf8' });
}

function freshHome() {
  return mkdtempSync(join(tmpdir(), 'agent-shims-home-'));
}

const markers = (file) => {
  if (!existsSync(file)) return { starts: 0, ends: 0, content: '' };
  const content = readFileSync(file, 'utf8');
  return { starts: content.split(START).length - 1, ends: content.split(END).length - 1, content };
};

const shimDir = (home) => join(home, '.orca', 'agent-shims');

test('AC-SETUP-001: install syncs the shims and writes one managed block per rc file', () => {
  const home = freshHome();
  try {
    const result = runSetup([], home);
    assert.equal(result.status, 0, result.stderr);
    for (const name of shimNames) {
      const shim = join(shimDir(home), name);
      assert.ok(existsSync(shim), `${name} not synced to the shim home`);
      assert.ok(statSync(shim).mode & 0o111, `${name} is not executable`);
    }
    for (const rc of ['.zshenv', '.zprofile']) {
      const m = markers(join(home, rc));
      assert.equal(m.starts, 1, `${rc} should hold exactly one start marker`);
      assert.equal(m.ends, 1, `${rc} should hold exactly one end marker`);
      assert.match(m.content, /\.orca\/agent-shims:\$PATH/);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-002: a second install is idempotent — still one block, shims intact', () => {
  const home = freshHome();
  try {
    assert.equal(runSetup([], home).status, 0);
    const before = markers(join(home, '.zshenv'));
    const shimBefore = readFileSync(join(shimDir(home), 'pkill'), 'utf8');
    const second = runSetup([], home);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(markers(join(home, '.zshenv')).starts, before.starts, 'duplicate block appended');
    assert.equal(markers(join(home, '.zprofile')).starts, 1, 'duplicate block appended to .zprofile');
    assert.equal(readFileSync(join(shimDir(home), 'pkill'), 'utf8'), shimBefore);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-003: --uninstall removes exactly the managed block and the shim dir', () => {
  const home = freshHome();
  try {
    const preExisting = '# my own precious alias\n';
    for (const rc of ['.zshenv', '.zprofile']) {
      writeFileSync(join(home, rc), preExisting);
    }
    assert.equal(runSetup([], home).status, 0);
    const result = runSetup(['--uninstall'], home);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!existsSync(shimDir(home)), 'shim dir should be gone');
    for (const rc of ['.zshenv', '.zprofile']) {
      const m = markers(join(home, rc));
      assert.equal(m.starts, 0, `${rc} still has a start marker`);
      assert.equal(m.ends, 0, `${rc} still has an end marker`);
      assert.ok(!/\.orca\/agent-shims/.test(m.content), `${rc} still references the shim dir`);
      assert.equal(m.content, preExisting, `${rc} pre-existing content must survive untouched`);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-004: uninstall on an uninstalled home is a clean no-op', () => {
  const home = freshHome();
  try {
    const result = runSetup(['--uninstall'], home);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-005: a fresh login shell with ORCA_AGENT_SESSION_ID resolves and blocks', (t) => {
  if (!hasZsh) t.skip('zsh not installed — dependency, not environment');
  const home = freshHome();
  try {
    assert.equal(runSetup([], home).status, 0);
    const probe = spawnSync(
      'zsh',
      ['-l', '-c', 'command -v pkill && pkill -f definitely-not-a-real-process-0123456789'],
      { env: { ...process.env, HOME: home }, encoding: 'utf8' },
    );
    assert.equal(probe.status, 1, `combined status ${probe.status}: ${probe.stderr}`);
    assert.equal(probe.stdout.trim(), join(shimDir(home), 'pkill'), 'login shell did not resolve the shim (path_helper buried it?)');
    assert.match(probe.stderr, /blocked/i);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-006: a fresh login shell without the agent variable runs the real pkill', (t) => {
  if (!hasZsh) t.skip('zsh not installed — dependency, not environment');
  const home = freshHome();
  try {
    assert.equal(runSetup([], home).status, 0);
    const probe = spawnSync(
      'zsh',
      ['-l', '-c', 'pkill -f definitely-not-a-real-process-0123456789; echo "status=$?"'],
      { env: { ...envWithoutAgentVar, HOME: home }, encoding: 'utf8' },
    );
    assert.doesNotMatch(probe.stdout + probe.stderr, /blocked/i, 'shim must pass through outside agent sessions');
    assert.match(probe.stdout, /status=1/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-007: the script --self-test passes inside an isolated HOME', () => {
  const home = freshHome();
  try {
    const result = spawnSync('bash', [script, '--self-test'], {
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, `self-test failed: ${result.stdout}\n${result.stderr}`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

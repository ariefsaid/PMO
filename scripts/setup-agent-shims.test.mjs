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
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./setup-agent-shims.sh', import.meta.url));
const repoShimDir = fileURLToPath(new URL('./agent-git-shim', import.meta.url));
const shimNames = ['git', 'pkill', 'killall'];
const START = '# >>> agent-shims (scripts/setup-agent-shims.sh) — managed block, do not edit >>>';
const END = '# <<< agent-shims (scripts/setup-agent-shims.sh) <<<';

const { ORCA_AGENT_SESSION_ID: _dropped, ...envWithoutAgentVar } = process.env; // eslint-disable-line no-unused-vars

const hasZsh = spawnSync('command', ['-v', 'zsh'], { shell: true }).status === 0;

function runSetup(args, home, env = process.env) {
  return spawnSync('bash', [script, ...args], { env: { ...env, HOME: home }, encoding: 'utf8' });
}

function freshHome() {
  return mkdtempSync(join(tmpdir(), 'agent-shims-home-'));
}

// A mutated script needs the repo layout around it: it derives the shim source dir from its own
// location, so a bare copy in the fake home cannot find scripts/agent-git-shim. Stage a real
// scripts/ tree and drop the transformed script into it.
function mutatedScript(home, transform) {
  const root = mkdtempSync(join(tmpdir(), 'agent-shims-mut-'));
  const scriptsDir = join(root, 'scripts');
  mkdirSync(scriptsDir, { recursive: true });
  cpSync(repoShimDir, join(scriptsDir, 'agent-git-shim'), { recursive: true });
  const mutated = join(scriptsDir, 'setup-agent-shims.sh');
  writeFileSync(mutated, transform(readFileSync(script, 'utf8')));
  chmodSync(mutated, 0o755);
  return {
    mutated,
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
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

test('AC-SETUP-005: a fresh login shell with ORCA_AGENT_SESSION_ID resolves and blocks', () => {
  assert.ok(hasZsh, 'zsh is required for the fresh login-shell proof');
  const home = freshHome();
  try {
    assert.equal(runSetup([], home).status, 0);
    const probe = spawnSync(
      'zsh',
      ['-l', '-c', 'command -v pkill && pkill -f definitely-not-a-real-process-0123456789'],
      { env: { ...process.env, HOME: home, ORCA_AGENT_SESSION_ID: 'agent-shim-proof' }, encoding: 'utf8' },
    );
    assert.equal(probe.status, 1, `combined status ${probe.status}: ${probe.stderr}`);
    assert.equal(probe.stdout.trim(), join(shimDir(home), 'pkill'), 'login shell did not resolve the shim (path_helper buried it?)');
    assert.match(probe.stderr, /blocked/i);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-006: a fresh login shell without the agent variable runs the real pkill', () => {
  assert.ok(hasZsh, 'zsh is required for the fresh login-shell proof');
  const home = freshHome();
  try {
    assert.equal(runSetup([], home).status, 0);
    const probe = spawnSync(
      'zsh',
      ['-l', '-c', 'pkill -f "[d]efinitely-not-a-real-process-0123456789"; echo "status=$?"'],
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

test('AC-SETUP-008: --uninstall refuses an unterminated marker and changes nothing (F3)', () => {
  const home = freshHome();
  try {
    const broken = `PRE\n\n${START}\nUSERLINE stays\n`;
    writeFileSync(join(home, '.zshenv'), broken);
    const before = readFileSync(join(home, '.zshenv'), 'utf8');
    const result = runSetup(['--uninstall'], home);
    assert.equal(result.status, 1, `uninstall must refuse: ${result.stdout}`);
    assert.match(result.stderr, /refus/i);
    assert.equal(readFileSync(join(home, '.zshenv'), 'utf8'), before, 'the file must be untouched');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-009: mutation proof — a refusal-less uninstall eats user lines after the marker (F3 detector)', () => {
  const home = freshHome();
  try {
    const broken = `PRE\n\n${START}\nUSERLINE stays\n`;
    writeFileSync(join(home, '.zshenv'), broken);
    const { mutated, cleanup } = mutatedScript(home, (source) => {
      assert.match(source, /if \[ "\$rc" -eq 0 \]; then return 0; fi\n {2}return 1/, 'uninstall lost its refusal gate — update this test');
      // Neuter the refusal LOGIC (not the wording): validation always passes.
      return source.replace('if [ "$rc" -eq 0 ]; then return 0; fi\n  return 1', 'return 0');
    });
    try {
      spawnSync('bash', [mutated, '--uninstall'], {
        env: { ...process.env, HOME: home },
        encoding: 'utf8',
      });
      const after = readFileSync(join(home, '.zshenv'), 'utf8');
      assert.ok(!after.includes('USERLINE stays'), 'mutated script must have eaten the user line (proves the refusal is detected)');
    } finally {
      cleanup();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-010: install with a broken marker aborts before syncing anything (F6)', () => {
  const home = freshHome();
  try {
    writeFileSync(join(home, '.zshenv'), `PRE\n\n${START}\nno end marker\n`);
    const result = runSetup([], home);
    assert.equal(result.status, 1, `install must refuse: ${result.stdout}`);
    assert.match(result.stderr, /refus/i);
    assert.ok(!existsSync(shimDir(home)), 'no shim may be synced when a marker is broken (no partial state)');
    assert.ok(!existsSync(join(home, '.zprofile')), 'the healthy rc file must stay untouched');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-011: mutation proof — validation-disabled install syncs despite the broken marker (F6 detector)', () => {
  const home = freshHome();
  try {
    writeFileSync(join(home, '.zshenv'), `PRE\n\n${START}\nno end marker\n`);
    const { mutated, cleanup } = mutatedScript(home, (source) => {
      assert.match(source, /validate_rc_files \|\| return 1/, 'install lost its validation gate — update this test');
      // Simulate "no validation anywhere": the gate AND ensure_block's own guard are both out.
      return source
        .replaceAll('validate_rc_files || return 1', 'true')
        .replace(
          /grep -qF "\$END" "\$file" \|\| \{ echo "✗ \$file has a start marker without its end marker[^}]*\}/,
          'true',
        );
    });
    try {
      const result = spawnSync('bash', [mutated], {
        env: { ...process.env, HOME: home },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, `mutated install failed outright: ${result.stderr}`);
      assert.ok(existsSync(shimDir(home)), 'mutated install must have synced (proves the gate is detected)');
    } finally {
      cleanup();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-012: --check reports in-sync, drift, and missing installs', () => {
  const home = freshHome();
  try {
    const missing = runSetup(['--check'], home);
    assert.equal(missing.status, 1);
    assert.match(missing.stdout + missing.stderr, /not installed/i);

    assert.equal(runSetup([], home).status, 0);
    const inSync = runSetup(['--check'], home);
    assert.equal(inSync.status, 0, inSync.stderr);
    assert.match(inSync.stdout, /match/i);

    const pkillCopy = join(shimDir(home), 'pkill');
    writeFileSync(pkillCopy, readFileSync(pkillCopy, 'utf8') + '\n# drift\n');
    const drifted = runSetup(['--check'], home);
    assert.equal(drifted.status, 1, 'drift must be reported');
    assert.match(drifted.stdout + drifted.stderr, /drift/i);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('AC-SETUP-013: mutation proof — a blind --check misses drift (drift detector)', () => {
  const home = freshHome();
  try {
    assert.equal(runSetup([], home).status, 0);
    const pkillCopy = join(shimDir(home), 'pkill');
    writeFileSync(pkillCopy, readFileSync(pkillCopy, 'utf8') + '\n# drift\n');
    const source = readFileSync(script, 'utf8');
    assert.match(source, /cmp -s/, '--check lost its comparison — update this test');
    const { mutated, cleanup } = mutatedScript(home, (src) =>
      src.replace('cmp -s', 'true "$src_dir" "$shim_home"'),
    );
    try {
      const result = spawnSync('bash', [mutated, '--check'], {
        env: { ...process.env, HOME: home },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, 'mutated --check must miss the drift (proves cmp is detected)');
    } finally {
      cleanup();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

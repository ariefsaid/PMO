/**
 * parallel-infra.test.mjs — proves the parallel-agent infra scripts actually work:
 * the shared flock core (scripts/lib/flock-run.sh + its three wrappers) and
 * scripts/renumber-migration.sh.
 *
 * Run:  node --test scripts/parallel-infra.test.mjs
 *
 * Everything here uses TEMP lock paths and TEMP git repos — it never touches the
 * real ~/.pmo-*.lock files, the shared Supabase DB, or the real repo.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url));
const DB_LOCK = path.join(SCRIPTS, 'with-db-lock.sh');
const E2E_LOCAL = path.join(SCRIPTS, 'e2e-local.sh');
const FLOCK_RUN = path.join(SCRIPTS, 'lib/flock-run.sh');
const NET_LOCK = path.join(SCRIPTS, 'lib/net-lock.sh');
const TEST_LOCK = path.join(SCRIPTS, 'with-test-lock.sh');
const RENUMBER = path.join(SCRIPTS, 'renumber-migration.sh');

const withTemp = (prefix, fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

/** Async variant — a sync `finally` would delete the dir before the body awaits. */
const withTempAsync = async (prefix, fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

/** Run a lock wrapper as a child process, returning the spawned handle. */
const spawnLocked = (script, lockPath, env, cmd) =>
  spawn('bash', [script, ...cmd], {
    env: { ...process.env, ...env, PMO_DB_LOCK: lockPath, PMO_TEST_LOCK: lockPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const waitFor = (child) =>
  new Promise((resolve) => {
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stderr }));
  });

/**
 * Resolve once the wrapper has ACTUALLY taken the lock (it says so on stderr).
 *
 * A fixed `setTimeout` settle is not good enough here: these tests exist for a
 * loaded machine, and on a loaded machine a 150ms head start is not a guarantee —
 * the "first" holder can lose the race and the ordering assertion fails for a
 * reason that has nothing to do with the lock. Waiting for the real acquisition
 * signal makes the ordering deterministic instead of probable.
 *
 * Bounded, so a genuinely broken lock fails the test instead of hanging it.
 */
const waitUntilAcquired = (child, timeoutMs = 10_000) =>
  new Promise((resolve, reject) => {
    let seen = '';
    const timer = setTimeout(
      () => reject(new Error(`lock not acquired within ${timeoutMs}ms; stderr so far: ${seen}`)),
      timeoutMs,
    );
    child.stderr.on('data', (d) => {
      seen += d;
      if (/ACQUIRED/.test(seen)) {
        clearTimeout(timer);
        resolve(seen);
      }
    });
    child.on('close', () => {
      clearTimeout(timer);
      reject(new Error(`process exited before acquiring the lock; stderr: ${seen}`));
    });
  });

// ── The lock actually excludes ────────────────────────────────────────────────
// Two holders each append START/END markers. If the lock works the sequence is
// strictly A-start A-end B-start B-end (or B before A) — never interleaved.
// Asserting on ORDER, not on sleep duration, is what makes this a real proof.
test('flock core serialises two concurrent holders (no interleaving)', async () => {
  await withTempAsync('pmo-lock-excl-', async (dir) => {
    const lock = path.join(dir, 'the.lock');
    const log = path.join(dir, 'order.log');
    // 1.5s hold: long enough that the waiter's reported wait rounds to >=1s, so
    // the "did it actually block?" assertion below is meaningful.
    const body = (tag) =>
      `printf '${tag}-start\\n' >> ${log}; sleep 1.5; printf '${tag}-end\\n' >> ${log}`;

    const a = spawnLocked(DB_LOCK, lock, {}, ['bash', '-c', body('A')]);
    const aDone = waitFor(a); // attach before awaiting, so no stderr is missed
    // Wait for A to REALLY hold the lock before starting B — then B provably
    // contends, and "A first" is a fact rather than a hope.
    await waitUntilAcquired(a);
    const b = spawnLocked(DB_LOCK, lock, {}, ['bash', '-c', body('B')]);
    const bDone = waitFor(b);

    const [ra, rb] = await Promise.all([aDone, bDone]);
    assert.equal(ra.code, 0, `holder A failed: ${ra.stderr}`);
    assert.equal(rb.code, 0, `holder B failed: ${rb.stderr}`);

    const seq = fs.readFileSync(log, 'utf8').trim().split('\n');
    assert.deepEqual(seq, ['A-start', 'A-end', 'B-start', 'B-end'],
      `holders interleaved — the lock did not exclude. Got: ${seq.join(' ')}`);
    // And B must report that it waited.
    assert.match(rb.stderr, /ACQUIRED \(waited [1-9]/,
      'B should report a non-zero wait; it seems not to have contended');
  });
});

test('the test lock admits PMO_TEST_LOCK_SLOTS holders at once and makes the next one wait', async () => {
  await withTempAsync('pmo-lock-slots-', async (dir) => {
    const lock = path.join(dir, 'test.lock');
    const hold = ['bash', '-c', 'sleep 1.5'];
    const env = { PMO_TEST_LOCK_SLOTS: '2' };
    const a = spawnLocked(TEST_LOCK, lock, env, hold);
    const b = spawnLocked(TEST_LOCK, lock, env, hold);
    const aDone = waitFor(a); const bDone = waitFor(b);
    await Promise.all([waitUntilAcquired(a), waitUntilAcquired(b)]); // both in at once: 2 slots
    const c = spawnLocked(TEST_LOCK, lock, env, hold);
    const cDone = waitFor(c);
    const [ra, rb, rc] = await Promise.all([aDone, bDone, cDone]);
    for (const r of [ra, rb, rc]) assert.equal(r.code, 0, r.stderr);
    assert.match(ra.stderr + rb.stderr, /ACQUIRED \(waited 0s\)[\s\S]*ACQUIRED \(waited 0s\)/, 'both first holders should get a slot immediately');
    assert.match(rc.stderr, /ACQUIRED \(waited [1-9]/, 'the third holder should wait for a free slot');
  });
});

// ── #2217: a database-lock holder never queues behind a unit run ──────────────
// Lock order is db (outer) → test (inner), so a DB job holds the database while it waits here.
// With a single slot it waited behind a unit run doing no DB work — and every other DB job on the
// machine waited behind it. A caller that already holds the DB lock (PMO_DB_LOCK_HELD) therefore
// gets at least two slots, however few it asked for.
test('the test lock gives a DB-lock holder its own slot, so it never queues behind a unit job', async () => {
  await withTempAsync('pmo-lock-dbheld-', async (dir) => {
    const lock = path.join(dir, 'test.lock');
    const unit = spawnLocked(TEST_LOCK, lock, { PMO_TEST_LOCK_SLOTS: '1' }, ['sleep', '5']);
    const unitDone = waitFor(unit);
    await waitUntilAcquired(unit); // slot 0 is provably held before the DB job asks for a slot
    assert.ok(fs.existsSync(`${lock}.holder`),
      'the unit holder should leave a holder record naming its command');

    const dbJob = spawnLocked(TEST_LOCK, lock, {
      PMO_TEST_LOCK_SLOTS: '1',
      PMO_DB_LOCK_HELD: '1',
      PMO_TEST_LOCK_TIMEOUT: '10',
    }, ['true']);
    const { code, stderr } = await waitFor(dbJob);
    assert.equal(code, 0, `a DB-lock holder must start at once, not time out behind the unit run: ${stderr}`);
    assert.match(stderr, /ACQUIRED \(waited 0s\)/,
      `the DB-lock holder should not have queued for slot 0: ${stderr}`);
    assert.equal(unit.exitCode, null,
      'the job must have started because it had its own slot, not because the unit job finished');
    assert.ok(!fs.existsSync(`${lock}.1.holder`),
      'a released job must remove its own holder record');

    unit.kill('SIGKILL');
    await unitDone;
  });
});

test('without the DB lock a one-slot job still waits behind the unit job holding slot 0', async () => {
  await withTempAsync('pmo-lock-unitwait-', async (dir) => {
    const lock = path.join(dir, 'test.lock');
    const unit = spawnLocked(TEST_LOCK, lock, { PMO_TEST_LOCK_SLOTS: '1' }, ['sleep', '5']);
    const unitDone = waitFor(unit);
    await waitUntilAcquired(unit);

    const queued = spawnLocked(TEST_LOCK, lock, {
      PMO_TEST_LOCK_SLOTS: '1',
      PMO_TEST_LOCK_TIMEOUT: '1',
    }, ['true']);
    const { code, stderr } = await waitFor(queued);
    assert.equal(code, 75, `a unit job without the DB lock must keep its slot count and wait: ${stderr}`);
    assert.match(stderr, /gave up after/);
    assert.equal(unit.exitCode, null, 'the unit job must still be holding slot 0');

    unit.kill('SIGKILL');
    await unitDone;
  });
});

// ── Timeout path returns 75 (EX_TEMPFAIL) ─────────────────────────────────────
test('lock timeout exits 75 (EX_TEMPFAIL) instead of blocking forever', async () => {
  await withTempAsync('pmo-lock-timeout-', async (dir) => {
    const lock = path.join(dir, 'the.lock');
    const holder = spawnLocked(DB_LOCK, lock, {}, ['sleep', '5']);
    const holderDone = waitFor(holder);
    await waitUntilAcquired(holder); // the loser must contend, not race the holder

    const loser = spawnLocked(DB_LOCK, lock, { PMO_DB_LOCK_TIMEOUT: '1' }, ['true']);
    const { code, stderr } = await waitFor(loser);
    assert.equal(code, 75, 'timeout must exit 75/EX_TEMPFAIL');
    assert.match(stderr, /gave up after/);

    holder.kill('SIGKILL');
    await holderDone;
  });
});

// ── Re-entrancy: the held-var reaches the child ───────────────────────────────
// This is what stops a self-wrapping script (scripts/m365-race-probe.sh) from
// re-acquiring its own outer hold and deadlocking against itself.
test('wrapper exports its *_LOCK_HELD var into the child environment', async () => {
  await withTempAsync('pmo-lock-held-', async (dir) => {
    const lock = path.join(dir, 'the.lock');
    const out = execFileSync('bash', [DB_LOCK, 'bash', '-c', 'echo "held=${PMO_DB_LOCK_HELD:-unset}"'],
      { env: { ...process.env, PMO_DB_LOCK: lock }, encoding: 'utf8' });
    assert.match(out, /held=1/, 'PMO_DB_LOCK_HELD must be exported so self-wraps skip re-locking');
  });
});

test('AC-822-002: e2e-local reuses an inherited DB lock without re-acquiring it', () => {
  withTemp('pmo-e2e-lock-held-', (dir) => {
    const scriptsDir = path.join(dir, 'scripts');
    const fakeBin = path.join(dir, 'fake-bin');
    fs.mkdirSync(path.join(scriptsDir, 'lib'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'pmo-portal'), { recursive: true });
    fs.mkdirSync(fakeBin);

    const copies = [
      [E2E_LOCAL, path.join(scriptsDir, 'e2e-local.sh')],
      [DB_LOCK, path.join(scriptsDir, 'with-db-lock.sh')],
      [FLOCK_RUN, path.join(scriptsDir, 'lib/flock-run.sh')],
      [NET_LOCK, path.join(scriptsDir, 'lib/net-lock.sh')],
    ];
    for (const [source, destination] of copies) {
      fs.copyFileSync(source, destination);
      fs.chmodSync(destination, 0o755);
    }

    const writeCommand = (name, content) => {
      const command = path.join(fakeBin, name);
      fs.writeFileSync(command, `#!/usr/bin/env bash\n${content}\n`);
      fs.chmodSync(command, 0o755);
    };
    writeCommand('docker', "printf '1\\n'");
    writeCommand('supabase', [
      "printf \"API_URL='http://127.0.0.1:54321'\\n\"",
      "printf \"ANON_KEY='stub-anon'\\n\"",
      "printf \"SERVICE_ROLE_KEY='stub-service'\\n\"",
    ].join('\n'));

    const log = path.join(dir, 'npx.log');
    writeCommand('npx', 'printf \'%s\\n\' "$*" >> "$E2E_NPX_LOG"');

    const result = spawnSync('bash', [path.join(scriptsDir, 'with-db-lock.sh'), path.join(scriptsDir, 'e2e-local.sh')], {
      cwd: dir,
      env: {
        ...process.env,
        HOME: dir,
        PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
        PMO_DB_LOCK: path.join(dir, 'db.lock'),
        PMO_DB_LOCK_TIMEOUT: '1',
        E2E_NPX_LOG: log,
      },
      encoding: 'utf8',
      timeout: 15_000,
    });

    assert.equal(result.status, 0,
      `e2e-local should complete under its inherited DB hold; exit=${result.status}, stderr=${result.stderr}`);
    assert.equal((result.stderr.match(/ACQUIRED/g) ?? []).length, 1,
      `only the outer wrapper should acquire the DB lock; stderr=${result.stderr}`);
    // The two lanes run in that order at those worker counts. Each also needs its OWN --output dir:
    // Playwright clears outputDir per invocation, so a shared one makes phase 2 delete phase 1's
    // trace/video/error-context (#1870) — and both must stay under ONE root, the dir CI uploads.
    const lanes = fs.readFileSync(log, 'utf8').trim().split('\n').map((line) => {
      const flag = (name) => (line.match(new RegExp(`--${name}=(\\S+)`)) ?? [])[1];
      return { project: flag('project'), workers: flag('workers'), output: flag('output') };
    });
    assert.deepEqual(lanes.map(({ project, workers }) => [project, workers]),
      [['chromium', '2'], ['serial', '1']],
      `unexpected lanes: ${JSON.stringify(lanes)}`);
    assert.ok(lanes.every(lane => lane.output),
      `each lane needs an --output dir, otherwise phase 2 wipes phase 1's evidence: ${JSON.stringify(lanes)}`);
    assert.deepEqual(lanes.map(lane => path.basename(lane.output)), ['chromium', 'serial']);
    assert.equal(path.dirname(lanes[0].output), path.dirname(lanes[1].output),
      'both lanes stay under the single root CI uploads');
  });
});

// ── #2638: the seed-state preflight must not straddle lock holds ──────────────
// A no-reset run's preflight reads seed state that any SIBLING hold (another worktree's reset or an
// E2E_SECOND_ORG move) can invalidate between the caller's own reset hold and this hold — so a clean
// reset could be followed by "seed org missing" with nothing wrong in the app. The script must
// recover with a reset INSIDE its own hold (one ACQUIRED), and when the seed still fails, the error
// must name the org it looked for and the DB it queried.
/**
 * Copy e2e-local.sh + the lock scripts into a temp checkout and stub docker/supabase/npx, like the
 * AC-822-002 test above. `seedQuery` prints the preflight count ("1" = seed org present);
 * `onDbReset` runs when the script invokes `supabase db reset` (the in-hold recovery).
 */
const spawnE2EUnderDbLock = (dir, { seedQuery, onDbReset, args = [], npx, env = {} }) => {
  const scriptsDir = path.join(dir, 'scripts');
  const fakeBin = path.join(dir, 'fake-bin');
  fs.mkdirSync(path.join(scriptsDir, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pmo-portal'), { recursive: true });
  fs.mkdirSync(fakeBin);
  for (const [source, destination] of [
    [E2E_LOCAL, path.join(scriptsDir, 'e2e-local.sh')],
    [DB_LOCK, path.join(scriptsDir, 'with-db-lock.sh')],
    [FLOCK_RUN, path.join(scriptsDir, 'lib/flock-run.sh')],
    [NET_LOCK, path.join(scriptsDir, 'lib/net-lock.sh')],
  ]) {
    fs.copyFileSync(source, destination);
    fs.chmodSync(destination, 0o755);
  }
  const writeCommand = (name, content) => {
    const command = path.join(fakeBin, name);
    fs.writeFileSync(command, `#!/usr/bin/env bash\n${content}\n`);
    fs.chmodSync(command, 0o755);
  };
  writeCommand('docker', seedQuery);
  writeCommand('supabase', [
    `if [ "$1" = db ] && [ "$2" = reset ]; then\n${onDbReset}\nexit 0\nfi`,
    "printf \"API_URL='http://127.0.0.1:54321'\\n\"",
    "printf \"ANON_KEY='stub-anon'\\n\"",
    "printf \"SERVICE_ROLE_KEY='stub-service'\\n\"",
  ].join('\n'));
  const log = path.join(dir, 'npx.log');
  writeCommand('npx', npx ?? `printf '%s\\n' "$*" >> "\${E2E_NPX_LOG:-${log}}"`);
  // The COPIED script (like AC-822-002), so $REPO resolves to the temp checkout: the real script
  // would find the real repo's affected-e2e.mjs and import the app's node_modules.
  return spawnSync('bash', [path.join(scriptsDir, 'with-db-lock.sh'), path.join(scriptsDir, 'e2e-local.sh'), ...args], {
    cwd: dir,
    env: {
      ...process.env,
      HOME: dir,
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
      PMO_DB_LOCK: path.join(dir, 'db.lock'),
      PMO_DB_LOCK_TIMEOUT: '1',
      E2E_NPX_LOG: log,
      ...env,
    },
    encoding: 'utf8',
    timeout: 15_000,
  });
};

// AC-CTM-017: the build lane serves the app over https, and GoTrue drops its consent page without an answer when the stack
// still announces the committed http site_url. The run must name that setting before the browser meets it.
test('e2e-local names a stack that announces an http site_url to the https build', () => {
  const run = (siteUrl, server) => withTemp('pmo-e2e-site-url-', (dir) => spawnE2EUnderDbLock(dir, {
    seedQuery: `case " $* " in *GOTRUE_SITE_URL*) echo "${siteUrl}";; *) echo 1;; esac`,
    onDbReset: '', env: { E2E_SERVER: server },
  }).stderr);
  assert.match(run('http://127.0.0.1:3000', 'build'), /site_url http:\/\/127\.0\.0\.1:3000.*slot-auth-config\.sh/);
  assert.doesNotMatch(run('https://127.0.0.1:3000', 'build'), /site_url/);
  assert.doesNotMatch(run('http://127.0.0.1:3000', 'dev'), /site_url/);
});

// #2638: a sibling's reset/move between the caller's reset hold and the preflight made a clean
// reset's run report "seed org missing" and never start Playwright. The preflight must recover
// inside its own hold — same lock, no second acquisition — and reach both Playwright lanes.
test('#2638: a seed-state miss recovers with a reset inside the SAME lock hold and reaches Playwright', () => {
  withTemp('pmo-e2e-seed-recover-', (dir) => {
    const state = path.join(dir, 'seed.state');
    fs.writeFileSync(state, 'missing\n'); // preflight count: seed org absent until a reset seeds it
    const result = spawnE2EUnderDbLock(dir, {
      seedQuery: `grep -q seeded ${state} && echo 1 || echo 0`,
      onDbReset: `echo seeded > ${state}`,
    });
    assert.equal(result.status, 0,
      `a missing seed org must recover in-hold, not fail the run: exit=${result.status}, stderr=${result.stderr}`);
    assert.match(result.stderr, /seed org .* not found in .*supabase_db_pmo-portal/,
      `the recovery should be announced loudly: stderr=${result.stderr}`);
    assert.equal((result.stderr.match(/ACQUIRED/g) ?? []).length, 1,
      `the recovery reset must run inside the SAME hold — exactly one acquisition: stderr=${result.stderr}`);
    const lanes = fs.readFileSync(path.join(dir, 'npx.log'), 'utf8').trim().split('\n')
      .map((line) => (line.match(/--project=(\S+)/) ?? [])[1]);
    assert.deepEqual(lanes, ['chromium', 'serial'],
      `after recovery both Playwright lanes must run: ${JSON.stringify(lanes)}`);
  });
});

// #2638: when the seed still fails after the in-hold reset, the error must say which org was
// wanted and which DB was queried (and name the run holding the DB), so the failure names its
// evidence instead of a vague "seed org missing".
test('#2638: a seed the in-hold reset cannot fix fails with the org, the DB and the query named', () => {
  withTemp('pmo-e2e-seed-error-', (dir) => {
    const result = spawnE2EUnderDbLock(dir, {
      seedQuery: 'echo 0', // the seed never produces the org, not even after the recovery reset
      onDbReset: ':',
    });
    assert.notEqual(result.status, 0, 'a seed that stays broken must fail the run');
    for (const [what, pattern] of [
      ['the org it looked for', /00000000-0000-0000-0000-000000000001/],
      ['the DB it queried', /supabase_db_pmo-portal/],
      ['the query it ran', /select count\(\*\) from public\.organizations/],
      ['the run holding the DB', /pid=\d+/],
    ]) {
      assert.match(result.stderr, pattern, `the preflight error must name ${what}: stderr=${result.stderr}`);
    }
  });
});

test('the test lock is a SEPARATE lock from the db lock (they must not block each other)', async () => {
  await withTempAsync('pmo-lock-sep-', async (dir) => {
    const dbLock = path.join(dir, 'db.lock');
    const testLock = path.join(dir, 'test.lock');
    // Hold the db lock, then take the test lock with a short timeout. A shared
    // lockfile would time out (75); separate locks succeed immediately.
    const holder = spawn('bash', [DB_LOCK, 'sleep', '5'],
      { env: { ...process.env, PMO_DB_LOCK: dbLock }, stdio: ['ignore', 'pipe', 'pipe'] });
    const holderDone = waitFor(holder);
    await waitUntilAcquired(holder); // db lock is provably held before we probe

    const other = spawn('bash', [TEST_LOCK, 'true'], {
      env: { ...process.env, PMO_TEST_LOCK: testLock, PMO_TEST_LOCK_TIMEOUT: '2' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const { code } = await waitFor(other);
    assert.equal(code, 0, 'test lock must be independent of the db lock');

    holder.kill('SIGKILL');
    await holderDone;
  });
});

// ── renumber-migration.sh ─────────────────────────────────────────────────────
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

/** A throwaway repo with two migrations and one doc referencing the first. */
const makeRepo = (dir) => {
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  fs.mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'supabase/tests'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  // pgTAP files DELIBERATELY reuse migration prefixes (0034/0052/0066 pre-exist in
  // the real repo and are tolerated — test files have no ordering semantics). The
  // sweep must not touch them.
  fs.writeFileSync(path.join(dir, 'supabase/tests/0050_unrelated_rls.test.sql'),
    '-- see 0050_unrelated_rls.test.sql\n');
  fs.writeFileSync(path.join(dir, 'supabase/migrations/0050_add_widgets.sql'), '-- widgets\n');
  fs.writeFileSync(path.join(dir, 'supabase/migrations/0051_add_gadgets.sql'), '-- gadgets\n');
  // A doc referencing the migration in FILENAME form (auto-rewritten) and in
  // BARE form (advisory only).
  fs.writeFileSync(path.join(dir, 'docs.md'),
    'See 0050_add_widgets.sql for widgets.\nReversibility: revert migration 0050 by hand.\nADR 0050 is unrelated prose.\n');
  fs.copyFileSync(path.join(SCRIPTS, 'check-migration-collisions.sh'),
    path.join(dir, 'scripts/check-migration-collisions.sh'));
  fs.chmodSync(path.join(dir, 'scripts/check-migration-collisions.sh'), 0o755);
  fs.copyFileSync(RENUMBER, path.join(dir, 'scripts/renumber-migration.sh'));
  fs.chmodSync(path.join(dir, 'scripts/renumber-migration.sh'), 0o755);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'init');
  return dir;
};

// spawnSync, not execFileSync: execFileSync only surfaces stderr on FAILURE, and
// the success path here has assertions about its advisory stderr output.
const runRenumber = (dir, oldP, newP) => {
  const r = spawnSync('bash', ['scripts/renumber-migration.sh', oldP, newP],
    { cwd: dir, encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
};

test('renumber renames the migration and rewrites filename-form references', () => {
  withTemp('pmo-renumber-ok-', (dir) => {
    makeRepo(dir);
    const { code, stderr } = runRenumber(dir, '0050', '0052');
    assert.equal(code, 0, `expected success, got ${code}: ${stderr}`);

    assert.ok(fs.existsSync(path.join(dir, 'supabase/migrations/0052_add_widgets.sql')),
      'renamed file should exist');
    assert.ok(!fs.existsSync(path.join(dir, 'supabase/migrations/0050_add_widgets.sql')),
      'old file should be gone');

    const docs = fs.readFileSync(path.join(dir, 'docs.md'), 'utf8');
    assert.match(docs, /0052_add_widgets\.sql/, 'filename-form ref must be rewritten');
    assert.doesNotMatch(docs, /0050_add_widgets\.sql/, 'old filename-form ref must not survive');
    // Bare form is deliberately left alone, and surfaced as advisory.
    assert.match(docs, /revert migration 0050 by hand/, 'bare form must NOT be auto-rewritten');
    assert.match(stderr, /REVIEW/, 'bare-form refs should be reported for human review');
  });
});

// MUTATION CHECK — break the sweep and the guard MUST go red. A guard that stays
// green while the rewrite is a no-op is the exact T6 failure this script exists
// to prevent, so it is tested directly rather than assumed.
test('renumber FAILS LOUDLY when the reference sweep silently does nothing', () => {
  withTemp('pmo-renumber-mutant-', (dir) => {
    makeRepo(dir);
    const script = path.join(dir, 'scripts/renumber-migration.sh');
    const src = fs.readFileSync(script, 'utf8');
    // Neuter the rewrite (simulates the zsh word-split no-op) while leaving the
    // guard intact.
    const mutated = src.replace(/^\s*sed -E "s\/.*$/m, '  : # sabotaged rewrite');
    assert.notEqual(mutated, src, 'mutation did not apply — test would be vacuous');
    fs.writeFileSync(script, mutated);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'sabotage');

    const { code, stdout, stderr } = runRenumber(dir, '0050', '0052');
    assert.notEqual(code, 0,
      `a no-op sweep MUST fail, not report success.\nstdout: ${stdout}\nstderr: ${stderr}`);
    // Either guard is an acceptable catch: the sweep left references behind, or
    // it was about to write an empty file back over a real one.
    assert.match(stderr, /SURVIVED the sweep|refusing to truncate/);
  });
});

// Regression (cross-family review, 2026-07-22): a `NNNN_`-prefix-only sweep
// rewrote same-prefix pgTAP files. Renumbering migration 0050 must leave
// supabase/tests/0050_*.test.sql completely alone.
test('renumber does NOT touch same-prefix pgTAP test files', () => {
  withTemp('pmo-renumber-pgtap-', (dir) => {
    makeRepo(dir);
    const pgtap = path.join(dir, 'supabase/tests/0050_unrelated_rls.test.sql');
    const before = fs.readFileSync(pgtap, 'utf8');

    const { code } = runRenumber(dir, '0050', '0052');
    assert.equal(code, 0);

    assert.ok(fs.existsSync(pgtap), 'the pgTAP file must not be renamed');
    assert.equal(fs.readFileSync(pgtap, 'utf8'), before,
      'pgTAP content must be byte-identical — prefix reuse there is intentional');
  });
});

// Regression (cross-family review, 2026-07-22): `git mv` staged the rename while
// the sed edits stayed unstaged, so a plain `git commit` committed a half-applied
// renumber — the exact broken state this script exists to prevent.
test('renumber leaves NOTHING unstaged (rename and rewrites commit together)', () => {
  withTemp('pmo-renumber-staged-', (dir) => {
    makeRepo(dir);
    const { code } = runRenumber(dir, '0050', '0052');
    assert.equal(code, 0);

    const status = git(dir, 'status', '--porcelain');
    // Column 2 is the worktree status; any non-space there means unstaged work.
    const unstaged = status.split('\n').filter((l) => l.length > 1 && l[1] !== ' ');
    assert.deepEqual(unstaged, [],
      `these changes would be left out of a plain 'git commit':\n${unstaged.join('\n')}`);
  });
});

test('renumber refuses a dirty working tree', () => {
  withTemp('pmo-renumber-dirty-', (dir) => {
    makeRepo(dir);
    fs.writeFileSync(path.join(dir, 'stray.txt'), 'uncommitted\n');
    const { code, stderr } = runRenumber(dir, '0050', '0052');
    assert.notEqual(code, 0);
    assert.match(stderr, /working tree is dirty/);
  });
});

test('renumber refuses when the target prefix is already taken', () => {
  withTemp('pmo-renumber-taken-', (dir) => {
    makeRepo(dir);
    const { code, stderr } = runRenumber(dir, '0050', '0051');
    assert.notEqual(code, 0);
    assert.match(stderr, /already taken/);
  });
});

// A pass-through run whose arguments match no test in either lane must fail, not exit 0 empty (1 Dec, 62 spec names, zero run).
test('e2e-local pass-through fails when its arguments match no tests', () => {
  withTemp('pmo-e2e-nomatch-', (dir) => {
    const lanes = path.join(dir, 'lanes.log');
    const npx = `case " $* " in *" --list "*) echo "Total: 0 tests in 0 files";; *) echo "$*" >> ${lanes};; esac`;
    const result = spawnE2EUnderDbLock(dir, { seedQuery: 'echo 1', onDbReset: '', args: ['NO-SUCH-SPEC'], npx });
    assert.notEqual(result.status, 0, `expected failure; stdout=${result.stdout} stderr=${result.stderr}`);
    assert.match(result.stderr, /no tests match/);
    assert.ok(!fs.existsSync(lanes), 'no lane may run when nothing matches');
  });
});

test('e2e-local pass-through runs both lanes when its arguments match tests', () => {
  withTemp('pmo-e2e-match-', (dir) => {
    const lanes = path.join(dir, 'lanes.log');
    const npx = `case " $* " in *" --list "*) echo "Total: 3 tests in 1 file";; *) echo "$*" >> ${lanes};; esac`;
    const result = spawnE2EUnderDbLock(dir, { seedQuery: 'echo 1', onDbReset: '', args: ['AC-X'], npx });
    assert.equal(result.status, 0, `stdout=${result.stdout} stderr=${result.stderr}`);
    const ran = fs.readFileSync(lanes, 'utf8');
    assert.match(ran, /--project=chromium/);
    assert.match(ran, /--project=serial/);
  });
});

// #3375: `supabase functions serve` watches the repository and restarts its runtime on every file written there, so a spec that
// called a function right after the browser sign-ins got 503. Stubs stand in for the CLI, Docker and the health check.
const spawnServed = (dir, env = {}) => {
  for (const [name, body] of [['supabase', 'exec sleep 30'], ['docker', 'exit 0'], ['curl', 'exit 0']]) {
    fs.writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  }
  const show = 'echo "dir=${E2E_AUTH_DIR:-}"; if [ -d "${E2E_AUTH_DIR:-}" ]; then echo present; fi';
  return spawnSync('bash', [path.join(SCRIPTS, 'serve-functions.sh'), '--', 'bash', '-c', show], {
    cwd: path.dirname(SCRIPTS),
    env: { ...process.env, E2E_AUTH_DIR: '', ...env, PATH: `${dir}:${process.env.PATH}` },
    encoding: 'utf8',
  });
};

test('serve-functions keeps captured sign-ins outside the watched repository and removes them on exit', () => {
  withTemp('pmo-served-', (dir) => {
    const { stdout, stderr } = spawnServed(dir);
    const authDir = /^dir=(.*)$/m.exec(stdout)?.[1];
    assert.ok(authDir, `E2E_AUTH_DIR must reach the wrapped command; stdout=${stdout} stderr=${stderr}`);
    assert.ok(path.relative(path.dirname(SCRIPTS), authDir).startsWith('..'), `${authDir} is inside the repository`);
    assert.match(stdout, /^present$/m);
    assert.ok(!fs.existsSync(authDir), 'the captured sign-ins must not outlive the run');
  });
});

test('serve-functions uses and keeps a sign-in directory the caller chose', () => {
  withTemp('pmo-served-chosen-', (dir) => {
    assert.match(spawnServed(dir, { E2E_AUTH_DIR: dir }).stdout, new RegExp(`^dir=${dir}$`, 'm'));
    assert.ok(fs.existsSync(dir));
  });
});

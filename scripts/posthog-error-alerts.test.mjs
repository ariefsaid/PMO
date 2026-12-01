/**
 * Unit tests for the error-ops alert DEFINITIONS and the Director provisioning planner
 * (docs/specs/posthog-error-ops.spec.md AC-PHO-102, AC-PHO-103). node:test, no network.
 *
 * AC-PHO-102 proves the definitions are code, not dead data: the tiles group by service and
 * release, the noise rules (sustained floor × windows, new-error look-back) are IN the generated
 * SQL, and changing a constant changes the SQL. It also binds the tile/producer gate: `$exception`
 * tiles need the registered producer row with a real call site (removing the row turns this red).
 *
 * AC-PHO-103 proves the planner is idempotent by name (create / patch-only-when-different /
 * match), that its payload never carries a destination (the Director attaches it in the UI), and
 * that missing credentials are a clear skip, never a partial provisioning.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

import errors, {
  ALERTS,
  SERVICE_EDGE,
  SERVICE_WEB,
  SUSTAINED_FLOOR,
  SUSTAINED_WINDOWS,
  buildNewErrorQuery,
  buildSustainedRateQuery,
} from './posthog/spec/errors.mjs';
import {
  buildPlan,
  planErrorAlertUpserts,
  provisionErrorAlerts,
  PROVISIONABLE_KIND,
  CHECKLIST_KIND,
} from './posthog/provision-error-alerts.mjs';
import {
  extractServerRegistry,
  extractTileEvents,
  hasCallSite,
  checkServerEvents,
} from './check-dashboard-tiles.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const PROVISION = resolve(HERE, 'posthog', 'provision-error-alerts.mjs');

test('AC-PHO-102: the fragment tiles group exceptions by service, release and edge function', () => {
  const tiles = errors.flatMap((d) => d.insights);
  const byName = new Map(tiles.map((t) => [t.name, t.query]));
  const service = JSON.stringify(byName.get('[PMO] Errors — exceptions by service'));
  const release = JSON.stringify(byName.get('[PMO] Errors — exceptions by release'));
  const fn = JSON.stringify(byName.get('[PMO] Errors — exceptions by edge function'));
  assert.match(service, /"breakdown":"service"/);
  assert.match(release, /"breakdown":"release"/);
  assert.match(fn, /"breakdown":"fn"/);
  assert.match(fn, new RegExp(SERVICE_EDGE));
  // RC-1 sanity: the two service constants are distinct and low-cardinality names.
  assert.notEqual(SERVICE_WEB, SERVICE_EDGE);
  assert.match(JSON.stringify(tiles), new RegExp(SERVICE_EDGE));
});

test('AC-PHO-102: the sustained-rate SQL carries the noise floor × consecutive-window rule, derived from the constants', () => {
  const sql = buildSustainedRateQuery().source.query;
  // every window must have its own countIf column and its own floor comparison
  const countIfs = sql.match(/countIf\(/g) ?? [];
  assert.equal(countIfs.length, SUSTAINED_WINDOWS);
  const floors = sql.match(new RegExp(`h\\d >= ${SUSTAINED_FLOOR}`, 'g')) ?? [];
  assert.equal(floors.length, SUSTAINED_WINDOWS);
  assert.match(sql, /GROUP BY service, fingerprint/);
  assert.match(sql, /HAVING/);
  // mutation binding (AC-PHO-102d): a different floor/windows produces different SQL
  const louder = buildSustainedRateQuery({ floor: SUSTAINED_FLOOR + 5, windows: SUSTAINED_WINDOWS + 1 });
  assert.notEqual(sql, louder.source.query);
  assert.match(louder.source.query, new RegExp(`h\\d >= ${SUSTAINED_FLOOR + 5}`));
  assert.equal((louder.source.query.match(/countIf\(/g) ?? []).length, SUSTAINED_WINDOWS + 1);
  assert.match(JSON.stringify({ SUSTAINED_FLOOR, SUSTAINED_WINDOWS }), /10/); // shipped values pinned
});

test('AC-PHO-102: the new-error SQL carries the 30-day look-back dedupe, derived from the constants', () => {
  const sql = buildNewErrorQuery().source.query;
  assert.match(sql, /INTERVAL 24 HOUR/);
  assert.match(sql, /INTERVAL 30 DAY/);
  assert.match(sql, /NOT IN/);
  assert.match(sql, /GROUP BY service, fingerprint/);
  const older = buildNewErrorQuery({ recentHours: 24, lookbackDays: 7 });
  assert.match(older.source.query, /INTERVAL 7 DAY/);
  assert.notEqual(sql, older.source.query);
});

test('AC-PHO-102: the alert definitions exist with noise and recovery metadata and a named source', () => {
  assert.equal(ALERTS.length, 2);
  const newIssue = ALERTS.find((a) => a.triggers.includes('issue_created'));
  assert.ok(newIssue, 'a new-error (issue_created) definition exists');
  assert.equal(newIssue.kind, PROVISIONABLE_KIND);
  assert.ok(newIssue.throttle_seconds >= 3600, 'noise rule: at most hourly re-notify (FR-PHO-104)');
  assert.match(newIssue.noise, /throttle/);
  assert.match(newIssue.recovery, /resolved/);
  const spike = ALERTS.find((a) => a.kind === CHECKLIST_KIND);
  assert.ok(spike, 'a spike (sustained) definition exists');
  assert.ok(spike.proposed_detection.multiplier > 1 && spike.proposed_detection.snooze_minutes > 0);
  for (const def of ALERTS) {
    assert.match(def.source, /^https:\/\/posthog\.com\/docs\//);
    assert.equal(typeof def.destination, 'string');
  }
});

test('AC-PHO-102: $exception tiles pass the producer gate — registered producer with a real call site (mutation binding)', () => {
  const specDir = join(REPO, 'scripts', 'posthog');
  const files = [join(specDir, 'dashboardSpec.mjs'), ...readdirSync(join(specDir, 'spec')).filter((n) => n.endsWith('.mjs')).sort()
    .map((n) => join(specDir, 'spec', n))];
  const tilesSrc = files.map((p) => readFileSync(p, 'utf8')).join('\n');
  const tileEvents = extractTileEvents(tilesSrc);
  assert.ok(tileEvents.has('$exception'), 'the fragment references $exception');

  const regSrc = readFileSync(join(REPO, 'supabase', 'functions', '_shared', 'serverEventProducers.ts'), 'utf8');
  const registry = extractServerRegistry(regSrc);
  const entry = registry.get('$exception');
  assert.ok(entry, '$exception is registered (delete the row and this fails)');
  assert.equal(entry.producer, 'logStructuredError');

  // A fixture WITHOUT the call fails, WITH it passes — the gate binds to a real call, not a mention.
  const noCall = checkServerEvents(new Set(['$exception']), registry, '// logStructuredError is great');
  assert.equal(noCall.length, 1);
  const withCall = checkServerEvents(new Set(['$exception']), registry, "x = logStructuredError({ fn: 'health' })");
  assert.deepEqual(withCall, []);
  assert.equal(hasCallSite("y = logStructuredError({});", 'logStructuredError'), true);
  assert.equal(hasCallSite('// logStructuredError mentioned only', 'logStructuredError'), false);

  // And the REAL function tree satisfies it (the gate's own run is check:guards; this is the local proof).
  const fnsDir = join(REPO, 'supabase', 'functions');
  const fnDirs = readdirSync(fnsDir).filter((n) => !n.startsWith('.') && !n.startsWith('_'));
  const anyCall = fnDirs.some((d) => {
    try {
      return readFileSync(join(fnsDir, d, 'index.ts'), 'utf8').includes('logStructuredError(');
    } catch {
      return false;
    }
  });
  assert.ok(anyCall, 'at least one real function calls logStructuredError( (the producer chain exists)');
});

// ── AC-PHO-103: the Director provisioning planner ────────────────────────────────

const DEF = { name: '[PMO] Errors — new error issue', triggers: ['issue_created'], filters: {}, throttle_seconds: 3600 };

test('AC-PHO-103: planner creates missing, matches identical, patches only when triggers or throttle differ', () => {
  assert.deepEqual(planErrorAlertUpserts([], [DEF]), [{ action: 'create', name: DEF.name, payload: DEF }]);
  const existing = { id: 'a1', name: DEF.name, triggers: ['issue_created'], throttle_seconds: 3600 };
  assert.deepEqual(planErrorAlertUpserts([existing], [DEF]), [{ action: 'match', name: DEF.name, id: 'a1' }]);
  const rethrottled = { ...existing, throttle_seconds: 60 };
  const plan = planErrorAlertUpserts([rethrottled], [DEF]);
  assert.equal(plan[0].action, 'patch');
  assert.equal(plan[0].id, 'a1');
  assert.equal(plan[0].payload.throttle_seconds, 3600);
  const retrigged = { ...existing, triggers: ['issue_reopened'] };
  assert.equal(planErrorAlertUpserts([retrigged], [DEF])[0].action, 'patch');
  // never disabled or deleted: no action type beyond create/patch/match, and a patch payload carries
  // only name/triggers/filters/throttle — the destination stays a UI concern (provisioner test proves
  // no 'destinations'/'enabled' key ever reaches the API).
  for (const step of planErrorAlertUpserts([existing], [DEF])) assert.ok(['create', 'patch', 'match'].includes(step.action));
  const patchStep = planErrorAlertUpserts([rethrottled], [DEF])[0];
  assert.deepEqual(Object.keys(patchStep.payload).sort(), ['filters', 'name', 'throttle_seconds', 'triggers']);
});

test('AC-PHO-103: provisioner is idempotent — the second run only matches, and payloads carry no destination', () => {
  const created = [];
  const io = {
    listAlerts: async () => created.slice(),
    createAlert: async (payload) => {
      assert.ok(!('destinations' in payload) && !('enabled' in payload), 'destination/enabled are UI concerns, never the API payload');
      const made = { id: `id-${created.length + 1}`, ...payload };
      created.push(made);
      return made;
    },
    patchAlert: async () => assert.fail('nothing differs on the second run'),
    log: () => {},
  };
  const defs = [{ ...DEF }, { ...DEF, name: '[PMO] Errors — second' }];

  return (async () => {
    const r1 = await provisionErrorAlerts(defs, io);
    assert.equal(r1.created, 2);
    const r2 = await provisionErrorAlerts(defs, io);
    assert.deepEqual(r2, { created: 0, patched: 0, matched: 2 });
  })();
});

test('AC-PHO-103: buildPlan skips clearly without credentials — never a partial provisioning', () => {
  const noKey = buildPlan({ apiKey: undefined, projectId: '465502' });
  assert.equal(noKey.ok, false);
  assert.match(noKey.reason, /POSTHOG_API_KEY missing/);
  assert.match(noKey.reason, /Director-only/);
  assert.match(buildPlan({ apiKey: 'phx_x', projectId: 'abc' }).reason, /numeric project id/);
  assert.match(buildPlan({ apiKey: 'phx_x', projectId: '1', host: 'http://x.example' }).reason, /https/);
  const ok = buildPlan({ apiKey: 'phx_x', projectId: '1' });
  assert.equal(ok.ok, true);
  assert.equal(ok.provisionable.length, 1); // the new-issue alert
  assert.equal(ok.checklists.length, 1); // the spike config stays a UI checklist (RC-6)
});

// ── AC-PHO-103: the CLI itself (REV-errors 1.2f — the dry-run default was planner-proven only) ──

test('AC-PHO-103: the CLI defaults to DRY-RUN — exit 0 with no key, and with a key it plans but never touches the network', () => {
  // No key: a clear skip, exit 0 (same posture as the source-map step).
  const noKey = spawnSync('node', [PROVISION], {
    env: { ...process.env, POSTHOG_API_KEY: '', POSTHOG_PROJECT_ID: '' },
    encoding: 'utf8',
  });
  assert.equal(noKey.status, 0);
  assert.match(noKey.stdout, /error alerts skipped: POSTHOG_API_KEY missing/);

  // With a key but no --apply: the DRY-RUN plan. POSTHOG_HOST points at an unreachable host on
  // purpose: dry-run performs no fetch, so the run still exits 0 — if a future edit made the
  // default path touch the API, the failed fetch turns this red.
  const KEY = 'phx_FAKE_SECRET_dry_run_probe';
  const dry = spawnSync('node', [PROVISION], {
    env: { ...process.env, POSTHOG_API_KEY: KEY, POSTHOG_PROJECT_ID: '465502', POSTHOG_HOST: 'https://dry-run-probe.invalid' },
    encoding: 'utf8',
  });
  assert.equal(dry.status, 0);
  assert.match(dry.stdout, /DRY-RUN/);
  assert.match(dry.stdout, /no network performed/);
  assert.ok(!dry.stdout.includes(KEY) && !dry.stderr.includes(KEY), 'the API key must never reach the output');
});

#!/usr/bin/env node
// Green-by-absence gate: a SKIPPED e2e test is not a passing one.
//
// The last CI run on main skipped 200 tests. Skips are invisible in a green tick, so a spec can
// stop exercising anything at all and nobody notices — AC-INV-001 skipped in CI for months while
// being permanently 503-red locally (its guard polarity was inverted; see #386).
//
// Same shape as scripts/audit-prod.mjs: an explicit, JUSTIFIED allowlist, and a STALE entry is
// itself a failure — so the list cannot quietly become "everything".
//
// Usage:  node scripts/check-e2e-skips.mjs <report.json> [more.json ...]
//         node scripts/check-e2e-skips.mjs --partial <report.json>   one part of the suite: an entry that skipped nothing is no fault
//         node scripts/check-e2e-skips.mjs --self-test
//
// ⚑ Pass EVERY lane's report to ONE invocation. Checked per-report, the `serial/` entry looks
// stale in the chromium report (and vice versa) and the gate would fail itself.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// ⚑ pathToFileURL, NOT `file://${process.argv[1]}` — the hand-built form silently fails to match
// for any path needing percent-encoding (a directory with a space), so main() never runs and the
// gate reports success having scanned nothing. That exact bug shipped in the tile gate (#399).
const isRunAsMain = import.meta.url === pathToFileURL(process.argv[1] ?? '').href;

/**
 * Specs allowed to skip, keyed by the spec FILE **as the Playwright JSON reporter emits it** —
 * i.e. RELATIVE TO testDir (`AC-INV-001-invite.spec.ts`, `serial/AC-732-...`), never `e2e/...`.
 * A trailing slash matches a whole lane. `reason` must name the absent dependency, and
 * `restore` must say what would make it run again — a skip with no path back is a deleted test.
 * `verified` (YYYY-MM-DD) is the day someone last READ the skipped test and confirmed `reason` is
 * still TRUE (#585). A confident wrong reason is worse than none: it closed off the investigation of
 * AC-IXD-PROC-W5-3 for a month ("parallel-worker race" — actually a stale locator). Re-stamp ONLY
 * after re-reading the spec; bumping the date without checking defeats the whole point.
 * @type {Array<{file: string, reason: string, restore: string, verified: string}>}
 */
// One restore path for the bed journeys, in neutral words: the runbook and the bed script name the settings they need.
const ODOO_BED_RESTORE = 'Run under the Odoo and DB locks with the Odoo bed up and the functions served (see odoo-client-setup and the bed script), then scripts/e2e-local.sh <fragment>.';

export const ALLOWED_SKIPS = [
  {
    file: 'layout/component-gallery.layout.spec.ts',
    reason: 'CI tests the production bundle, which leaves the component gallery out on purpose (src/lib/build/componentGallery.ts).',
    restore: 'E2E_SERVER=build COMPONENT_GALLERY=1 scripts/e2e-local.sh --project=chromium e2e/layout/component-gallery.layout.spec.ts, or the development server.',
    verified: '2026-12-30',
  },
  {
    file: 'AC-LEG-024-mobile-account-menu.spec.ts',
    reason: 'owner hid legal links from the account menu 2026-10-30',
    restore: 'Unhide the Terms and Privacy links in the account menu.',
    verified: '2026-10-30',
  },
  {
    file: 'AC-OCI-100-odoo-client-invoice-to-receipt.spec.ts',
    reason: 'The Odoo client-invoice journey requires the disposable Odoo bed and the served-functions lane.',
    restore: 'Run under scripts/with-odoo-lock.sh and scripts/with-db-lock.sh with the Odoo bed up and scripts/serve-functions.sh active, then scripts/e2e-local.sh AC-OCI-100.',
    verified: '2026-11-04',
  },
  {
    file: 'serial/AC-WHT-002-receipt-withholding.spec.ts',
    reason: 'Receipt withholding settlement proof requires the local served-functions lane and throwaway ERPNext bench.',
    restore: 'Run with scripts/serve-functions.sh against the local ERPNext bench.',
    verified: '2026-10-05',
  },
  {
    file: 'serial/AC-PPNC-001-ppn-reissue.spec.ts',
    reason: 'PPN cancel + re-issue proof reads full ERP Sales Invoice tax rows; requires the local served-functions lane and throwaway ERPNext bench.',
    restore: 'Run with scripts/serve-functions.sh against the local ERPNext bench.',
    verified: '2026-10-09',
  },
  {
    file: 'serial/AC-VWH-005-vendor-withholding.spec.ts',
    reason: 'Vendor withholding settlement proof requires the local served-functions lane and throwaway ERPNext bench.',
    restore: 'Run with scripts/serve-functions.sh against the local ERPNext bench.',
    verified: '2026-10-07',
  },
  {
    file: 'serial/AC-VWH-036-vendor-tax-amounts.spec.ts',
    reason: 'Entered vendor-tax amounts proof requires the local served-functions lane and throwaway ERPNext bench.',
    restore: 'Run with scripts/serve-functions.sh against the local ERPNext bench.',
    verified: '2026-10-07',
  },
  {
    file: 'serial/AC-VPAY-001-vendor-payment-form.spec.ts',
    reason: 'Vendor payment through the ledger form proves a Payment Entry in ERPNext; requires the local served-functions lane and throwaway ERPNext bench.',
    restore: 'Run with scripts/with-erpnext-lock.sh scripts/serve-functions.sh -- scripts/e2e-local.sh --reset --project=serial --workers=1 e2e/serial/AC-VPAY-001-vendor-payment-form.spec.ts (passed 2026-10-08, #910).',
    verified: '2026-10-08',
  },
  {
    file: 'serial/AC-PRQ-ERP-001-request-to-bill-and-payment.spec.ts',
    reason: 'Payment requests sent as a bill and paid through a real ERPNext; requires the local served-functions lane and throwaway ERPNext bench.',
    restore: 'Run with scripts/with-erpnext-lock.sh scripts/serve-functions.sh -- scripts/e2e-local.sh --project=serial --workers=1 e2e/serial/AC-PRQ-ERP, with the test-fault settings that the spec header names.',
    verified: '2027-01-02',
  },
  // ── Served lane absent: config.toml sets [edge_runtime] enabled = false in CI *and* local, so
  // nothing serves functions/v1 unless scripts/serve-functions.sh is running (it exports
  // SUPABASE_FUNCTIONS_URL). These run in the served lane and skip everywhere else.
  {
    file: 'served-fn-smoke.spec.ts',
    reason: 'Served-lane boundary smoke — runs in CI\'s dedicated serve-functions step, not the ordinary lane.',
    restore: 'Runs whenever SUPABASE_FUNCTIONS_URL is set.',
    verified: '2026-09-30',
  },
  {
    file: 'AC-ODA-022-odoo-actuals-statements.spec.ts',
    reason: 'The live Odoo ledger acceptance journey requires the local bed and served-functions lane.',
    restore: ODOO_BED_RESTORE,
    verified: '2026-11-10',
  },
  {
    file: 'AC-OPP-090-odoo-purchase-to-payment.spec.ts',
    reason: 'The live Odoo purchase-to-payment acceptance journey needs the local served-functions lane and Odoo bed.',
    restore: 'Run scripts/e2e-local.sh against the local served-functions lane and Odoo bed.',
    verified: '2026-11-04',
  },
  {
    file: 'serial/AC-ODC-093-odoo-empty-erp.spec.ts',
    reason: 'The empty-Odoo scenario needs the Odoo bed and the served-functions lane.',
    restore: ODOO_BED_RESTORE,
    verified: '2026-11-09',
  },
  {
    file: 'AC-ODC-091-odoo-new-org-existing-erp.spec.ts',
    reason: 'The new-org-existing-Odoo scenario needs the Odoo bed and the served-functions lane.',
    restore: ODOO_BED_RESTORE,
    verified: '2026-11-09',
  },
  {
    file: 'AC-ODC-094-odoo-both-have-data.spec.ts',
    reason: 'The both-have-data scenario needs the Odoo bed and the served-functions lane.',
    restore: ODOO_BED_RESTORE,
    verified: '2026-11-09',
  },
  {
    file: 'AC-ODC-080-odoo-setup-journey.spec.ts',
    reason: 'The Odoo setup journey needs the Odoo bed and the served-functions lane.',
    restore: ODOO_BED_RESTORE,
    verified: '2026-11-09',
  },
  {
    file: 'serial/AC-ODC-014-odoo-unavailable.spec.ts',
    reason: 'The Odoo-unavailable journey stops and restarts the Odoo bed and needs the served-functions lane.',
    restore: ODOO_BED_RESTORE,
    verified: '2026-11-09',
  },
  {
    file: 'serial/AC-PLN-015-switch-off-journey.spec.ts',
    reason:
      'Arms (a) and (b) assert the /stock ROUTE and RAIL gates that S3 (feat/plans-s3-console) has not wired on dev, so they are test.fixme; arm (c) additionally needs the served-functions lane AND the agent-assistant capability flag. Nothing in this SERIAL-lane spec can run on dev until S3 lands.',
    restore:
      'Restore when S3 feat/plans-s3-console lands: delete the two test.fixme markers on arms (a)/(b), then run the serial project with scripts/serve-functions.sh and VITE_FEATURES_AGENT_ASSISTANT=true so arm (c) runs too. The entry is then stale — the skip gate fails until it is deleted.',
    verified: '2026-11-03',
  },
  {
    file: 'AC-JWT-005-compose-view-auth.spec.ts',
    reason: 'Invokes the compose-view edge fn; also needs the stack env exported.',
    restore: 'Runs whenever SUPABASE_FUNCTIONS_URL + the stack env are present.',
    verified: '2026-09-30',
  },
  {
    file: 'AC-INV-001-invite.spec.ts',
    reason: 'Invokes the REAL admin-invite-user edge fn (its goal oracle needs a live auth user + profile row).',
    restore: 'Runs whenever SUPABASE_FUNCTIONS_URL is set. Permanent fix: serve admin-invite-user in the ordinary lane, or page.route-mock it and seed the row.',
    verified: '2026-09-30',
  },
  {
    file: 'AC-INV-011-invited-pm-is-pickable.spec.ts',
    reason: 'Invokes the REAL admin-invite-user edge fn, like AC-INV-001. Passed with the functions served on 2026-12-17.',
    restore: 'Runs whenever SUPABASE_FUNCTIONS_URL and SITE_URL are set (scripts/serve-functions.sh). Permanent fix: add the AC-INV journeys to the CI serve-functions step.',
    verified: '2026-12-17',
  },
  {
    file: 'AC-INV-012-invited-and-historical-pm-by-email.spec.ts',
    reason: 'Invokes the REAL admin-invite-user edge fn, like AC-INV-001. Passed with the functions served on 2026-12-17.',
    restore: 'Runs whenever SUPABASE_FUNCTIONS_URL and SITE_URL are set (scripts/serve-functions.sh). Permanent fix: add the AC-INV journeys to the CI serve-functions step.',
    verified: '2026-12-17',
  },

  // ── ERPNext bench specs. A live Docker bench is a dev-bed concern, not CI's.
  // ⚑ These are the BENCH prefixes, NOT a blanket `serial/`. The blanket covered all 41 specs in
  // the lane while its own reason only justified the 32 bench ones — so a skip in any of the other
  // 9 (AC-732, AC-AU-001, AC-AUTH-005, AC-AUTHF-*, AC-CUA-*, AC-ENT-005, AC-IXD-PROC-W5-3) was
  // silently absorbed and reported "explained". That made #405's un-quarantine unverifiable: with
  // its specific allowlist entry deleted, nothing was left asserting AC-IXD-TS-W5-3 still RUNS —
  // a future `test.fixme` on it would have been invisible to every gate (demonstrated, 2026-07-28).
  ...['AC-BFY-', 'AC-BUD-', 'AC-ENA-', 'AC-SAR-', 'AC-TSP-', 'AC-XING-'].map((prefix) => ({
    file: `serial/${prefix}`,
    reason: 'ERPNext bench specs — need a live Docker ERPNext bench.',
    restore: 'Run locally against the throwaway bench (scripts/e2e-local.sh with the bench up).',
    verified: '2026-09-30',
  })),
  {
    file: 'serial/AC-018-budget-whole-project.spec.ts',
    reason: 'Whole-project budget journey needs the served functions lane and the disposable ERPNext v16 bed (its goal oracle is the ERP Budget documents); the bed is not provisioned in CI.',
    restore: 'Run scripts/with-erpnext-lock.sh scripts/with-db-lock.sh scripts/serve-functions.sh -- scripts/e2e-local.sh AC-018 with the v16 bed up and its API key exported.',
    verified: '2026-11-06',
  },
  {
    file: 'serial/AC-ECX-040-fiscal-year-ensure.spec.ts',
    reason: 'Fiscal-year ensure journey needs the served functions lane and the disposable ERPNext bed (its goal oracle is the bed\'s Fiscal Year documents); the bed is not provisioned in CI.',
    restore: 'Run scripts/with-erpnext-lock.sh scripts/with-db-lock.sh scripts/serve-functions.sh -- scripts/e2e-local.sh --project=serial --workers=1 e2e/serial/AC-ECX-040 with the bed up and ERPNEXT_BENCH_URL, ERPNEXT_BENCH_API_KEY/SECRET (and LOCAL_BENCH_KEY/SECRET, ERPNEXT_SWEEP_SECRET) exported. The spec creates and removes its own org, bench Company and fiscal years.',
    verified: '2026-11-21',
  },
  {
    file: 'serial/AC-SETUP-001-project-erp-link.spec.ts',
    reason: 'ERP setup journey needs the disposable ERP bench and a prepared HTTPS binding.',
    restore: 'Run in the local served-functions lane with the disposable HTTPS ERP relay and ready binding.',
    verified: '2026-10-05',
  },
  {
    file: 'serial/AC-ECA-05',
    reason: 'ERP connect scenario journeys (S-C, S-D) need the served functions lane and the throwaway ERPNext bench (their goal oracles are bench documents and counts).',
    restore: 'Run in the local served-functions lane with the throwaway ERPNext bench up: scripts/with-erpnext-lock.sh scripts/serve-functions.sh -- scripts/e2e-local.sh --project=serial --workers=1 e2e/serial/AC-ECA-05 . Each spec CREATES its own org, bench Company and active binding (no prepared binding is needed) and removes them again afterwards.',
    verified: '2026-11-10',
  },
  {
    file: 'serial/AC-S09-005-project-match-review.spec.ts',
    reason: 'ERP project match review proof needs the served functions lane, the throwaway ERPNext bench (its goal oracle is the persisted map and the bench Project count) and a prepared HTTPS binding.',
    restore: 'Run in the local served-functions lane with the disposable ERP bench and ready binding (same fixture as AC-SETUP-001).',
    verified: '2026-10-19',
  },
  {
    file: 'serial/AC-PB-003-progress-billing-erp.spec.ts',
    reason: 'Progress-billing ledger proof needs the served functions lane and the throwaway ERPNext bench (its goal oracle is the ERP GL). The spec now enables Allow Negative rates and its tax template on the bench itself; the bench is still not provisioned in CI.',
    restore: 'Run with scripts/serve-functions.sh against the local ERPNext bench, with the bench API key exported.',
    verified: '2026-10-06',
  },
  {
    file: 'serial/AC-EXP-140-expense-postings-erp.spec.ts',
    reason: 'Expense posting ledger proof needs the served functions lane (it drives erpnext-sweep) and the throwaway ERPNext bench (its goal oracle is the ERP documents and the GL mirror); the bench is not provisioned in CI.',
    restore: 'Run with scripts/serve-functions.sh against the local ERPNext bench, with the bench API key exported.',
    verified: '2026-10-07',
  },
  {
    file: 'serial/AC-BWO-003-invoice-work-order-erp.spec.ts',
    reason: 'Work-order billing proof needs the served functions lane and the throwaway ERPNext bench (its goal oracle includes the ERP Sales Invoice list for the PO); the bench is not provisioned in CI.',
    restore: 'Run with scripts/serve-functions.sh against the local ERPNext bench, with the bench API key exported.',
    verified: '2026-10-07',
  },

  // ── Feature-flag quarantine: the incidents module is OFF. Code/DAL/RLS are preserved.
  {
    file: 'AC-IN-001-incidents-crud.spec.ts',
    reason: 'Incidents module is feature-flagged OFF; /incidents redirects home, so the journey is unreachable by design.',
    restore: 'Flip src/lib/features.ts incidents to true.',
    verified: '2026-09-30',
  },
  {
    file: 'AC-INC-001-incident-detail.spec.ts',
    reason: 'Incidents module is feature-flagged OFF (same flag as AC-IN-001).',
    restore: 'Flip src/lib/features.ts incidents to true.',
    verified: '2026-09-30',
  },

  // serial/AC-IXD-PROC-W5-3-approvals-inbox.spec.ts was un-quarantined 2026-07-27: its
  // AC-IXD-TS-W5-3 test now runs (drives the stacked fallback at a small viewport). The entry
  // was REMOVED — a skip allowlist entry for a test that runs again is STALE and fails this gate.
];

/** Walk the playwright JSON suite tree and collect every spec that did not actually run. */
function collectSkipped(report) {
  const out = [];
  const walk = (suite, file) => {
    const f = suite.file ?? file;
    for (const spec of suite.specs ?? []) {
      const everySkipped =
        spec.tests?.length > 0 &&
        spec.tests.every((t) => t.status === 'skipped' || t.results?.every((r) => r.status === 'skipped'));
      if (everySkipped) out.push({ file: spec.file ?? f, title: spec.title });
    }
    for (const child of suite.suites ?? []) walk(child, f);
  };
  for (const suite of report.suites ?? []) walk(suite, suite.file);
  return out;
}

// ⚑ LONGEST match, not the FIRST. Entries legitimately overlap: a lane prefix (`serial/`) and a
// specific spec inside that lane (`serial/AC-IXD-...`). With `.find()` the lane entry always won, so
// the specific entry was never marked "used" and the gate reported it STALE — failing itself on a
// correct allowlist (caught in CI, 2026-07-25). Longest-prefix is order-independent, so nobody has
// to remember to list specific entries before their lane.
const isAllowedIn = (allow, file) =>
  allow
    .filter((a) => file === a.file || file.startsWith(a.file))
    .sort((x, y) => y.file.length - x.file.length)[0];

// An allowlist reason not re-verified within this window is REPORTED (not failed): a suite that goes
// red because a date passed teaches people to bump dates, which is the opposite of re-checking.
export const VERIFY_WINDOW_DAYS = 90;
const DAY_MS = 86_400_000;

/** Strict YYYY-MM-DD → UTC ms, or null for anything malformed / impossible (2026-13-45). */
const parseDay = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== s ? null : ms;
};

/** Pure core so the self-test can exercise it without touching disk. `today` is injectable for tests. */
export function audit(reports, allow = ALLOWED_SKIPS, today = new Date().toISOString().slice(0, 10)) {
  const skipped = reports.flatMap(collectSkipped);
  const unexplained = skipped.filter((s) => !isAllowedIn(allow, s.file));
  const used = new Set(skipped.map((s) => isAllowedIn(allow, s.file)?.file).filter(Boolean));
  const stale = allow.filter((a) => !used.has(a.file));
  // Only LIVE entries are stamp-checked: a stale entry is already a failure and gets deleted.
  const live = allow.filter((a) => used.has(a.file));
  const now = parseDay(today);
  const stamp = new Map(live.map((a) => [a, parseDay(a.verified)]));
  // Missing, malformed, or future-dated (a stamp cannot vouch for a day that has not happened) → fail.
  // One day of slack: `today` is the UTC date, and a stamper east of UTC (Jakarta, UTC+7) is a day ahead
  // for part of every morning.
  const unverified = live.filter((a) => stamp.get(a) === null || stamp.get(a) > now + DAY_MS);
  const aging = live.filter((a) => stamp.get(a) !== null && (now - stamp.get(a)) / DAY_MS > VERIFY_WINDOW_DAYS);
  return { skipped, unexplained, stale, used, unverified, aging };
}

if (isRunAsMain && process.argv[2] === '--self-test') {
  const mk = (file) => ({ suites: [{ file, specs: [{ file, title: 't', tests: [{ status: 'skipped' }] }] }] });
  const ran = (file) => ({ suites: [{ file, specs: [{ file, title: 't', tests: [{ status: 'expected' }] }] }] });
  const allow = [{ file: 'ok.spec.ts', reason: 'r', restore: 'x' }];
  const a1 = audit([mk('ok.spec.ts')], allow);
  if (a1.unexplained.length || a1.stale.length) throw new Error('self-test FAIL: allowed skip flagged');
  const a2 = audit([mk('surprise.spec.ts'), mk('ok.spec.ts')], allow);
  if (a2.unexplained.length !== 1) throw new Error('self-test FAIL: unexplained skip not caught');
  const a3 = audit([ran('ok.spec.ts')], allow);
  if (a3.stale.length !== 1) throw new Error('self-test FAIL: stale entry not caught');
  // the multi-report contract: a lane-scoped entry must not look stale just because the other
  // lane's report was passed separately.
  const laneAllow = [{ file: 'serial/', reason: 'r', restore: 'x' }];
  const a4 = audit([ran('AC-1.spec.ts'), mk('serial/AC-2.spec.ts')], laneAllow);
  if (a4.stale.length) throw new Error('self-test FAIL: lane entry wrongly stale across reports');
  // OVERLAP: a lane prefix AND a specific spec inside it, lane listed FIRST. Both must count as used.
  const overlap = [
    { file: 'serial/', reason: 'lane', restore: 'x' },
    { file: 'serial/AC-2.spec.ts', reason: 'specific', restore: 'x' },
  ];
  const a5 = audit([mk('serial/AC-2.spec.ts'), mk('serial/AC-9.spec.ts')], overlap);
  if (a5.stale.length) throw new Error('self-test FAIL: specific entry under a lane prefix wrongly stale');
  if (a5.unexplained.length) throw new Error('self-test FAIL: lane-covered spec reported unexplained');
  // RE-VERIFICATION STAMP (#585): a justification is enforced to EXIST above; these prove it is also
  // enforced to have been RE-CHECKED. Planted defects — each must redden.
  const TODAY = '2026-09-30';
  const stamped = (verified) => [{ file: 'ok.spec.ts', reason: 'r', restore: 'x', ...(verified === undefined ? {} : { verified }) }];
  const v = (verified) => audit([mk('ok.spec.ts')], stamped(verified), TODAY);
  if (v(undefined).unverified.length !== 1) throw new Error('self-test FAIL: missing verified stamp not caught');
  if (v('yesterday').unverified.length !== 1) throw new Error('self-test FAIL: malformed verified stamp not caught');
  if (v('2026-13-45').unverified.length !== 1) throw new Error('self-test FAIL: impossible-date verified stamp not caught');
  if (v('2026-10-02').unverified.length !== 1) throw new Error('self-test FAIL: future-dated verified stamp not caught');
  if (v('2026-10-01').unverified.length) throw new Error('self-test FAIL: a stamp one day ahead (east-of-UTC stamper) was failed');
  const fresh = v('2026-09-30');
  if (fresh.unverified.length || fresh.aging.length) throw new Error('self-test FAIL: valid fresh stamp flagged');
  const edge = v('2026-07-02'); // exactly 90 days old — still inside the window
  if (edge.unverified.length || edge.aging.length) throw new Error('self-test FAIL: stamp at the window edge flagged');
  const old = v('2026-07-01'); // 91 days — reported, NOT failed (a date passing must not redden the suite)
  if (old.unverified.length || old.aging.length !== 1) throw new Error('self-test FAIL: aged stamp not reported as aging');
  // an entry that never skipped is STALE (deleted), so it must not also be nagged for a stamp.
  const staleUnstamped = audit([ran('ok.spec.ts')], stamped(undefined), TODAY);
  if (staleUnstamped.stale.length !== 1 || staleUnstamped.unverified.length) throw new Error('self-test FAIL: stale entry double-reported');
  console.log('check-e2e-skips self-test OK');
  process.exit(0);
}

// Importing this module (the self-test, or any harness exercising `audit`) must not run the CLI
// and must not process.exit — the pure core is only testable if importing it is side-effect free.
if (isRunAsMain) {
  const partial = process.argv[2] === '--partial';
  const reportPaths = process.argv.slice(partial ? 3 : 2);
  if (reportPaths.length === 0) {
    console.error('usage: check-e2e-skips.mjs <report.json> [more.json ...]  |  --self-test');
    process.exit(2);
  }
  const reports = reportPaths.map((p) => JSON.parse(readFileSync(p, 'utf8')));
  const result = audit(reports);
  const { skipped, unexplained, unverified, aging } = result;
  const staleEntries = partial ? [] : result.stale;

  for (const s of unexplained) {
    console.error(`✗ UNEXPLAINED SKIP  ${s.file}\n    ${s.title}`);
    console.error('    A skipped test proves nothing. Either make it run, or add a justified entry with a `restore` path.');
  }
  for (const a of staleEntries) {
    console.error(`✗ STALE ALLOWLIST ENTRY  ${a.file} — nothing skipped for it. Delete the entry.`);
  }
  for (const a of unverified) {
    console.error(`✗ UNVERIFIED SKIP REASON  ${a.file} — \`verified\` is ${a.verified === undefined ? 'missing' : `invalid or in the future (${a.verified})`}.`);
    console.error('    Re-read the skipped spec, confirm `reason` is still TRUE, then set `verified` to today (YYYY-MM-DD).');
  }
  for (const a of aging) {
    console.warn(`⚠ AGING SKIP REASON  ${a.file} — last verified ${a.verified} (> ${VERIFY_WINDOW_DAYS} days). Re-read the spec and re-stamp.`);
  }
  for (const a of ALLOWED_SKIPS.filter((x) => result.used.has(x.file))) {
    console.log(`· allowed skip: ${a.file} — ${a.reason}`);
  }

  console.log(`check-e2e-skips: ${skipped.length} skipped, ${unexplained.length} unexplained, ${staleEntries.length} stale, ${unverified.length} unverified, ${aging.length} aging.`);
  if (unexplained.length || staleEntries.length || unverified.length) process.exit(1);
  console.log('check-e2e-skips: OK — every skip is explained, every entry is live and its reason re-verified.');
}

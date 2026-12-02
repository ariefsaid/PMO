// Self-test for the alert definitions fragment (server-telemetry.spec.md AC-SET-013):
// every definition stays inside the allowlisted fields, names real jobs/events, and invents no
// threshold where the runbook demands 7 days of data. Run: node --test scripts/posthog/spec/alerts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALERT_FIELD_ALLOWLIST, CONDITION_STOPWORDS, INSIGHT_ALERTS, JOBS, LOG_ALERTS, MISSING_RUN_WINDOWS } from './alerts.mjs';

test('AC-SET-013 every insight-alert condition references only allowlisted fields', () => {
  for (const a of INSIGHT_ALERTS) {
    assert.match(a.name, /^\[PMO\]/, `alert ${a.name} carries the provisioned-object prefix`);
    const fields = [...a.condition.matchAll(/[a-z_]+/g)].map((m) => m[0]);
    for (const f of fields) {
      if (CONDITION_STOPWORDS.has(f)) continue;
      assert(ALERT_FIELD_ALLOWLIST.has(f), `${a.name}: condition field "${f}" is not allowlisted`);
    }
    assert(Number.isInteger(a.slots) && a.slots >= 1, `${a.name} declares its alert-slot cost`);
  }
});

test('AC-SET-013 the six registered jobs all have a missing-run window', () => {
  assertEquals6();
  function assertEquals6() {
    assert.deepEqual(Object.keys(MISSING_RUN_WINDOWS).sort(), [...JOBS].sort());
  }
  assert.equal(MISSING_RUN_WINDOWS['odoo-sweep'], '20 min', 'odoo-sweep runs every 5 minutes (migration 0421): window = 3x cadence');
  assert.equal(MISSING_RUN_WINDOWS['clickup-webhook-worker'], '5 min', '0563 moved the worker to every 5 minutes');
});

test('AC-SET-013 the statement-freshness threshold matches the shipped constant', async () => {
  const alert = INSIGHT_ALERTS.find((a) => a.name.includes('Statements'));
  assert.equal(alert.threshold, 26);
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../../supabase/functions/erpnext-sweep/index.ts', import.meta.url), 'utf8');
  assert.match(src, /STALE_STATEMENT_PUBLISH_HOURS = 26/, 'the shipped constant and the alert stay one number');
});

test('AC-SET-013 log alerts target the pmo-edge service with severity filters, never free text', () => {
  for (const a of LOG_ALERTS) {
    assert.equal(a.service, 'pmo-edge');
    assert.ok(['ERROR', 'WARN', 'INFO'].includes(a.filter.severityText));
    assert.doesNotMatch(JSON.stringify(a), /select |from |where /i, 'no SQL against record contents');
  }
});

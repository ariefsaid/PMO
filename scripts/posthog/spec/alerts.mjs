// Alert definitions owned by the server-telemetry slice (#1532 S3/S7, #3307; spec server-telemetry.spec.md).
// The free plan's five insight-alert slots are ledgered in docs/private/build-1215/overnight-1129/
// OBS-decisions-draft.md §7. Everything here is a DEFINITION for the owner's click-path (creating or
// editing an alert is a live-project mutation, gate G-C — never done from a build). Codes and counts
// only: no definition may carry free text, a threshold guessed without 7 days of data, or a record id.
import { NS } from '../queryBuilders.mjs';

export const JOBS = ['erpnext-sweep', 'clickup-sweep', 'clickup-webhook-worker', 'agent-dispatch', 'telegram-notify', 'odoo-sweep'];

/** Missing-run windows: 3x each job's cadence (minute jobs 5 min, 5-minute jobs 20 min, hourly 3 h).
 *  `erpnext-sweep` runs every minute (0101); `clickup-webhook-worker` every 5 minutes since 0563 —
 *  the runbook's older "every minute" row was stale and is corrected in the same slice;
 *  `odoo-sweep` every 5 minutes (0421 `odoo-sweep-tick`). */
export const MISSING_RUN_WINDOWS = {
  'erpnext-sweep': '5 min',
  'clickup-webhook-worker': '5 min',
  'clickup-sweep': '20 min',
  'odoo-sweep': '20 min',
  'agent-dispatch': '3 h',
  'telegram-notify': '3 h',
};

/** Fields any alert definition may reference — the same allowlisted fields the events and the
 *  OTLP log/span chain carry. A definition touching anything else fails the self-test. */
export const ALERT_FIELD_ALLOWLIST = new Set([
  'job', 'status', 'error_code', 'org_error_count', 'org_error_codes', 'items_processed', 'org_count',
  'run_id', 'statement_status', 'statement_error_code', 'statement_hours_since_publish',
  'tier', 'domain', 'operation', 'outcome', 'attempt_count', 'duration_ms', 'outbox_id', 'org_id', 'needs_human',
  'severityText',
]);

/** Words the condition sentences use that are not fields (the self-test skips these): grammar,
 *  severity values, and the job/event NAME fragments an alert filters on — values, not fields. */
export const CONDITION_STOPWORDS = new Set([
  'count', 'sum', 'max', 'of', 'for', 'is', 'the', 'with', 'than', 'or', 'and',
  'less', 'above', 'greater', 'over', 'value', 'in', 'a', 'to', 'true', 'false', 'failed', 'skipped',
  ...JOBS, 'job_run', 'erp_push_outcome',
  // name fragments (the tokenizer splits on the hyphen): erpnext-sweep, clickup-webhook-worker, budget/revenue/…
  'erpnext', 'clickup', 'webhook', 'worker', 'agent', 'telegram', 'notify', 'odoo', 'sweep', 'tick',
  'budget', 'revenue', 'procurement', 'expenses',
]);

/**
 * Insight alerts (event-backed; `slots` = the alert-slot cost the ledger must cover).
 * `threshold: 'after-7d'` means the number is deliberately not invented here — set it from the first
 * week's data (runbook rule).
 */
export const INSIGHT_ALERTS = [
  {
    name: `${NS} Jobs — missing run`,
    source: `${NS} Jobs — runs per hour`,
    slots: 1, // one per-job filter family; each job's window in MISSING_RUN_WINDOWS
    condition: 'count of job_run for the job is less than 1',
    window: MISSING_RUN_WINDOWS,
    notes: 'Counts every run whatever its status: a skipped (empty-success) run satisfies freshness; the absence of any event is the signal.',
  },
  {
    name: `${NS} Jobs — failed runs`,
    source: `${NS} Jobs — failed runs by job`,
    slots: 1,
    condition: 'job_run with status = failed, value above 0',
    window: 'hourly',
    threshold: 'after-7d',
  },
  {
    name: `${NS} Jobs — partial ERP org failures`,
    source: `${NS} Jobs — runs by job`,
    slots: 1, // the erpnext-sweep org_error_count alert (runbook S3 step 6)
    condition: 'sum of org_error_count for job = erpnext-sweep is greater than 0',
    window: 'hourly',
    notes: 'A partial sweep stays ok; this is what surfaces one failing org without a failed run.',
  },
  {
    name: `${NS} Statements — no successful publication`,
    source: `${NS} Jobs — runs per hour`,
    slots: 1,
    condition: 'max of statement_hours_since_publish for job = erpnext-sweep is greater than 26',
    window: 'hourly',
    threshold: 26,
    notes: 'Binds to the user-visible outcome (a published snapshot older than a day), not to a job status: catches the class where the tick is reported ok but statements never publish (#3307 diagnosis). The same number is STALE_STATEMENT_PUBLISH_HOURS in supabase/functions/erpnext-sweep/index.ts, which raises the deduped in-app operator action.',
  },
  {
    name: `${NS} Money pushes — failures and held`,
    source: `${NS} Money pushes — outcomes per domain per day`,
    slots: 1, // the existing S4 definition (alerts A/B/C in docs/posthog-dashboards.md); listed here for one ledger view
    condition: 'erp_push_outcome with outcome = failed, or needs_human = true, in budget/revenue/procurement/expenses',
    window: 'hourly',
  },
];

/**
 * Log alerts (PostHog Logs, checked every 5 min, do send a resolve —
 * https://posthog.com/docs/logs/alerts, fetched 2026-12-02). These are the FREE path to
 * sub-hourly alerting (an insight alert cannot go below hourly without a paid plan). Whether log
 * alerts count against the same five-alert budget on the free plan is UNVERIFIED — confirm in the
 * project before relying on more than the budgeted five.
 */
export const LOG_ALERTS = [
  {
    name: `${NS} Logs — job finished failed`,
    service: 'pmo-edge',
    filter: { severityText: 'ERROR', body: 'job.finish' },
    condition: 'count is greater than 0 in a rolling 15-minute window',
    notes: 'The 5-minute complement of the hourly failed-runs insight alert; fires within minutes of a dead ERP, an expired secret or an unhandled exception. job.finish attrs carry job/status/error_code only.',
  },
  {
    name: `${NS} Logs — money push failure`,
    service: 'pmo-edge',
    filter: { severityText: 'ERROR', body: 'money.push' },
    condition: 'count is greater than 0 in a rolling 15-minute window',
    notes: 'A sweep-recovery transition that ended failed/held/quarantined. Codes only: outcome, error_code, attempt_count, org_id, outbox_id (the row to open).',
  },
];

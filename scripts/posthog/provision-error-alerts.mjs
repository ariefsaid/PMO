#!/usr/bin/env node
/**
 * provision-error-alerts.mjs — provision the error-tracking alert DEFINITIONS
 * (scripts/posthog/spec/errors.mjs ALERTS) against the live PostHog project.
 *
 * ⚑ DIRECTOR-ONLY (spec FR-PHO-103, G-C): a builder or CI run NEVER provisions. The script is
 * written for the Director's hands: it defaults to DRY-RUN (prints the plan, no network) and only
 * touches the API under --apply. Without POSTHOG_API_KEY it exits 0 with a clear skip message —
 * the same posture as the source-map upload step ("runs only where its secret exists").
 *
 * What it provisions: only definitions with kind 'error_tracking_alert' (the new-issue alert,
 * triggers/throttle/filters per the alerts API — https://posthog.com/docs/api/error-tracking,
 * verified 2026-12-01). The spike definition (kind 'error_tracking_spike') is PRINTED as a
 * checklist, never POSTed: its trigger value and the project-level detection config (minimum
 * threshold / multiplier / snooze) are UI-configured and were not verifiable from public docs
 * (https://posthog.com/docs/error-tracking/spikes). Destinations are attached by the Director in
 * the UI after provisioning (OQ-1 operator webhook) — the API payload here carries none, so a
 * provisioned alert does NOT deliver until that click and the fire-drill prove it.
 *
 * Idempotent: upsert BY NAME. An existing alert with the same name is patched only when its
 * triggers or throttle_seconds differ; nothing is ever disabled or deleted (re-provisioning must
 * not silently kill a working alarm).
 *
 * Env (validated before any request):
 *   POSTHOG_API_KEY     personal API key with error_tracking:read + error_tracking:write (phx_…)
 *   POSTHOG_PROJECT_ID  numeric project id
 *   POSTHOG_HOST        default https://us.i.posthog.com (https-only)
 *
 * Run (Director):
 *   node scripts/posthog/provision-error-alerts.mjs           # dry-run plan
 *   node scripts/posthog/provision-error-alerts.mjs --apply   # perform create/patch
 */
import { ALERTS } from './spec/errors.mjs';
import { pathToFileURL } from 'node:url';

export function isRunAsMain(importMetaUrl, argv1) {
  return importMetaUrl === pathToFileURL(argv1).href;
}

export const PROVISIONABLE_KIND = 'error_tracking_alert';
export const CHECKLIST_KIND = 'error_tracking_spike';

/**
 * Pure: the upsert plan. existing = alert list rows ({id, name, triggers, throttle_seconds}).
 * Returns [{ action: 'create'|'patch'|'match', name, id?, payload? }]. Never disables/deletes:
 * a patch payload only ever carries triggers + throttle_seconds + filters.
 */
export function planErrorAlertUpserts(existing, defs) {
  const byName = new Map((existing ?? []).map((a) => [a.name, a]));
  return defs.map((def) => {
    const payload = {
      name: def.name,
      triggers: def.triggers,
      filters: def.filters ?? {},
      throttle_seconds: def.throttle_seconds ?? 0,
    };
    const current = byName.get(def.name);
    if (!current) return { action: 'create', name: def.name, payload };
    const differs =
      JSON.stringify(current.triggers ?? []) !== JSON.stringify(payload.triggers) ||
      (current.throttle_seconds ?? 0) !== payload.throttle_seconds;
    if (differs) return { action: 'patch', name: def.name, id: current.id, payload };
    return { action: 'match', name: def.name, id: current.id };
  });
}

/** Pure: validation + plan in one call, so the CLI and the dry-run print share one code path.
 * Returns { ok: false, reason } on a missing key / bad shape, else the { plan, checklists }. */
export function buildPlan({ apiKey, projectId, host, defs = ALERTS }) {
  if (!apiKey) return { ok: false, reason: 'error alerts skipped: POSTHOG_API_KEY missing — provisioning is Director-only (G-C); nothing was provisioned' };
  if (!/^\d+$/.test(String(projectId ?? ''))) return { ok: false, reason: 'error alerts skipped: POSTHOG_PROJECT_ID must be the numeric project id' };
  const h = (host ?? 'https://us.i.posthog.com').replace(/\/$/, '');
  if (!/^https:\/\//.test(h)) return { ok: false, reason: 'error alerts skipped: POSTHOG_HOST must be https' };
  const provisionable = defs.filter((d) => d.kind === PROVISIONABLE_KIND);
  const checklists = defs.filter((d) => d.kind === CHECKLIST_KIND);
  return { ok: true, host: h, projectId, provisionable, checklists };
}

async function api(base, path, { method = 'GET', key, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${method} ${path}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

async function listAllAlerts(base, { key, projectId }) {
  const out = [];
  let url = `/api/projects/${projectId}/error_tracking/alerts/?limit=100`;
  while (url) {
    const page = await api(base, url, { key });
    out.push(...(page.results ?? []));
    url = page.next ? new URL(page.next).pathname + new URL(page.next).search : null;
  }
  return out;
}

export async function provisionErrorAlerts(defs, io) {
  const plan = planErrorAlertUpserts(await io.listAlerts(), defs);
  const done = { created: 0, patched: 0, matched: 0 };
  for (const step of plan) {
    if (step.action === 'create') {
      const made = await io.createAlert(step.payload);
      done.created++;
      io.log(`+ alert  ${step.name}  (id ${made?.id ?? '?'})`);
    } else if (step.action === 'patch') {
      await io.patchAlert(step.id, step.payload);
      done.patched++;
      io.log(`~ alert  ${step.name}  (id ${step.id}, triggers/throttle updated)`);
    } else {
      done.matched++;
      io.log(`= alert  ${step.name}  (id ${step.id}, exists)`);
    }
  }
  return done;
}

if (process.argv[1] && isRunAsMain(import.meta.url, process.argv[1])) {
  const apply = process.argv.includes('--apply');
  const { ok, reason, host, projectId, provisionable, checklists } = buildPlan({
    apiKey: process.env.POSTHOG_API_KEY,
    projectId: process.env.POSTHOG_PROJECT_ID,
    host: process.env.POSTHOG_HOST,
  });
  if (!ok) {
    console.log(reason);
    process.exit(0);
  }
  if (checklists.length) {
    console.log('UI checklist (never POSTed — trigger value and detection config are UI-configured):');
    for (const c of checklists) {
      console.log(`  - ${c.name}: set spike detection ${JSON.stringify(c.proposed_detection)} in error tracking configuration; add the notification on the alerts tab (source: ${c.source})`);
    }
  }
  const base = `${host}/api/projects/${projectId}`;
  if (!apply) {
    console.log(`DRY-RUN against ${host} (no network performed). Re-run with --apply to provision:`);
    console.log(JSON.stringify(planErrorAlertUpserts([], provisionable), null, 2));
    console.log('After provisioning: attach the operator destination in the UI (OQ-1), run Test function, then prove delivery once with the fire-drill (runbook § S2).');
    process.exit(0);
  }
  try {
    const existing = await listAllAlerts(host, { key: process.env.POSTHOG_API_KEY, projectId });
    const done = await provisionErrorAlerts(provisionable, {
      listAlerts: async () => existing,
      createAlert: (payload) => api(base, '/error_tracking/alerts/', { method: 'POST', key: process.env.POSTHOG_API_KEY, body: payload }),
      patchAlert: (id, payload) => api(base, `/error_tracking/alerts/${id}/`, { method: 'PATCH', key: process.env.POSTHOG_API_KEY, body: payload }),
      log: console.log,
    });
    console.log(`done: +${done.created} ~${done.patched} =${done.matched}. Attach destinations in the UI (OQ-1) and run the fire-drill before relying on these alerts.`);
  } catch (e) {
    console.error(`error alerts FAILED: ${e?.message ?? e}`);
    process.exit(1);
  }
}

// Route sweep: failure records and the report (#3546). No browser and no database: route-sweep.mjs feeds it the recorded rows.
// A probe or measure exception is appended to errors.jsonl, apart from probe.jsonl and runs.jsonl, so those two files keep
// their schema and a rerun attempts the failed pair again. An error counts as failed until a later pass for the same
// pair (probe) or the same run (measure) is recorded; the error row itself is never removed.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

export const readJsonl = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

/** First line of the message only (a Playwright call log can carry request detail), with query strings, tokens and
 * named credentials removed, 300 characters at most. */
export function safeError(e, secrets = []) {
  let s = String(e?.message ?? e).split('\n')[0];
  for (const secret of secrets) if (secret) s = s.split(secret).join('[redacted]');
  return s
    .replace(/\?[^\s'")]*/gu, '')
    .replace(/\b(authorization|cookie|set-cookie|apikey|api[-_]key|password|token|secret)\b\s*[=:].*$/iu, '$1 [redacted]')
    .replace(/\bbearer\s+\S+/giu, '[redacted]')
    .replace(/\beyJ[\w-]+(\.[\w-]+)*/gu, '[redacted]')
    .slice(0, 300);
}

export function errorRow({ version, phase, role, route, label = route, mode = null, run = null, error, secrets }) {
  return { measurementVersion: version, phase, role, route, label, mode, run, name: error?.name ?? 'Error', error: safeError(error, secrets), at: new Date().toISOString() };
}

export function recordError(file, fields) {
  const row = errorRow(fields);
  appendFileSync(file, JSON.stringify(row) + '\n');
  return row;
}

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const f = (v) => (v == null ? 'n/a' : String(Math.round(v)));
const cell = (s) => String(s).replace(/\|/gu, '\\|');

/** roles: role names. routes: buildRoutes() output. probe, runs, errors: the recorded rows. expectedRuns: runs per mode. */
export function buildReport({ roles, routes, probe, runs, errors, expectedRuns, version, isDenied, quiet, cap }) {
  const current = (r) => r.measurementVersion === version;
  const probes = new Map(probe.filter(current).map((p) => [`${p.role}|${p.route}`, p]));
  const groups = new Map();
  const ranKeys = new Set();
  for (const r of runs.filter(current)) {
    const k = `${r.role}|${r.route}`;
    (groups.get(k) ?? groups.set(k, []).get(k)).push(r);
    ranKeys.add(`${k}|${r.mode}|${r.run}`);
  }
  // An error is open until a pass for the same probe pair or the same measure run exists.
  const open = new Map();
  let resolvedErrors = 0;
  for (const e of errors.filter(current)) {
    const pair = `${e.role}|${e.route}`;
    const key = e.phase === 'probe' ? `${pair}|probe` : `${pair}|${e.mode}|${e.run}`;
    if (e.phase === 'probe' ? probes.has(pair) : ranKeys.has(key)) { resolvedErrors++; continue; }
    const o = open.get(key) ?? open.set(key, { ...e, pair, attempts: 0 }).get(key);
    o.attempts++; o.error = e.error;
  }
  const openFor = (pair, phase) => [...open.values()].filter((e) => e.pair === pair && e.phase === phase);

  const coverage = { listed: 0, excluded: 0, notProbed: 0, probeFailed: 0, denied: 0, openable: 0, complete: 0, partial: 0, notMeasured: 0, withFailedRuns: 0, usefulUnverified: 0, resolvedErrors, unlistedRuns: 0, expectedRuns };
  const rows = [];
  const uncovered = [];
  const listed = new Set();
  for (const route of routes) {
    if (route.missing) uncovered.push([route.label, 'every role', 'excluded: no seed row']);
    for (const role of roles) {
      const pair = `${role}|${route.path}`;
      listed.add(pair);
      coverage.listed++;
      if (route.missing) { coverage.excluded++; continue; }
      const p = probes.get(pair);
      const probeErrors = openFor(pair, 'probe');
      if (!p && !probeErrors.length) { coverage.notProbed++; uncovered.push([route.label, role, 'not probed']); continue; }
      if (p && isDenied(p)) { coverage.denied++; continue; }
      const rs = groups.get(pair) ?? [];
      const of = (mode) => rs.filter((x) => x.mode === mode);
      const n1 = of('1x').length;
      const n4 = of('4x').length;
      const failedRuns = openFor(pair, 'measure').length;
      let status;
      if (!p) { status = 'probe failed'; coverage.probeFailed++; } else {
        coverage.openable++;
        status = n1 >= expectedRuns && n4 >= expectedRuns ? 'complete' : n1 + n4 > 0 ? 'partial' : 'not measured';
        coverage[status === 'complete' ? 'complete' : status === 'partial' ? 'partial' : 'notMeasured']++;
        if (failedRuns) coverage.withFailedRuns++;
        if (rs.some((x) => x.firstUsefulContent == null)) coverage.usefulUnverified++;
      }
      const g = (mode, pick) => median(of(mode).map(pick));
      const counts = (mode, field) => (of(mode).some((x) => x[field] !== null && x[field] !== undefined) ? `${of(mode).filter((x) => x[field] === true).length}/${of(mode).length}` : 'n/a');
      const drawerCoverage = (mode) => {
        const selected = of(mode);
        if (!selected.some((x) => x.activityDrawerVisible !== null && x.activityDrawerVisible !== undefined)) return 'n/a';
        const visible = selected.filter((x) => x.activityDrawerVisible === true).length;
        const ready = selected.filter((x) => x.activityHistoryMarkerPresent === true && x.activityHistoryVisible === true && x.activityHistoryState === 'ready').length;
        const unverified = selected.filter((x) => x.activityHistoryMarkerPresent !== true).length;
        return `${visible}/${selected.length} visible · ${ready}/${selected.length} ready · ${unverified}/${selected.length} unverified`;
      };
      const sampled = (mode, field) => of(mode).filter((x) => x[field] != null).length;
      rows.push({
        role, route: route.path, label: route.label,
        reads: g('1x', (x) => x.reads), peak: g('1x', (x) => x.peak), reads4: g('4x', (x) => x.reads), peak4: g('4x', (x) => x.peak),
        first1: g('1x', (x) => x.first), first4: g('4x', (x) => x.first),
        feedback1: g('1x', (x) => x.firstFeedback), feedback4: g('4x', (x) => x.firstFeedback),
        useful1: g('1x', (x) => x.firstUsefulContent), useful4: g('4x', (x) => x.firstUsefulContent),
        interaction1: g('1x', (x) => x.firstWorkingInteraction), interaction4: g('4x', (x) => x.firstWorkingInteraction),
        interactionOk1: counts('1x', 'interactionVerified'), interactionOk4: counts('4x', 'interactionVerified'),
        contentErrors1: `${of('1x').filter((x) => x.firstContentError != null).length}/${n1}`,
        contentErrors4: `${of('4x').filter((x) => x.firstContentError != null).length}/${n4}`,
        drawer1: drawerCoverage('1x'), drawer4: drawerCoverage('4x'),
        settled1: g('1x', (x) => x.settled), settled4: g('4x', (x) => x.settled),
        n1, n4, capped: rs.some((x) => x.capped),
        status, expectedRuns, failedRuns,
        samples: Object.fromEntries(['first', 'firstFeedback', 'firstUsefulContent'].map((k) => [k, [sampled('1x', k), sampled('4x', k)]])),
        rs,
      });
    }
  }
  for (const [k, rs] of groups) if (!listed.has(k)) coverage.unlistedRuns += rs.length;
  rows.sort((a, b) => (b.settled4 ?? 0) - (a.settled4 ?? 0));

  // A median over fewer samples than runs says so; a milestone no run reached stays n/a.
  const m = (r, v, field, i) => { const k = r.samples[field][i]; const n = i ? r.n4 : r.n1; return k > 0 && k < n ? `${f(v)} (${k} of ${n})` : f(v); };
  const out = [
    `| Route | Role | Reads (1x / 4x) | Peak in flight (1x / 4x) | Feedback ms | Legacy first ms | Useful content ms | Content errors (n) | Working interaction ms (verified) | Activity drawer (visible · ready · unverified) | Settled ms | Runs of ${expectedRuns} (1x / 4x) | Status |`,
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of rows) out.push(`| \`${r.label}\` | ${r.role} | ${f(r.reads)} / ${f(r.reads4)} | ${f(r.peak)} / ${f(r.peak4)} | ${m(r, r.feedback1, 'firstFeedback', 0)} / ${m(r, r.feedback4, 'firstFeedback', 1)} | ${m(r, r.first1, 'first', 0)} / ${m(r, r.first4, 'first', 1)} | ${m(r, r.useful1, 'firstUsefulContent', 0)} / ${m(r, r.useful4, 'firstUsefulContent', 1)} | ${r.contentErrors1} / ${r.contentErrors4} | ${f(r.interaction1)} (${r.interactionOk1}) / ${f(r.interaction4)} (${r.interactionOk4}) | ${r.drawer1} / ${r.drawer4} | ${f(r.settled1)} / ${f(r.settled4)}${r.capped ? ' (cap)' : ''} | ${r.n1} of ${expectedRuns} / ${r.n4} of ${expectedRuns} | ${r.status}${r.failedRuns ? `, ${r.failedRuns} failed run${r.failedRuns > 1 ? 's' : ''}` : ''} |`);
  out.push('', `Settlement keeps the existing ${quiet} ms quiet window and ${cap} ms cap; capped runs retain the cap value and are flagged. Missing markers stay n/a. Activity content requires a ready history marker inside a visible drawer. A median taken from fewer samples than runs shows its sample count.`);

  const c = coverage;
  const measured = c.complete + c.partial;
  out.push('', '## Coverage', '', '| What | Count |', '|---|---|',
    `| Excluded: no seed row | ${c.excluded} of ${c.listed} |`,
    `| Not probed | ${c.notProbed} of ${c.listed} |`,
    `| Probe failed | ${c.probeFailed} of ${c.listed} |`,
    `| Denied or redirected, not measured | ${c.denied} of ${c.listed} |`,
    `| Openable | ${c.openable} of ${c.listed} |`,
    `| Measured with every run | ${c.complete} of ${c.openable} |`,
    `| Measured with runs missing | ${c.partial} of ${c.openable} |`,
    `| Not measured | ${c.notMeasured} of ${c.openable} |`,
    `| With a failed measure run | ${c.withFailedRuns} of ${c.openable} |`,
    `| Useful content unverified in at least one run | ${c.usefulUnverified} of ${measured} |`,
    `| Earlier errors that a later pass replaced (kept in errors.jsonl) | ${c.resolvedErrors} |`,
    `| Recorded runs for a pair that is not listed (left out of the table) | ${c.unlistedRuns} |`);

  const label = new Map(routes.map((r) => [r.path, r.label]));
  if (open.size) {
    out.push('', '## Failures', '', '| Route | Role | Step | Last error | Attempts |', '|---|---|---|---|---|');
    for (const e of open.values()) if (listed.has(e.pair)) out.push(`| \`${label.get(e.route) ?? e.route}\` | ${e.role} | ${e.phase === 'probe' ? 'probe' : `measure ${e.mode} #${e.run}`} | ${cell(e.error)} | ${e.attempts} |`);
  }
  if (uncovered.length) {
    out.push('', '## Not covered', '', '| Route | Role | Reason |', '|---|---|---|');
    for (const [route, role, reason] of uncovered) out.push(`| \`${route}\` | ${role} | ${reason} |`);
  }
  return { rows, coverage, table: out.join('\n') + '\n' };
}

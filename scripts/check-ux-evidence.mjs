#!/usr/bin/env node
/**
 * Local check that UX claims carry usable evidence (#3576). No network, no browser, no model.
 * Run from the repo root: node scripts/check-ux-evidence.mjs <evidence.json>   → JSON on stdout, exit 1 when any claim fails.
 * Format and rules: docs/ux/evidence-check.md.
 *
 * Staleness is judged by content, not by HEAD: a claim names the revision it was tested at and the
 * files it depends on. It is stale only when one of those files differs now. Merging an unrelated
 * branch (scripts/accept-work.sh) therefore leaves the proof valid.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const PLACEHOLDER = /^\s*(|-|tbd|todo|n\/a|none|unknown|placeholder|lorem.*|not recorded)\s*$/i;
const blank = (v) => v == null || (typeof v === 'string' && PLACEHOLDER.test(v));
const DIMENSIONS = ['accessibility', 'performance', 'theming', 'responsive', 'integrity'];
const REQUIRED = ['ticket', 'module', 'surface', 'state', 'role', 'requirement', 'result', 'evidence', 'revision'];
// #3526 limits.
export const LIMITS = { minPairs: 20, repeatP95: 2000, coldP95: 3500, shellJs: 300000, scripts: 45, cssLang: 100000, reloadJs: 0, readsRepeat: 8, readsCold: 15 };

/** Default staleness test: has any listed file changed between the tested revision and the working tree? */
export const gitChanged = (revision, files, cwd) => {
  try { execFileSync('git', ['diff', '--quiet', revision, '--', ...files], { cwd, stdio: 'ignore' }); return false; } catch { return true; }
};

const fileOk = (ref, base) => { const p = resolve(base, ref); return existsSync(p) && statSync(p).isFile() && statSync(p).size > 0; };

function redesignReasons(r, env) {
  if (!r) return ['redesign_missing'];
  const why = [];
  for (const k of ['before', 'after', 'phone']) if (blank(r[k]) || !env.fileOk(r[k])) why.push(`redesign_${k}_missing_or_empty`);
  if (blank(r.reference) || !/^https:\/\/(www\.)?reui\.io\//.test(r.reference)) why.push('redesign_reference_not_live_reui_url');
  if (!Array.isArray(r.retained) || !r.retained.length || r.retained.some((f) => blank(f?.name))) why.push('redesign_retained_functions_missing');
  else for (const f of r.retained) if (f.result !== 'passed') why.push(`retained_function_${f.result === 'failed' ? 'failed' : 'untested'}:${f.name}`);
  const a = r.audit;
  if (!a || blank(a.file) || !env.fileOk(a.file)) return [...why, 'audit_missing_or_empty'];
  const s = a.scores ?? {};
  const bad = DIMENSIONS.filter((d) => !Number.isInteger(s[d]) || s[d] < 0 || s[d] > 4);
  if (bad.length) why.push(`audit_score_invalid:${bad.join(',')}`);
  else if (a.total !== DIMENSIONS.reduce((n, d) => n + s[d], 0)) why.push('audit_total_mismatch');
  if (!Array.isArray(a.findings) || !a.findings.length) why.push('audit_findings_missing');
  else for (const f of a.findings) {
    if (blank(f.impact) || blank(f.severity) || blank(f.status)) why.push('audit_finding_incomplete');
    else if (/^P[01]$/.test(f.severity) && f.status !== 'resolved') why.push(`audit_unresolved_${f.severity}`);
  }
  if (a.verdict !== 'pass') why.push('audit_verdict_not_pass');
  if (!['done', 'not needed'].includes(a.retest)) why.push('audit_retest_missing');
  return why;
}

/** @returns {{why: string[], gap: string|null}} */
function assetReasons(x) {
  if (!x) return { why: ['assets_missing'], gap: null };
  const why = [];
  for (const k of ['imports', 'consumers']) if (!Array.isArray(x[k]) || !x[k].length) why.push(`assets_${k}_missing`);
  if (blank(x.baseline) || blank(x.candidate)) why.push('assets_comparison_missing');
  if (x.regression && x.regression !== 'none') why.push('assets_regression_unresolved');
  if (!blank(x.outstanding)) return { why, gap: x.outstanding };
  const m = x.measured;
  if (!m) return { why: [...why, 'assets_measurements_missing'], gap: null };
  if (!(m.pairs >= LIMITS.minPairs)) why.push('assets_sample_below_20_pairs');
  if (!(m.repeatP95 <= LIMITS.repeatP95)) why.push('assets_repeat_p95_over_2000ms');
  if (!(m.coldP95 <= LIMITS.coldP95)) why.push('assets_cold_p95_over_3500ms');
  if (!(m.shellJsBytes <= LIMITS.shellJs + (x.routeAllowance ?? 0))) why.push('assets_shell_js_over_ceiling');
  if (!(m.scripts <= LIMITS.scripts)) why.push('assets_scripts_over_45');
  if (!(m.cssLangBytes <= LIMITS.cssLang)) why.push('assets_css_lang_over_100000');
  if (m.reloadJsBytes !== LIMITS.reloadJs) why.push('assets_unchanged_js_refetched');
  if (!(m.readsRepeat <= LIMITS.readsRepeat) || !(m.readsCold <= LIMITS.readsCold)) why.push('assets_reads_over_8_15');
  return { why, gap: null };
}

// Only a waiver of a named requirement needs the owner. A conforming claim carries no owner field.
function exceptionOk(e, c) {
  return e && e.accepted === true && !blank(e.approvedBy) && !blank(e.reason) && !blank(e.decisionRef) && e.revision === c.revision
    && e.scope?.surface === c.surface && e.scope?.state === c.state && e.scope?.role === c.role && e.scope?.requirement === c.requirement;
}

export function validate(input, env = {}) {
  const base = env.base ?? process.cwd();
  const e = { fileOk: (r) => fileOk(r, base), changed: (rev, files) => gitChanged(rev, files, env.repo ?? process.cwd()), ...env };
  const claims = input.claims ?? [];
  const results = claims.map((c) => {
    const key = [c.surface, c.state, c.role];
    const why = REQUIRED.filter((k) => blank(c[k])).map((k) => `missing_${k}`);
    let gap = null;
    if (!why.length) {
      if (input.roles && !input.roles.includes(c.role)) why.push('unknown_role');
      if (blank(c.evidence) || !e.fileOk(c.evidence)) why.push('evidence_file_missing_or_empty');
      if (c.result === 'failed') why.push('requirement_failed');
      else if (c.result !== 'passed') why.push('untested');
      const files = c.files ?? [];
      if (!files.length) why.push('missing_files');
      else if (e.changed(c.revision, files)) why.push('stale_files_changed_since_tested_revision');
      if (c.shared) {
        const cur = input.shared?.[c.shared.id];
        if (cur !== c.shared.version) why.push('shared_version_changed');
        const own = c.shared.consumer ?? {};
        if (blank(own.data) || blank(own.role) || blank(own.visible)) why.push('shared_consumer_proof_missing');
        else if (own.role !== c.role) why.push('shared_consumer_role_mismatch');
      }
      if (c.kind === 'redesign') why.push(...redesignReasons(c.redesign, e));
      if (c.kind === 'assets') { const a = assetReasons(c.assets); why.push(...a.why); gap = a.gap; }
      else if (c.kind !== 'redesign' && c.kind !== 'nonvisual' && c.kind !== 'visual') why.push('unknown_kind');
    }
    const excepted = why.length && exceptionOk(c.exception, c);
    const status = excepted ? 'excepted' : why.length ? 'rejected' : gap ? 'gap' : 'verified';
    return { key, ticket: c.ticket, status, reasons: excepted ? ['owner_exception:' + c.exception.decisionRef, ...why] : why, ...(gap ? { gap } : {}) };
  });
  const seen = new Set(results.map((r) => r.key.join('|')));
  const missing = (input.expected ?? []).filter((x) => !seen.has([x.surface, x.state, x.role].join('|')))
    .map((x) => ({ key: [x.surface, x.state, x.role], status: 'rejected', reasons: ['missing_claim'] }));
  const regressions = (input.regressions ?? []).filter((r) => r.confirmed);
  const blocking = regressions.filter((r) => !r.knownBaseline).map((r) => ({ route: r.route, reason: 'confirmed_regression_blocks_shared_change' }));
  const gaps = [
    ...results.filter((r) => r.gap).map((r) => ({ key: r.key, gap: r.gap, ref: '#3182' })),
    ...regressions.filter((r) => r.knownBaseline).map((r) => ({ route: r.route, gap: 'known baseline miss', ref: '#3182' })),
  ];
  const all = [...results, ...missing];
  const bad = all.filter((r) => r.status === 'rejected');
  return { ok: !bad.length && !blocking.length, counts: Object.fromEntries(['verified', 'excepted', 'gap', 'rejected'].map((s) => [s, all.filter((r) => r.status === s).length])), results: all, blocking, gaps };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) { console.error('usage: node scripts/check-ux-evidence.mjs <evidence.json>'); process.exit(2); }
  const out = validate(JSON.parse(readFileSync(file, 'utf8')), { base: dirname(resolve(file)) });
  console.log(JSON.stringify(out, null, 2));
  if (!out.ok) {
    for (const r of out.results.filter((x) => x.status === 'rejected')) console.error(`ux-evidence: REJECTED ${r.key.join(' / ')}: ${r.reasons.join(', ')}`);
    for (const b of out.blocking) console.error(`ux-evidence: BLOCKED by regression in ${b.route}`);
    console.error('Fix each reason, record the new evidence, then run this command again.');
    process.exit(1);
  }
}

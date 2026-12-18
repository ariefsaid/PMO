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
// #3526 limits. Fixed here: no field of the input can raise any of them.
export const LIMITS = { minPairs: 20, repeatP95: 2000, coldP95: 3500, shellJs: 300000, totalJs: 480000, scripts: 45, cssLang: 100000, reloadJs: 0, readsContent: 8, readsScroll: 15 };
// Per-route total JS ceilings (shared shell included), #3526 "Proposed JS ceiling". Any other route gets LIMITS.totalJs.
export const ROUTE_CEILINGS = { procurement: 480000, tasks: 480000, activity: 400000, overview: 450000, contract: 480000, budget: 440000, orders: 460000, materials: 430000, documents: 440000, issues: 430000 };

/** Default staleness test: has any listed file changed between the tested revision and the working tree? */
export const gitChanged = (revision, files, cwd) => {
  try { execFileSync('git', ['diff', '--quiet', revision, '--', ...files], { cwd, stdio: 'ignore' }); return false; } catch { return true; }
};

const fileOk = (ref, base) => { const p = resolve(base, ref); return existsSync(p) && statSync(p).isFile() && statSync(p).size > 0; };

function redesignReasons(r, env, design) {
  if (!r) return ['redesign_missing'];
  const why = [];
  for (const k of ['before', 'after', 'phone']) if (blank(r[k]) || !env.fileOk(r[k])) why.push(`redesign_${k}_missing_or_empty`);
  if (blank(r.reference) || !/^https:\/\/(www\.)?reui\.io\//.test(r.reference)) why.push('redesign_reference_not_live_reui_url');
  if (!Array.isArray(r.retained) || !r.retained.length || r.retained.some((f) => blank(f?.name))) why.push('redesign_retained_functions_missing');
  else for (const f of r.retained) if (f.result !== 'passed') why.push(`retained_function_${f.result === 'failed' ? 'failed' : 'untested'}:${f.name}`);
  // The designer records the original scope separately from the builder's test results.
  if (typeof design?.approvalRef !== 'string' || blank(design.approvalRef)) why.push('design_approval_ref_missing');
  if (typeof design?.target !== 'string' || blank(design.target) || !env.fileOk(design.target)) why.push('design_target_missing_or_empty');
  const required = design?.capabilities;
  if (!Array.isArray(required) || !required.length || required.some(name => typeof name !== 'string' || blank(name))) {
    why.push('design_inventory_missing');
  } else {
    const listed = new Set(Array.isArray(r.retained) ? r.retained.map(f => f?.name) : []);
    for (const name of required) if (!listed.has(name)) why.push(`retained_function_missing:${name}`);
  }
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

const count = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const amount = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const NO_ALLOWANCE = ['routeAllowance', 'allowance', 'ceiling', 'ceilingBytes', 'limits'];

/** @returns {{why: string[], gap: string|null}} */
function assetReasons(x) {
  if (!x) return { why: ['assets_missing'], gap: null };
  const why = [];
  for (const k of ['imports', 'consumers']) if (!Array.isArray(x[k]) || !x[k].length) why.push(`assets_${k}_missing`);
  if (blank(x.baseline) || blank(x.candidate)) why.push('assets_comparison_missing');
  if (x.regression !== 'none') why.push('assets_regression_unresolved');
  for (const k of NO_ALLOWANCE) if (k in x) why.push(`assets_allowance_not_accepted:${k}`);
  // A recorded gap is never a pass. It stays unverified under #3182.
  const gap = blank(x.outstanding) ? null : x.outstanding;
  const m = x.measured;
  if (gap && !m) return { why, gap };
  if (!m || typeof m !== 'object') return { why: [...why, 'assets_measurements_missing'], gap: null };
  // Development checks still enforce costs. Only candidate evidence can earn a timing pass.
  const timing = ['test', 'pairs', 'coldP95', 'repeatP95'];
  const deferred = x.stage === 'development' && timing.every(k => !Object.hasOwn(m, k));
  const bad = [];
  const need = (name, ok, v) => { if (!ok(v)) bad.push(name); };
  need('scripts', count, m.scripts);
  if (!deferred) {
    need('pairs', count, m.pairs);
    for (const k of ['coldP95', 'repeatP95']) need(k, amount, m[k]);
  }
  for (const k of ['shellJsBytes', 'totalJsBytes', 'cssLangBytes', 'reloadJsBytes']) need(k, count, m[k]);
  for (const mode of ['cold', 'repeat']) for (const point of ['content', 'scroll']) need(`reads.${mode}.${point}`, count, m.reads?.[mode]?.[point]);
  if (!m.reads || typeof m.reads !== 'object') bad.splice(bad.findIndex((n) => n.startsWith('reads.')), 4, 'reads');
  why.push(...[...new Set(bad)].map((n) => `assets_measured_invalid:${n}`));
  const t = m.test;
  if (!deferred && !(t && t.users === 100 && t.device === 'old-phone' && t.network === '4g')) why.push('assets_test_not_100_user_old_phone_4g');
  if (count(m.pairs) && m.pairs < LIMITS.minPairs) why.push('assets_sample_below_20_pairs');
  const ok = (k) => !bad.includes(k);
  if (ok('repeatP95') && m.repeatP95 > LIMITS.repeatP95) why.push('assets_repeat_p95_over_2000ms');
  if (ok('coldP95') && m.coldP95 > LIMITS.coldP95) why.push('assets_cold_p95_over_3500ms');
  if (ok('shellJsBytes') && m.shellJsBytes > LIMITS.shellJs) why.push('assets_shell_js_over_300000');
  if (ok('totalJsBytes')) {
    const cap = Math.min(LIMITS.totalJs, ROUTE_CEILINGS[typeof x.route === 'string' ? x.route.toLowerCase() : ''] ?? LIMITS.totalJs);
    if (m.totalJsBytes > cap) why.push(`assets_total_js_over_ceiling:${cap}`);
    if (ok('shellJsBytes') && m.shellJsBytes > m.totalJsBytes) why.push('assets_shell_js_exceeds_total');
  }
  if (ok('scripts') && m.scripts > LIMITS.scripts) why.push('assets_scripts_over_45');
  if (ok('cssLangBytes') && m.cssLangBytes > LIMITS.cssLang) why.push('assets_css_lang_over_100000');
  if (ok('reloadJsBytes') && m.reloadJsBytes !== LIMITS.reloadJs) why.push('assets_unchanged_js_refetched');
  // 8 reads through first content and 15 through scroll, for cold and for repeat alike.
  for (const mode of ['cold', 'repeat']) {
    const c = m.reads?.[mode]?.content, sc = m.reads?.[mode]?.scroll;
    if (ok(`reads.${mode}.content`) && c > LIMITS.readsContent) why.push(`assets_reads_${mode}_content_over_8`);
    if (ok(`reads.${mode}.scroll`) && sc > LIMITS.readsScroll) why.push(`assets_reads_${mode}_scroll_over_15`);
    if (ok(`reads.${mode}.content`) && ok(`reads.${mode}.scroll`) && sc < c) why.push(`assets_reads_${mode}_scroll_below_content`);
  }
  return { why, gap: deferred ? gap ?? 'Release candidate timing pending' : gap };
}

// Only a waiver of a named requirement needs the owner. A conforming claim carries no owner field.
// Only a waiver of a named, failed requirement needs the owner. A conforming claim carries no owner field.
// It never replaces fresh proof: every reason other than the failed result still blocks.
const WAIVABLE = new Set(['requirement_failed']);
const SCOPE = ['module', 'surface', 'state', 'role', 'requirement'];
const keyOf = (x) => SCOPE.map((k) => x[k]).join('|');
function exceptionOk(e, c) {
  return e && e.accepted === true && !blank(e.approvedBy) && !blank(e.reason) && !blank(e.decisionRef) && e.revision === c.revision
    && SCOPE.every((k) => e.scope?.[k] === c[k]);
}
// #3552 inventory entries name `surfaceId` and carry no state. Both read as a surface in its default state.
const normExpected = (x) => ({ module: x?.module, surface: x?.surface ?? x?.surfaceId, state: x?.state ?? 'default', role: x?.role, requirement: x?.requirement });

// Compare three independent records: tested source, expected inventory binding and observed use.
// One diff covers all scanned paths. Split scans by shared behaviour to isolate stale groups.
function addScannedUses(input, claims, results, env, problems, listed) {
  const scan = input.scan;
  if (!scan) return;
  const rows = scan.rows;
  if (!Array.isArray(rows) || !rows.length || blank(scan.revision) || typeof scan.evidence !== 'string'
      || blank(scan.evidence) || !env.fileOk(scan.evidence)) {
    problems.push('scan_missing_or_incomplete');
    return;
  }
  const paths = [...new Set(rows.map(r => r?.file))];
  if (paths.some(f => typeof f !== 'string' || blank(f)) || env.changed(scan.revision, paths)) {
    problems.push('scan_files_missing_or_stale');
    return;
  }
  const expected = new Map(input.expected.map(x => [keyOf(normExpected(x)), x.binding]));
  const tested = claims.filter((c, i) => c.part && results[i].status === 'verified'
    && ['visual', 'redesign'].includes(c.kind));
  const covered = new Set(results.map(r => r.key.join('|')));
  const fields = ['id', 'version', 'behaviour', 'source', 'stored', 'options'];
  for (const row of rows) {
    const use = normExpected(row);
    const key = keyOf(use);
    const binding = expected.get(key);
    const matches = part => fields.every(k => typeof row[k] === 'string' && !blank(row[k]) && row[k] === part?.[k]);
    const source = tested.find(c => c.role === use.role && c.requirement === use.requirement && matches(c.part));
    if (!binding || !source || !matches(binding) || input.shared?.[row.id] !== row.version
        || covered.has(key) || binding.file !== row.file) {
      problems.push('scan_unproven_or_mismatched:' + key);
      continue;
    }
    covered.add(key);
    listed.add(row.file);
    results.push({key: SCOPE.map(k => use[k]), ticket: source.ticket, status: 'verified',
      via: 'scan', source: keyOf(source), reasons: []});
  }
}

export function validate(input, env = {}) {
  const base = env.base ?? process.cwd();
  const e = { fileOk: (r) => fileOk(r, base), changed: (rev, files) => gitChanged(rev, files, env.repo ?? process.cwd()), ...env };
  const problems = [];
  if (!input || typeof input !== 'object') return { ok: false, problems: ['input_not_an_object'], counts: {}, results: [], unverified: [], blocking: [], gaps: [] };
  const claims = Array.isArray(input.claims) ? input.claims : [];
  const expected = Array.isArray(input.expected) ? input.expected.map(normExpected) : [];
  if (!expected.length) problems.push('no_expected_set');
  if (!claims.length) problems.push('no_claims');
  for (const x of expected) if (SCOPE.some((k) => blank(x[k]))) problems.push(`expected_entry_incomplete:${keyOf(x)}`);
  const designs = new Map();
  for (const [i, x] of expected.entries()) {
    const design = input.expected[i]?.design;
    if (!design) continue;
    const key = keyOf(x);
    if (designs.has(key)) problems.push(`duplicate_design:${key}`);
    designs.set(key, design);
  }
  const results = claims.map((c) => {
    const key = SCOPE.map((k) => c[k]);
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
      const design = designs.get(keyOf(c));
      if (design && c.kind !== 'redesign') why.push('redesign_evidence_required');
      if (c.kind === 'redesign') why.push(...redesignReasons(c.redesign, e, design));
      else if (c.kind === 'assets') { const a = assetReasons(c.assets); why.push(...a.why); gap = a.gap; }
      else if (c.kind !== 'nonvisual' && c.kind !== 'visual') why.push('unknown_kind');
    }
    const excepted = why.length && why.every((w) => WAIVABLE.has(w)) && exceptionOk(c.exception, c);
    const status = excepted ? 'excepted' : why.length ? 'rejected' : gap ? 'unverified' : 'verified';
    return { key, ticket: c.ticket, status, reasons: excepted ? ['owner_exception:' + c.exception.decisionRef, ...why] : why, ...(gap ? { gap } : {}) };
  });
  const listed = new Set(claims.flatMap((c) => c.files ?? []));
  // Reusing a binding scan cannot replace review of an explicitly designed screen.
  const reviewed = new Set(claims.filter(c => c.kind === 'redesign').map(keyOf));
  for (const key of designs.keys()) if (!reviewed.has(key)) problems.push(`redesign_claim_missing:${key}`);
  if (expected.length) addScannedUses(input, claims, results, e, problems, listed);
  const seen = new Set(results.map((r) => r.key.join('|')));
  const missing = expected.filter((x) => !seen.has(keyOf(x)))
    .map((x) => ({ key: SCOPE.map((k) => x[k]), status: 'rejected', reasons: ['missing_claim'] }));
  for (const f of env.changedFiles ?? []) if (!listed.has(f)) problems.push(`changed_file_unclaimed:${f}`);
  const regressions = (input.regressions ?? []).filter((r) => r.confirmed);
  const blocking = regressions.filter((r) => !r.knownBaseline).map((r) => ({ route: r.route, reason: 'confirmed_regression_blocks_shared_change' }));
  const gaps = [
    ...results.filter((r) => r.gap).map((r) => ({ key: r.key, gap: r.gap, ref: '#3182' })),
    ...regressions.filter((r) => r.knownBaseline).map((r) => ({ route: r.route, gap: 'known baseline miss', ref: '#3182' })),
  ];
  const all = [...results, ...missing];
  const bad = all.filter((r) => r.status === 'rejected');
  return {
    ok: !bad.length && !blocking.length && !problems.length,
    problems,
    counts: Object.fromEntries(['verified', 'excepted', 'unverified', 'rejected'].map((st) => [st, all.filter((r) => r.status === st).length])),
    results: all, unverified: all.filter((r) => r.status === 'unverified'), blocking, gaps,
  };
}

// Work that changes what a person sees needs a manifest. Tests, locale files and docs do not.
export const isAffected = (f) => /^pmo-portal\/(pages\/|App\.tsx$|src\/components\/|src\/.*\.css$|index\.css$)/.test(f) && !/(__tests__|\.test\.|\.spec\.)/.test(f);

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv[2];
  if (a === '--affected') { // stdin: changed file names; prints the ones that need a manifest, one per line
    const files = readFileSync(0, 'utf8').split('\n').filter(isAffected);
    console.log(files.join('\n'));
    process.exit(0);
  }
  if (!a || a.startsWith('--')) { console.error('usage: node scripts/check-ux-evidence.mjs <evidence.json>   (UX_CHANGED = newline-separated changed UI files)'); process.exit(2); }
  let input;
  try { input = JSON.parse(readFileSync(a, 'utf8')); } catch (err) { console.error(`ux-evidence: cannot read ${a}: ${err.message}`); process.exit(1); }
  const changedFiles = (process.env.UX_CHANGED ?? '').split('\n').filter(Boolean);
  const out = validate(input, { base: dirname(resolve(a)), changedFiles });
  console.log(JSON.stringify(out, null, 2));
  if (!out.ok) {
    for (const p of out.problems) console.error(`ux-evidence: PROBLEM ${p}`);
    for (const r of out.results.filter((x) => x.status === 'rejected')) console.error(`ux-evidence: REJECTED ${r.key.join(' / ')}: ${r.reasons.join(', ')}`);
    for (const x of out.blocking) console.error(`ux-evidence: BLOCKED by regression in ${x.route}`);
    console.error('Fix each reason, record the new evidence, then run this command again.');
    process.exit(1);
  }
}

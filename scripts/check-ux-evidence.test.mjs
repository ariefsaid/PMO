import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { validate } from './check-ux-evidence.mjs';

// Synthetic: every file "exists" and nothing changed, unless a case says otherwise.
const env = (o = {}) => ({ fileOk: () => true, changed: () => false, ...o });
const claim = (o = {}) => ({
  ticket: '#1', module: 'Projects', surface: 'list', state: 'default', role: 'Admin', requirement: 'R9',
  result: 'passed', evidence: 'e/list.json', revision: 'abc', files: ['a.tsx'], kind: 'nonvisual', ...o,
});
const audit = (o = {}) => ({
  file: 'audit.md', scores: { accessibility: 4, performance: 3, theming: 4, responsive: 3, integrity: 4 }, total: 18,
  findings: [{ impact: 'low', severity: 'P3', status: 'open' }], verdict: 'pass', retest: 'done', ...o,
});
const redesign = (o = {}) => ({
  before: 'b.png', after: 'a.png', phone: 'p.png', reference: 'https://reui.io/x',
  retained: [{ name: 'filter', result: 'passed' }], audit: audit(), ...o,
});
const run = (claims, input = {}, e = env()) => validate({ claims, ...input }, e);
const reasons = (out) => out.results.flatMap((r) => r.reasons);

test('complete current evidence passes with no owner, review or signature field, for a redesign too', () => {
  const c = claim({ kind: 'redesign', redesign: redesign() });
  assert.deepEqual(Object.keys(c).filter((k) => /owner|review|signature|approv|exception/i.test(k)), []);
  assert.equal(run([c]).ok, true);
});

test('valid nonvisual claim passes', () => {
  const out = run([claim()]);
  assert.equal(out.ok, true);
  assert.equal(out.counts.verified, 1);
});

test('rejects missing, untested, stale, wrong-role and failed claims with a reason each', () => {
  assert.deepEqual(reasons(run([], { expected: [{ surface: 'list', state: 'default', role: 'Admin' }] })), ['missing_claim']);
  assert.ok(reasons(run([claim({ result: 'untested' })])).includes('untested'));
  assert.ok(reasons(run([claim()], {}, env({ changed: () => true }))).includes('stale_files_changed_since_tested_revision'));
  assert.ok(reasons(run([claim({ role: 'Guest' })], { roles: ['Admin'] })).includes('unknown_role'));
  const out = run([claim({ result: 'failed' })]);
  assert.equal(out.ok, false);
  assert.ok(reasons(out).includes('requirement_failed'));
  assert.ok(reasons(run([claim({ evidence: '' })])).includes('missing_evidence'));
  assert.ok(reasons(run([claim()], {}, env({ fileOk: () => false }))).includes('evidence_file_missing_or_empty'));
});

test('a failing retained function is not hidden by a high audit total', () => {
  const out = run([claim({ kind: 'redesign', redesign: redesign({ audit: audit({ total: 18 }), retained: [{ name: 'filter', result: 'passed' }, { name: 'export', result: 'failed' }] }) })]);
  assert.equal(out.ok, false);
  assert.ok(reasons(out).includes('retained_function_failed:export'));
});

test('redesign: valid passes; blank audit, wrong total, P1, placeholder reference and empty files are rejected', () => {
  assert.equal(run([claim({ kind: 'redesign', redesign: redesign() })]).ok, true);
  const bad = (r, why) => assert.ok(reasons(run([claim({ kind: 'redesign', redesign: redesign(r) })], {}, env({ fileOk: (f) => f !== 'p.png' || why !== 'redesign_phone_missing_or_empty' }))).includes(why), why);
  bad({ audit: undefined }, 'audit_missing_or_empty');
  bad({ audit: audit({ file: 'TBD' }) }, 'audit_missing_or_empty');
  bad({ audit: audit({ total: 19 }) }, 'audit_total_mismatch');
  bad({ audit: audit({ scores: { accessibility: 5, performance: 3, theming: 4, responsive: 3, integrity: 4 } }) }, 'audit_score_invalid:accessibility');
  bad({ audit: audit({ findings: [{ impact: 'blocks entry', severity: 'P1', status: 'open' }] }) }, 'audit_unresolved_P1');
  bad({ audit: audit({ findings: [] }) }, 'audit_findings_missing');
  bad({ audit: audit({ verdict: 'fail' }) }, 'audit_verdict_not_pass');
  bad({ reference: 'TBD' }, 'redesign_reference_not_live_reui_url');
  bad({ reference: 'https://example.com/x' }, 'redesign_reference_not_live_reui_url');
  bad({}, 'redesign_phone_missing_or_empty');
});

test('shared result: reused when version and the consumer own proof match, rejected otherwise', () => {
  const shared = (o = {}) => ({ id: 'picker', version: 'v1', consumer: { data: 'projects', role: 'Admin', visible: 'row shows picker' }, ...o });
  const input = { shared: { picker: 'v1' } };
  assert.equal(run([claim({ shared: shared() })], input).ok, true);
  assert.ok(reasons(run([claim({ shared: shared() })], { shared: { picker: 'v2' } })).includes('shared_version_changed'));
  assert.ok(reasons(run([claim({ shared: shared({ consumer: {} }) })], input)).includes('shared_consumer_proof_missing'));
  assert.ok(reasons(run([claim({ shared: shared({ consumer: { data: 'x', role: 'Engineer', visible: 'y' } }) })], input)).includes('shared_consumer_role_mismatch'));
  // a changed shared dependency file makes the consumer stale
  assert.ok(reasons(run([claim({ shared: shared() })], input, env({ changed: () => true }))).includes('stale_files_changed_since_tested_revision'));
});

test('an approved exception counts; an incomplete or old one does not', () => {
  const ex = { accepted: true, approvedBy: 'owner', reason: 'ships later', decisionRef: 'D-1', revision: 'abc', scope: { surface: 'list', state: 'default', role: 'Admin', requirement: 'R9' } };
  const out = run([claim({ result: 'failed', exception: ex })]);
  assert.equal(out.ok, true);
  assert.equal(out.counts.excepted, 1);
  assert.equal(run([claim({ result: 'failed', exception: { ...ex, decisionRef: '' } })]).ok, false);
  assert.equal(run([claim({ result: 'failed', exception: { ...ex, revision: 'old' } })]).ok, false);
  assert.equal(run([claim({ result: 'failed', exception: { ...ex, scope: { ...ex.scope, requirement: 'R1' } } })]).ok, false);
  assert.equal(run([claim({ result: 'failed', exception: { ...ex, scope: undefined } })]).ok, false);
});

const assets = (o = {}) => ({
  imports: ['x.ts'], consumers: ['/projects'], baseline: 'b1', candidate: 'c1', regression: 'none',
  measured: { pairs: 20, repeatP95: 1900, coldP95: 3400, shellJsBytes: 300000, scripts: 45, cssLangBytes: 100000, reloadJsBytes: 0, readsRepeat: 8, readsCold: 15 }, ...o,
});
test('runtime assets: limits pass at the edge, fail past it, gaps stay visible under #3182', () => {
  assert.equal(run([claim({ kind: 'assets', assets: assets() })]).ok, true);
  const over = (m, why) => assert.ok(reasons(run([claim({ kind: 'assets', assets: assets({ measured: { ...assets().measured, ...m } }) })])).includes(why), why);
  over({ pairs: 19 }, 'assets_sample_below_20_pairs');
  over({ repeatP95: 2001 }, 'assets_repeat_p95_over_2000ms');
  over({ coldP95: 3501 }, 'assets_cold_p95_over_3500ms');
  over({ shellJsBytes: 300001 }, 'assets_shell_js_over_ceiling');
  over({ scripts: 46 }, 'assets_scripts_over_45');
  over({ cssLangBytes: 100001 }, 'assets_css_lang_over_100000');
  over({ reloadJsBytes: 1 }, 'assets_unchanged_js_refetched');
  over({ readsCold: 16 }, 'assets_reads_over_8_15');
  assert.ok(reasons(run([claim({ kind: 'assets', assets: assets({ baseline: '' }) })])).includes('assets_comparison_missing'));
  assert.ok(reasons(run([claim({ kind: 'assets', assets: assets({ regression: 'p95 up' }) })])).includes('assets_regression_unresolved'));
  const gap = run([claim({ kind: 'assets', assets: assets({ measured: undefined, outstanding: 'old-phone run not done' }) })]);
  assert.equal(gap.ok, true);
  assert.equal(gap.counts.verified, 0);
  assert.deepEqual(gap.gaps.map((g) => g.ref), ['#3182']);
});

test('a confirmed regression in an unrelated route blocks; a known baseline miss is listed, not blocking', () => {
  const blocked = run([claim()], { regressions: [{ route: '/invoices', confirmed: true }] });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.blocking[0].route, '/invoices');
  const known = run([claim()], { regressions: [{ route: '/gantt', confirmed: true, knownBaseline: true }] });
  assert.equal(known.ok, true);
  assert.equal(known.gaps[0].ref, '#3182');
});

test('merging an unrelated branch does not stale a proof; changing a listed file does (real git)', () => {
  const d = mkdtempSync(join(tmpdir(), 'uxev-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  writeFileSync(join(d, 'a.tsx'), '1'); git('add', '.'); git('commit', '-qm', 'a');
  const rev = git('rev-parse', 'HEAD');
  git('checkout', '-qb', 'other'); writeFileSync(join(d, 'b.tsx'), '1'); git('add', '.'); git('commit', '-qm', 'b');
  git('checkout', '-q', 'main');
  git('merge', '--no-ff', '--no-commit', 'other'); // what scripts/accept-work.sh does before it runs the proofs
  const e = { fileOk: () => true, repo: d };
  assert.equal(validate({ claims: [claim({ revision: rev })] }, e).ok, true);
  writeFileSync(join(d, 'a.tsx'), '2');
  assert.ok(reasons(validate({ claims: [claim({ revision: rev })] }, e)).includes('stale_files_changed_since_tested_revision'));
  assert.ok(reasons(validate({ claims: [claim({ revision: 'nope' })] }, e)).includes('stale_files_changed_since_tested_revision'));
});

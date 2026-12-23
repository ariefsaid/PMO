import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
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
const design = { target: 'reference.png', approvalRef: 'decision-7', capabilities: ['filter'] };
const fields = (c) => ({ ...(c.kind === 'redesign' ? { design } : {}), module: c.module, surface: c.surface, state: c.state, role: c.role, requirement: c.requirement });
// The expected set is authoritative, so a helper run expects exactly what it claims unless a case says otherwise.
const run = (claims, input = {}, e = env()) => validate({ claims, expected: claims.map(fields), ...input }, e);
const reasons = (out) => out.results.flatMap((r) => r.reasons);

test('the approved scope is independent of the builder’s redesign claim', () => {
  const c = claim({ kind: 'redesign', redesign: redesign() });
  assert.deepEqual(Object.keys(c).filter((k) => /owner|review|signature|approv|exception/i.test(k)), []);
  assert.equal(run([c]).ok, true);
});

test('redesign proof requires the approved target and every capability from the original inventory', () => {
  const c = claim({ kind: 'redesign', redesign: redesign() });
  const check = (d, e) => run([c], { expected: [{ ...fields(c), design: d }] }, e);
  assert.equal(check(undefined).ok, false);
  assert.equal(check({ ...design, approvalRef: true }).ok, false);
  assert.equal(check({ ...design, approvalRef: 'TBD' }).ok, false);
  assert.equal(check(design, env({ fileOk: f => f !== design.target })).ok, false);
  assert.equal(check({ ...design, capabilities: [] }).ok, false);
  const omitted = check({ ...design, capabilities: ['filter', 'column chooser', 'page size'] });
  assert.ok(reasons(omitted).includes('retained_function_missing:column chooser'));
  assert.ok(reasons(omitted).includes('retained_function_missing:page size'));
  assert.equal(run([claim({ kind: 'visual' })], { expected: [fields(c)] }).ok, false);
});

test('valid nonvisual claim passes', () => {
  const out = run([claim()]);
  assert.equal(out.ok, true);
  assert.equal(out.counts.verified, 1);
});

test('rejects missing, untested, stale, wrong-role and failed claims with a reason each', () => {
  assert.deepEqual(reasons(run([], { expected: [fields(claim())] })), ['missing_claim']);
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
  const ex = { accepted: true, approvedBy: 'owner', reason: 'ships later', decisionRef: 'D-1', revision: 'abc', scope: { module: 'Projects', surface: 'list', state: 'default', role: 'Admin', requirement: 'R9' } };
  const out = run([claim({ result: 'failed', exception: ex })]);
  assert.equal(out.ok, true);
  assert.equal(out.counts.excepted, 1);
  assert.equal(run([claim({ result: 'failed', exception: { ...ex, decisionRef: '' } })]).ok, false);
  assert.equal(run([claim({ result: 'failed', exception: { ...ex, revision: 'old' } })]).ok, false);
  assert.equal(run([claim({ result: 'failed', exception: { ...ex, scope: { ...ex.scope, requirement: 'R1' } } })]).ok, false);
  assert.equal(run([claim({ result: 'failed', exception: { ...ex, scope: undefined } })]).ok, false);
});

// The documented shape: docs/ux/evidence-check.md, "Runtime assets".
const measured = (o = {}) => ({
  test: { users: 100, device: 'old-phone', network: '4g' }, pairs: 20, coldP95: 3500, repeatP95: 2000,
  shellJsBytes: 300000, totalJsBytes: 480000, scripts: 45, cssLangBytes: 100000, reloadJsBytes: 0,
  reads: { cold: { content: 8, scroll: 15 }, repeat: { content: 8, scroll: 15 } }, ...o,
});
const assets = (o = {}) => ({
  route: 'procurement', imports: ['x.ts'], consumers: ['/projects'], baseline: 'b1', candidate: 'c1', regression: 'none', measured: measured(), ...o,
});
const assetClaim = (a) => claim({ kind: 'assets', assets: a });
const assetReasons = (m, a = {}) => reasons(run([assetClaim(assets({ measured: measured(m), ...a }))]));

test('runtime assets: the limits pass at the edge, fail past it', () => {
  assert.equal(run([assetClaim(assets())]).ok, true);
  const over = (m, why, a) => assert.ok(assetReasons(m, a).includes(why), why + ' ' + assetReasons(m, a));
  over({ pairs: 19 }, 'assets_sample_below_20_pairs');
  over({ repeatP95: 2001 }, 'assets_repeat_p95_over_2000ms');
  over({ coldP95: 3501 }, 'assets_cold_p95_over_3500ms');
  over({ shellJsBytes: 300001, totalJsBytes: 400000 }, 'assets_shell_js_over_300000');
  over({ scripts: 46 }, 'assets_scripts_over_45');
  over({ cssLangBytes: 100001 }, 'assets_css_lang_over_100000');
  over({ reloadJsBytes: 1 }, 'assets_unchanged_js_refetched');
  assert.ok(reasons(run([assetClaim(assets({ baseline: '' }))])).includes('assets_comparison_missing'));
  assert.ok(reasons(run([assetClaim(assets({ regression: 'p95 up' }))])).includes('assets_regression_unresolved'));
});

test('the misclassified speed claims in invalid-speed-claims.log are rejected', () => {
  assert.ok(assetReasons({ shellJsBytes: 310000 }).includes('assets_shell_js_over_300000'));
  assert.ok(assetReasons({ totalJsBytes: 481000 }).includes('assets_total_js_over_ceiling:480000'));
  assert.ok(assetReasons({ reads: { cold: { content: 12, scroll: 15 }, repeat: { content: 8, scroll: 15 } } }).includes('assets_reads_cold_content_over_8'));
  assert.ok(assetReasons({ scripts: null }).includes('assets_measured_invalid:scripts'));
  assert.ok(assetReasons({ shellJsBytes: -1 }).includes('assets_measured_invalid:shellJsBytes'));
});

test('total bytes are held to the project ceiling or 480000, and the shell is part of the total', () => {
  assert.equal(run([assetClaim(assets({ route: 'activity', measured: measured({ totalJsBytes: 400000 }) }))]).ok, true);
  assert.ok(assetReasons({ totalJsBytes: 400001 }, { route: 'activity' }).includes('assets_total_js_over_ceiling:400000'));
  assert.ok(assetReasons({ totalJsBytes: 440001 }, { route: 'budget' }).includes('assets_total_js_over_ceiling:440000'));
  assert.ok(assetReasons({ totalJsBytes: 480001 }, { route: 'a route with no entry' }).includes('assets_total_js_over_ceiling:480000'));
  assert.ok(assetReasons({ totalJsBytes: 480001 }, { route: undefined }).includes('assets_total_js_over_ceiling:480000'));
  assert.ok(assetReasons({ shellJsBytes: 250000, totalJsBytes: 249999 }).includes('assets_shell_js_exceeds_total'));
});

test('reads: 8 through first content and 15 through scroll, cold and repeat, never swapped', () => {
  const r = (cold, repeat) => ({ reads: { cold, repeat } });
  assert.ok(assetReasons(r({ content: 9, scroll: 15 }, { content: 8, scroll: 15 })).includes('assets_reads_cold_content_over_8'));
  assert.ok(assetReasons(r({ content: 8, scroll: 16 }, { content: 8, scroll: 15 })).includes('assets_reads_cold_scroll_over_15'));
  assert.ok(assetReasons(r({ content: 8, scroll: 15 }, { content: 9, scroll: 15 })).includes('assets_reads_repeat_content_over_8'));
  assert.ok(assetReasons(r({ content: 8, scroll: 15 }, { content: 8, scroll: 16 })).includes('assets_reads_repeat_scroll_over_15'));
  assert.ok(assetReasons(r({ content: 8, scroll: 7 }, { content: 8, scroll: 15 })).includes('assets_reads_cold_scroll_below_content'));
  assert.ok(assetReasons({ reads: undefined }).includes('assets_measured_invalid:reads'));
  assert.ok(assetReasons({ reads: { cold: 8, repeat: 8 } }).includes('assets_measured_invalid:reads.cold.content'));
  assert.ok(assetReasons({ reads: { cold: { content: 1.5, scroll: 15 }, repeat: { content: 8, scroll: 15 } } }).includes('assets_measured_invalid:reads.cold.content'));
});

test('measured values must be finite non-negative numbers, counts whole', () => {
  for (const [k, v] of [['pairs', '20'], ['pairs', 20.5], ['pairs', NaN], ['coldP95', -1], ['repeatP95', null], ['repeatP95', '1000'], ['shellJsBytes', undefined],
    ['totalJsBytes', Infinity], ['scripts', 44.5], ['cssLangBytes', -5], ['reloadJsBytes', '0'], ['reloadJsBytes', undefined]]) {
    assert.ok(assetReasons({ [k]: v }).includes(`assets_measured_invalid:${k}`), `${k}=${v}`);
  }
});

test('a speed pass needs the 100-user old-phone 4G test and 20 valid matched pairs', () => {
  const t = (o) => assetReasons({ test: { users: 100, device: 'old-phone', network: '4g', ...o } });
  assert.ok(t({ users: 10 }).includes('assets_test_not_100_user_old_phone_4g'));
  assert.ok(t({ users: '100' }).includes('assets_test_not_100_user_old_phone_4g'));
  assert.ok(t({ device: 'desktop' }).includes('assets_test_not_100_user_old_phone_4g'));
  assert.ok(t({ network: 'wifi' }).includes('assets_test_not_100_user_old_phone_4g'));
  assert.ok(assetReasons({ test: undefined }).includes('assets_test_not_100_user_old_phone_4g'));
  assert.ok(assetReasons({ pairs: 0 }).includes('assets_sample_below_20_pairs'));
});

test('no input grants extra allowance', () => {
  for (const f of ['routeAllowance', 'allowance', 'ceiling', 'ceilingBytes', 'limits']) {
    const out = reasons(run([assetClaim(assets({ [f]: 999999 }))]));
    assert.ok(out.includes(`assets_allowance_not_accepted:${f}`), f);
  }
  assert.ok(assetReasons({ routeAllowance: 50000, ceilingBytes: 600000, shellJsBytes: 310000 }).includes('assets_shell_js_over_300000'));
  assert.ok(assetReasons({ totalJsBytes: 520000 }, { ceiling: 600000 }).includes('assets_total_js_over_ceiling:480000'));
});

test('an outstanding gap stays unverified under #3182 and never earns a pass', () => {
  const gap = run([assetClaim(assets({ measured: undefined, outstanding: 'old-phone run not done' }))]);
  assert.equal(gap.counts.verified, 0);
  assert.equal(gap.results[0].status, 'unverified');
  assert.deepEqual(gap.gaps.map((g) => g.ref), ['#3182']);
  assert.equal(gap.unverified.length, 1);
  const bad = run([assetClaim(assets({ measured: measured({ pairs: 3 }), outstanding: 'run not finished' }))]);
  assert.equal(bad.counts.verified, 0);
  assert.ok(reasons(bad).includes('assets_sample_below_20_pairs'));
  assert.equal(bad.ok, false);
  assert.equal(run([assetClaim(assets({ measured: undefined }))]).ok, false);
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
  assert.equal(validate({ claims: [claim({ revision: rev })], expected: [fields(claim())] }, e).ok, true);
  writeFileSync(join(d, 'a.tsx'), '2');
  assert.ok(reasons(validate({ claims: [claim({ revision: rev })], expected: [fields(claim())] }, e)).includes('stale_files_changed_since_tested_revision'));
  assert.ok(reasons(validate({ claims: [claim({ revision: 'nope' })] }, e)).includes('stale_files_changed_since_tested_revision'));
});

// ── rework: three false greens the coordinator reproduced, and the gaps behind them ──
const good = () => claim();
const exWaiver = { accepted: true, approvedBy: 'owner', reason: 'ships later', decisionRef: 'D-1', revision: 'abc', scope: fields(claim()) };

test('empty or absent input is rejected, never a pass', () => {
  for (const input of [{}, { claims: [] }, { claims: [good()] }, { expected: [] }, null]) {
    const out = validate(input, env());
    assert.equal(out.ok, false, JSON.stringify(input));
    assert.ok(out.problems.length, JSON.stringify(input));
  }
  assert.ok(validate({}, env()).problems.includes('no_expected_set'));
  assert.ok(validate({ expected: [fields(claim())] }, env()).problems.includes('no_claims'));
});

test('one passed requirement cannot stand in for another on the same module, surface, state and role', () => {
  const out = validate({ claims: [good()], expected: [fields(claim()), fields(claim({ requirement: 'R1' }))] }, env());
  assert.equal(out.ok, false);
  assert.deepEqual(out.results.filter((r) => r.status === 'rejected').map((r) => [r.key[4], r.reasons[0]]), [['R1', 'missing_claim']]);
  assert.equal(validate({ claims: [good()], expected: [fields(claim({ module: 'Billing' }))] }, env()).ok, false);
});

test('a waiver never replaces fresh proof, and covers only the named failed requirement', () => {
  const failed = (o = {}) => claim({ result: 'failed', exception: exWaiver, ...o });
  assert.equal(run([failed()]).ok, true);
  assert.ok(reasons(run([failed()], {}, env({ changed: () => true }))).includes('stale_files_changed_since_tested_revision'));
  assert.equal(run([failed()], {}, env({ changed: () => true })).ok, false);
  assert.equal(run([failed()], {}, env({ fileOk: () => false })).ok, false);
  assert.equal(run([failed({ role: 'Guest', exception: { ...exWaiver, scope: fields(claim({ role: 'Guest' })) } })], { roles: ['Admin'] }).ok, false);
  const redesignFail = claim({ kind: 'redesign', redesign: redesign({ audit: audit({ file: '' }) }), result: 'failed', exception: exWaiver });
  assert.equal(run([redesignFail]).ok, false);
  const p1 = claim({ kind: 'redesign', redesign: redesign({ audit: audit({ findings: [{ impact: 'x', severity: 'P1', status: 'open' }] }) }), result: 'failed', exception: exWaiver });
  assert.ok(reasons(run([p1])).includes('audit_unresolved_P1'));
  assert.equal(run([p1]).ok, false);
});

test('a confirmed regression still blocks a waived claim', () => {
  assert.equal(run([claim({ result: 'failed', exception: exWaiver })], { regressions: [{ route: '/x', confirmed: true }] }).ok, false);
});

test('an entry shaped like the #3552 inventory (fictional data) is checked, state defaulting to default', () => {
  const entry = { module: 'Gadgets', surfaceId: 'gadget-list', parentId: null, type: 'page', role: 'Fictional Role', entryPoint: '/gadgets', requirement: 'R9 coverage', owner: 'nobody', revision: 'r1', status: 'untested' };
  const c = claim({ module: 'Gadgets', surface: 'gadget-list', role: 'Fictional Role', requirement: 'R9 coverage' });
  assert.equal(validate({ expected: [entry], claims: [c] }, env()).ok, true);
  assert.equal(validate({ expected: [entry], claims: [{ ...c, role: 'Other Role' }] }, env()).ok, false);
});

test('a changed UI file that no claim lists is rejected', () => {
  const out = validate({ claims: [good()], expected: [fields(claim())] }, env({ changedFiles: ['a.tsx', 'pages/Other.tsx'] }));
  assert.ok(out.problems.includes('changed_file_unclaimed:pages/Other.tsx'));
  assert.equal(out.ok, false);
});

// ── both workflow entry points, in a throwaway repository: the real branches and files are never touched ──
const here = new URL('.', import.meta.url).pathname;
const UI = 'pmo-portal/pages/Widgets.tsx';
function sandbox() {
  const t = mkdtempSync(join(tmpdir(), 'uxwf-'));
  const repo = join(t, 'repo');
  for (const d of ['repo/scripts', 'repo/pmo-portal/pages', 'bin', 'ev', 'look']) mkdirSync(join(t, d), { recursive: true });
  for (const f of ['accept-work.sh', 'check-ux-evidence.mjs', 'screen-gallery.mjs']) copyFileSync(join(here, f), join(repo, 'scripts', f));
  writeFileSync(join(t, 'bin/gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  writeFileSync(join(t, 'ev/proof.json'), '{"ok":true}');
  const env = { ...process.env, PATH: `${join(t, 'bin')}:${process.env.PATH}`, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', LOOK_PROOF_DIR: join(t, 'look') };
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', env }).trim();
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, UI), 'v1');
  git('add', '.'); git('commit', '-qm', 'base');
  return { t, repo, env, git, base: git('rev-parse', 'HEAD') };
}
const manifest = (sb, over = {}, claimOver = {}) => {
  const c = claim({ module: 'Widgets', surface: 'widget-list', requirement: 'R9', evidence: 'proof.json', revision: sb.base, files: [UI], ...claimOver });
  const file = join(sb.t, 'ev/manifest.json');
  writeFileSync(file, JSON.stringify({ expected: [fields(c)], claims: [c], ...over }));
  return file;
};
const accept = (sb) => spawnSync('bash', ['scripts/accept-work.sh', 'feature'], { cwd: sb.repo, env: sb.env, encoding: 'utf8' });
const untouched = (sb, before, r) => {
  assert.notEqual(r.status, 0);
  assert.equal(sb.git('rev-parse', 'HEAD'), before);
  assert.equal(existsSync(join(sb.repo, '.git/MERGE_HEAD')), false);
};

test('accept-work: a UI change with no manifest line is refused, an unrelated branch still merges', () => {
  const sb = sandbox();
  sb.git('checkout', '-qb', 'feature'); writeFileSync(join(sb.repo, UI), 'v2'); sb.git('commit', '-qam', 'ui\n\nProof: true');
  sb.git('checkout', '-q', 'main');
  const before = sb.git('rev-parse', 'HEAD');
  const r = accept(sb);
  untouched(sb, before, r);
  assert.match(r.stderr, /has no 'UX-Evidence/);
  assert.match(r.stderr, /Widgets\.tsx/);

  const sb2 = sandbox();
  sb2.git('checkout', '-qb', 'feature'); writeFileSync(join(sb2.repo, 'notes.md'), 'x'); sb2.git('add', '.'); sb2.git('commit', '-qm', 'docs\n\nProof: true');
  sb2.git('checkout', '-q', 'main');
  assert.equal(accept(sb2).status, 0);
});

test('accept-work: current manifest merges; stale, unlisted-file and failed manifests refuse and leave main as it was', () => {
  const cases = [
    ['valid', {}, {}, 0, ''],
    ['stale revision', {}, { revision: 'base' }, 1, 'stale_files_changed_since_tested_revision'],
    ['changed UI file not listed', {}, { files: ['other.ts'] }, 1, 'changed_file_unclaimed:' + UI],
    ['failed requirement', {}, { result: 'failed' }, 1, 'requirement_failed'],
  ];
  for (const [name, over, claimOver, rc, text] of cases) {
    const sb = sandbox();
    sb.git('checkout', '-qb', 'feature'); writeFileSync(join(sb.repo, UI), 'v2'); sb.git('commit', '-qam', 'ui');
    const tested = sb.git('rev-parse', 'HEAD');
    const file = manifest(sb, over, { revision: tested, ...claimOver, ...(claimOver.revision === 'base' ? { revision: sb.base } : {}) });
    sb.git('commit', '-q', '--allow-empty', '-m', `evidence\n\nProof: true\nUX-Evidence: ${file}`);
    sb.git('checkout', '-q', 'main');
    // an unrelated change lands on main first: merging must not stale the proof
    writeFileSync(join(sb.repo, 'other.txt'), 'y'); sb.git('add', '.'); sb.git('commit', '-qm', 'unrelated');
    const before = sb.git('rev-parse', 'HEAD');
    const r = accept(sb);
    if (rc === 0) assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    else { untouched(sb, before, r); assert.ok(r.stderr.includes(text), `${name}: ${r.stderr}`); }
  }
});

test('screen-gallery: a redesign folder needs a current manifest', () => {
  const run = (sb) => spawnSync('node', ['scripts/screen-gallery.mjs'], { cwd: sb.repo, env: sb.env, encoding: 'utf8' });
  const folder = (sb, withManifest, over = {}) => {
    const d = join(sb.t, 'look/widgets');
    mkdirSync(d, { recursive: true });
    for (const f of ['reference.png', 'before.png', 'after.png', 'after-390.png', 'promise.md', 'audit.md']) writeFileSync(join(d, f), 'x');
    if (!withManifest) return;
    const c = claim({ module: 'Widgets', surface: 'widget-list', requirement: 'R9', evidence: 'after.png', revision: sb.base, files: [UI], kind: 'redesign',
      redesign: redesign({ before: 'before.png', after: 'after.png', phone: 'after-390.png', audit: audit({ file: 'audit.md' }) }), ...over });
    writeFileSync(join(d, 'evidence.json'), JSON.stringify({ expected: [fields(c)], claims: [c] }));
  };
  let sb = sandbox(); folder(sb, false);
  let r = run(sb);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /lacks evidence\.json/);
  sb = sandbox(); folder(sb, true);
  r = run(sb);
  assert.equal(r.status, 0, r.stderr); assert.ok(existsSync(join(sb.t, 'look/gallery.html')));
  sb = sandbox(); folder(sb, true, { audit: undefined, result: 'passed' });
  writeFileSync(join(sb.repo, UI), 'v2'); sb.git('commit', '-qam', 'changes the screen after it was tested');
  r = run(sb);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /stale_files_changed/); assert.match(r.stderr, /incomplete or stale/);
});

function sharedExample() {
  const binding = { source:'allowedProjects', stored:'projectId', options:'optional', behaviour:'select-one' };
  const source = claim({ kind:'visual', surface:'project picker', requirement:'R3', part:{id:'picker',version:'v1', ...binding} });
  const use = { ...fields(source), surface:'meeting create' };
  return {
    shared: { picker:'v1' }, claims:[source],
    expected:[fields(source),{...use, binding:{...source.part,file:'meeting.tsx'}}],
    scan:{revision:'abc', evidence:'scan.json', rows:[{...use,...source.part,file:'meeting.tsx'}]},
  };
}

test('one shared test plus scanned uses covers the expected set and changed files', () => {
  const x=sharedExample();
  const out=validate(x, env({changedFiles:['meeting.tsx','a.tsx']}));
  assert.equal(out.ok,true);
  assert.equal(out.counts.verified,2);
  assert.equal(out.results[1].via,'scan');
});

test('a picker wired to the wrong value, source, behaviour, role or options cannot inherit proof', () => {
  for (const patch of [{stored:'label'},{source:'allProjects'},{behaviour:'free text'},{role:'Executive'},{options:'required'},{version:'v2'},{file:''},{file:'other.tsx'}]) {
    const x=sharedExample();
    Object.assign(x.scan.rows[0],patch);
    assert.equal(validate(x,env()).ok,false,JSON.stringify(patch));
  }
});

test('missing, duplicate, stale and unproven scan results fail closed', () => {
  for (const change of [
    x=>x.expected[1].design=design,
    x=>x.scan.rows.pop(), x=>x.scan.rows.push({...x.scan.rows[0]}),
    x=>x.shared.picker='v2', x=>x.claims[0].result='failed', x=>x.scan.evidence='',
    x=>delete x.expected[1].binding, x=>x.claims[0].part.stored='label',
    x=>x.claims[0].kind='assets', x=>x.scan.revision='',
  ]) {
    const x=sharedExample(); change(x); assert.equal(validate(x,env()).ok,false,String(change));
  }
  assert.equal(validate(sharedExample(),env({changed:(_,files)=>files.includes('meeting.tsx')})).ok,false);
});

test('development checks budgets without accepting a timing claim', () => {
  const {test: profile,pairs,coldP95,repeatP95,...costs}=measured();
  const development = m => run([assetClaim(assets({stage:'development', measured:m}))]);
  const r=development(costs);
  assert.equal(r.ok,true);
  assert.equal(r.counts.unverified,1);
  assert.equal(r.counts.verified,0);
  assert.equal(development({...costs,totalJsBytes:480001}).ok,false);
  assert.equal(development({...costs,reads:undefined}).ok,false);
  for (const count of [1, pairs - 1]) {
    assert.equal(development({...costs,pairs:count,test:profile,coldP95,repeatP95}).ok,false);
  }
  assert.equal(run([assetClaim(assets({measured:costs}))]).ok,false);
});

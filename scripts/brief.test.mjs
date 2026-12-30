import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build, renderBrief, refusal, reportRoute, KINDS, workerBrief, VERIFY } from './brief.mjs';

const body = (n, last) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).concat(last).join('\n');
const issue = (o = {}) => ({ number: 1, title: 'T', state: 'OPEN', url: 'u', assignees: [], blockers: [],
  labels: [{ name: 'delivery:build' }], body: 'short body\nVERIFY-ONE', ...o });
const count = (s, needle) => s.split(needle).length - 1;
const FORBIDDEN = /test-box|box\/|e2e|git push|prove\.sh|typecheck|with-db-lock|affected-e2e|accept-work/;
const burstBlock = readFileSync(new URL('../docs/burst.md', import.meta.url), 'utf8').split('## Worker brief')[1].split('```')[1].trim().split('\n');

// A fake `gh`: view returns the issue, the blockers call returns pages (gh api --paginate --slurp).
const fakeGh = (issues, { pages = {}, failBlockers = [], failView = [] } = {}) => (args) => {
  const n = Number(args.find((a) => /^\d+$/.test(a)) ?? args.join(' ').match(/issues\/(\d+)\//)?.[1]);
  if (args[0] === 'issue') { if (failView.includes(n)) throw new Error('view failed'); return issues[n]; }
  if (failBlockers.includes(n)) throw new Error('blockers failed');
  return pages[n] ?? [[]];
};

test('a long ticket carries its final verification line exactly once', () => {
  const out = renderBrief([issue({ body: body(40, 'VERIFY-LAST') })]);
  assert.equal(count(out, 'VERIFY-LAST'), 1);
  assert.equal(count(out, 'line 13'), 1);
});
test('a short ticket and several tickets each carry their text once', () => {
  const out = renderBrief([issue(), issue({ number: 2, body: body(20, 'VERIFY-TWO') })]);
  assert.equal(count(out, 'VERIFY-ONE'), 1);
  assert.equal(count(out, 'VERIFY-TWO'), 1);
  assert.match(out, /# Task: 2 tickets/);
});
test('the brief starts with the exact docs/burst.md worker brief', () => {
  const out = renderBrief([issue({ number: 3327 })], { kind: 'nonvisual' });
  const lines = out.split('\n');
  assert.deepEqual(lines.slice(0, burstBlock.length).filter((l, i) => i !== 1), burstBlock.filter((_, i) => i !== 1));
  assert.match(lines[1], /^Task: #3327/);
  assert.equal(workerBrief([issue()]).split('\n')[0], burstBlock[0]);
});
test('no brief tells a worker to push, type check, run a browser or use the box', () => {
  for (const k of [undefined, ...Object.keys(KINDS)]) for (const runtime of [false, true])
    assert.doesNotMatch(renderBrief([issue()], { kind: k, runtime }), FORBIDDEN, `${k} ${runtime}`);
});
test('the coordinator verification is a separate text that holds the heavy runs', () => {
  assert.match(VERIFY, /accept-work\.sh/);
  assert.match(VERIFY, /test-box\.sh/);
  assert.match(VERIFY, /affected-e2e/);
});
test('closed, decision, claimed, blocked and live-worker tickets are refused', () => {
  assert.match(refusal(issue({ state: 'CLOSED' })), /closed/);
  assert.match(refusal(issue({ labels: [{ name: 'delivery:decision' }] })), /owner/);
  assert.match(refusal(issue({ assignees: [{ login: 'a' }] })), /claimed/);
  assert.match(refusal(issue({ blockers: [7] })), /#7/);
  assert.match(refusal(issue({ number: 5 }), { live: [5] }), /live worker/);
  assert.equal(refusal(issue({ number: 5 }), { live: [6] }), '');
  assert.equal(refusal(issue()), '');
});
test('build reads every blocker page and refuses an open blocker on the last page', () => {
  const gh = fakeGh({ 1: issue() }, { pages: { 1: [[{ number: 8, state: 'closed' }], [{ number: 9, state: 'open' }]] } });
  assert.throws(() => build(['1'], {}, gh), /#9/);
});
test('a failed blocker lookup on ticket two gives no partial output', () => {
  const gh = fakeGh({ 1: issue(), 2: issue({ number: 2 }) }, { failBlockers: [2] });
  assert.throws(() => build(['1', '2'], {}, gh), /query failed/);
  assert.throws(() => build(['1', '2'], {}, fakeGh({ 1: issue() }, { failView: [2] })), /query failed/);
});
test('build refuses a live-worker ticket and returns one brief for clean tickets', () => {
  const gh = fakeGh({ 1: issue(), 2: issue({ number: 2, body: 'two' }) });
  assert.throws(() => build(['1', '2'], { live: [2] }, gh), /#2 .*live worker/);
  const out = build(['1', '2'], { kind: 'field' }, gh);
  assert.equal(count(out, '# Task: 2 tickets'), 1);
});
test('each kind states goal, role, scope, retained, tests, skills, evidence and private handover', () => {
  for (const k of Object.keys(KINDS)) {
    const out = renderBrief([issue()], { kind: k });
    for (const h of ['Goal', 'Real role', 'Allowed scope', 'Retained behaviour', 'Tests', 'Skills', 'Evidence', 'Private handover'])
      assert.equal(count(out, `**${h}:**`), 1, `${k} ${h}`);
    assert.doesNotMatch(out, /evidence-check\.md|Runtime assets/);
  }
});
test('screen kinds say minimal means compose the library and require the approved BMad target', () => {
  for (const k of ['field', 'redesign']) {
    const out = renderBrief([issue()], { kind: k });
    assert.match(out, /compose a vendored or shared component/);
    assert.doesNotMatch(out, /no owner reply|restructure/i);
    for (const step of ['bmad-agent-ux-designer', 'owner-approved', 'bmad-agent-dev', 'bmad-review', 'docs/ux/lessons.md'])
      assert.ok(out.includes(step), step);
    assert.ok(!out.includes('bmad-build'), 'names the retired build skill');
    assert.match(out, /removal/i);
  }
  const non = renderBrief([issue()], { kind: 'nonvisual' });
  assert.doesNotMatch(non, /design audit|ReUI|Impeccable/);
});
test('a redesign names live ReUI and five Impeccable dimensions; runtime adds #3526', () => {
  const out = renderBrief([issue()], { kind: 'redesign', runtime: true });
  assert.match(out, /https:\/\/reui\.io\//);
  for (const d of ['accessibility', 'performance', 'theming', 'responsive', 'integrity']) assert.match(out, new RegExp(d));
  assert.match(out, /#3526/);
  assert.doesNotMatch(renderBrief([issue()], { kind: 'redesign' }), /#3526/);
});
test('the coordinator refuses an incomplete report and routes a valid one', () => {
  const ok = 'ticket | cause\nProof: node a.mjs';
  assert.match(reportRoute('no proof here').refuse, /Proof/);
  assert.match(reportRoute('Proof:\nnode a.mjs').refuse, /Proof/);
  assert.match(reportRoute('Proof:   \nUX-Evidence: e.json', { ui: true }).refuse, /Proof/);
  assert.match(reportRoute(ok + '\nUX-Evidence:\nsomething', { ui: true }).refuse, /UX-Evidence/);
  assert.match(reportRoute(ok + '\nUX-Evidence: docs/private/e.json', { ui: true }).next, /check-ux-evidence/);
  assert.match(reportRoute(ok, { ui: true }).refuse, /UX-Evidence/);
  assert.match(reportRoute(ok).next, /accept-work/);
  assert.match(reportRoute(ok, { shared: true }).refuse, /UX-Evidence/);
  const shared = reportRoute(ok + '\nUX-Evidence: e.json', { ui: true, shared: true });
  assert.match(shared.next, /bmad-review/);
  assert.doesNotMatch(shared.next, /no owner reply/);
  assert.match(reportRoute(ok + '\nUX-Evidence: e.json', { ui: true }).next, /bmad-review/);
  assert.equal(shared.waitForOwner, false);
});
test('a proposed removal holds; a benign "no removal" statement does not', () => {
  const ok = 'Proof: node a.mjs\nUX-Evidence: e.json\n';
  for (const t of ['Removes the export button', 'Proposed removal of the filter', 'Dropped the Gantt tab', 'deletes the menu'])
    assert.match(reportRoute(ok + t, { ui: true }).hold, /keep the feature/, t);
  for (const t of ['No features removed', 'Nothing was removed or dropped.', 'No removal; every feature kept', 'Deletes no feature'])
    assert.equal(reportRoute(ok + t, { ui: true }).hold, undefined, t);
});
test('the CLI exits 1 on a refused report, 3 on a hold, 0 on a route', () => {
  const dir = mkdtempSync(join(tmpdir(), 'brief-'));
  const run = (text, ...args) => {
    const f = join(dir, 'r.md'); writeFileSync(f, text);
    return spawnSync('node', [new URL('./brief.mjs', import.meta.url).pathname, '--route', f, ...args], { encoding: 'utf8' });
  };
  assert.equal(run('Proof:\nx').status, 1);
  assert.equal(run('Proof: node a\nRemoves the export button').status, 3);
  assert.equal(run('Proof: node a\nNo features removed').status, 0);
  assert.equal(run('Proof: node a\nUX-Evidence: e.json', '--ui', '--shared').status, 0);
});

test('UI briefs consolidate proof at source and reserve timing for the candidate', () => {
  for (const kind of ['field','redesign']) {
    const out = renderBrief([issue()], {kind,runtime:true});
    for(const term of ['scan every use','one browser journey per role job','one comparison per screen type','release candidate']) assert.ok(out.includes(term),term);
  }
});

test('#3333 a screen report that names a skill as not run goes back', () => {
  const report = (line) => `Proof: npx vitest run a.test.ts\nUX-Evidence: /tmp/e.json\n${line}\n`;
  assert.equal(reportRoute(report('Skills not run: taste, impeccable'), { ui: true }).refuse, 'a required skill was not run');
  assert.equal(reportRoute(report('- **Skill not run:** taste'), { shared: true }).refuse, 'a required skill was not run');
  assert.equal(reportRoute(report('Skills not run: none'), { ui: true }).refuse, undefined);
  assert.equal(reportRoute(report('Skills not run:\nAll tests pass'), { ui: true }).refuse, undefined);
  assert.equal(reportRoute(report('Skills not run: taste')).refuse, undefined);
});

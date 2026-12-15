import assert from 'node:assert/strict';
import test from 'node:test';
import { renderBrief, refusal, reportRoute, KINDS } from './brief.mjs';

const body = (n, last) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).concat(last).join('\n');
const issue = (o = {}) => ({ number: 1, title: 'T', state: 'OPEN', url: 'u', assignees: [], blockers: [],
  labels: [{ name: 'delivery:build' }], body: 'short body\nVERIFY-ONE', ...o });
const count = (s, needle) => s.split(needle).length - 1;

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
test('closed, decision, claimed and blocked tickets are refused', () => {
  assert.match(refusal(issue({ state: 'CLOSED' })), /closed/);
  assert.match(refusal(issue({ labels: [{ name: 'delivery:decision' }] })), /owner/);
  assert.match(refusal(issue({ assignees: [{ login: 'a' }] })), /claimed/);
  assert.match(refusal(issue({ blockers: [7] })), /#7/);
  assert.equal(refusal(issue()), '');
});
test('each kind states goal, role, scope, retained, tests, skills, evidence and private handover', () => {
  for (const k of Object.keys(KINDS)) {
    const out = renderBrief([issue()], { kind: k });
    for (const h of ['Goal', 'Real role', 'Allowed scope', 'Retained behaviour', 'Tests', 'Skills', 'Evidence', 'Private handover'])
      assert.equal(count(out, `**${h}:**`), 1, `${k} ${h}`);
  }
});
test('screen kinds say minimal means compose the library and need no owner reply', () => {
  for (const k of ['field', 'redesign']) {
    const out = renderBrief([issue()], { kind: k });
    assert.match(out, /compose a vendored or shared component/);
    assert.match(out, /no owner reply/i);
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
  assert.match(reportRoute(ok + '\nUX-Evidence: docs/private/e.json', { ui: true }).next, /check-ux-evidence/);
  assert.match(reportRoute(ok, { ui: true }).refuse, /UX-Evidence/);
  assert.match(reportRoute(ok).next, /accept-work/);
  const shared = reportRoute(ok + '\nUX-Evidence: e.json', { ui: true, shared: true, ownerReply: false });
  assert.match(shared.next, /coordinator verification/);
  assert.equal(shared.waitForOwner, false);
  const rm = reportRoute(ok + '\nUX-Evidence: e.json\nRemoves the export button', { ui: true });
  assert.match(rm.hold, /keep the feature/);
});

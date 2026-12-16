#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repo = process.cwd();
const fixturePath = resolve(repo, 'pmo-portal/e2e/UXS-3571-role-handover-fixtures.json');
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
assert.equal(fixture.ticket, 3571, 'fixture must identify ticket 3571');
assert.equal(fixture.dispatchedBaseline, '439e17a52dce056f9b05c4e35ca3452fd9a1f3fb', 'fixture must retain the dispatched origin/dev baseline');
assert.equal(fixture.mergedDevBaseline, 'c15ab7c374c6272b700cd8b768116151e45b700f', 'fixture must retain the actual landed origin/dev squash commit');
assert.deepEqual(Object.keys(fixture.journeys).sort(), ['attendance', 'claimEvidence', 'purchaseApproval']);

const roleBases = {
  engineer: 'Engineer',
  finance_manager: 'Finance',
  procurement_manager: 'Project Manager',
  quantity_surveyor: 'Engineer',
  project_manager: 'Project Manager',
  quality_inspector: 'Engineer',
  finance_officer: 'Finance',
};
const roleSource = readFileSync(resolve(repo, 'pmo-portal/src/auth/builtInRoles.ts'), 'utf8');
const expected = {
  purchaseApproval: { spec: 'UXS-3571-purchase-approval-handover.spec.ts', sender: 'engineer', recipient: 'finance_manager', nextRecipient: 'procurement_manager', rejectedViewer: 'quantity_surveyor' },
  attendance: { spec: 'UXS-3571-attendance-handover.spec.ts', sender: 'engineer', recipient: 'project_manager', rejectedViewer: 'quantity_surveyor' },
  claimEvidence: { spec: 'UXS-3571-claim-evidence-handover.spec.ts', sender: 'quality_inspector', recipient: 'finance_officer', rejectedViewer: 'engineer' },
};
const seenSpecs = new Set();

for (const [journeyName, contract] of Object.entries(expected)) {
  const scenario = fixture.journeys[journeyName];
  assert.ok(scenario, `${journeyName} fixture exists`);
  assert.equal(scenario.spec, contract.spec, `${journeyName} points at its isolated spec`);
  assert.ok(scenario.goal?.trim().length >= 25, `${journeyName} has a plain-language unaided goal`);
  assert.ok(!seenSpecs.has(scenario.spec), `${scenario.spec} is not shared with another scenario`);
  seenSpecs.add(scenario.spec);

  for (const field of ['sender', 'recipient', 'rejectedViewer', ...(contract.nextRecipient ? ['nextRecipient'] : [])]) {
    const role = scenario[field];
    assert.equal(role, contract[field], `${journeyName}.${field} is the exact expected role`);
    assert.ok(role in roleBases, `${journeyName}.${field} exists in the role catalogue`);
    assert.notEqual(role, 'administrator', 'no administrator substitutes for an assigned actor');
    const row = new RegExp(`\\{ key: '${role}', base: '${roleBases[role]}'\\s*,`);
    assert.match(roleSource, row, `${role} keeps its expected access level`);
  }
  assert.notEqual(scenario.sender, scenario.recipient, `${journeyName} has separate sender and recipient roles`);
  assert.ok(![scenario.sender, scenario.recipient, scenario.nextRecipient].includes(scenario.rejectedViewer), `${journeyName} has a separate rejected viewer`);

  const specPath = resolve(repo, 'pmo-portal/e2e', scenario.spec);
  const spec = readFileSync(specPath, 'utf8');
  assert.match(spec, /^\/\/ @e2e-isolation: self-isolated —/u, `${scenario.spec} declares its isolation`);
  assert.match(spec, /UXS-3571-role-handover-fixtures\.json/u, `${scenario.spec} consumes the fictional role fixture`);
  assert.match(spec, /scenario\.sender/u, `${scenario.spec} uses its fixture sender`);
  assert.match(spec, /scenario\.recipient/u, `${scenario.spec} uses its fixture recipient`);
  assert.match(spec, /scenario\.rejectedViewer/u, `${scenario.spec} uses its rejected viewer`);
  assert.doesNotMatch(spec, /admin@acme\.test|administrator@/iu, `${scenario.spec} never substitutes the administrator login`);
}

assert.equal(seenSpecs.size, 3, 'exactly three new isolated role handover specs are referenced');
console.log('3571 role fixtures OK: purchase approval, attendance and claim evidence use exact sender, recipient and rejected-viewer roles.');

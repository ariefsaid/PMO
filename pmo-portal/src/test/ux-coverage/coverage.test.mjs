import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildCoverageReport, classifyEvidence } from './coverage.mjs';
import { componentSourceRevision } from './componentRevision.mjs';

const roles = ['Admin', 'Project Manager', 'Engineer'];
const revision = 'r7';
const build = 'build-7';

const surface = (id, overrides = {}) => ({
  id,
  module: 'Projects',
  type: 'page',
  purpose: `Use ${id}`,
  roles,
  entryPoint: '/projects',
  requirement: 'R9 coverage',
  owner: 'UX baseline owner',
  revision,
  parentId: null,
  consumers: [{ id: `${id}-consumer`, route: '/projects' }],
  ...overrides,
});

const evidence = (surfaceId, role, consumerId, overrides = {}) => ({
  build,
  role,
  surfaceId,
  consumerId,
  revision,
  file: `private/${role}-${surfaceId}.json`,
  checksRun: ['open from the role menu', 'complete the named task'],
  observedResults: ['The expected view opened and the next action was visible.'],
  result: 'passed',
  ...overrides,
});

const fixture = () => {
  const projectList = surface('projects-list', {
    consumers: [{ id: 'project-list', route: '/projects', sharedProofId: 'record-picker-v1' }],
  });
  const projectDetail = surface('project-detail', {
    entryPoint: 'Projects → open a row',
    consumers: [{ id: 'project-detail', route: '/projects/:projectId' }],
  });
  const adminSettings = surface('admin-settings', {
    module: 'Administration',
    roles: ['Admin'],
    entryPoint: 'Administration → Users',
  });
  const adminUsersTab = surface('admin-users-tab', {
    module: 'Administration',
    type: 'tab',
    roles: ['Admin'],
    parentId: 'admin-settings',
    entryPoint: 'Administration → Users → Roles tab',
  });
  const roleOnlyForm = surface('role-only-nested-form', {
    module: 'Administration',
    type: 'form',
    roles: ['Admin'],
    parentId: 'admin-users-tab',
    entryPoint: 'Administration → Users → Roles tab → Invite user',
  });
  const fixtureTab = surface('fixture-tab', {
    type: 'tab',
    roles: ['Admin', 'Project Manager'],
    parentId: 'project-detail',
    entryPoint: 'Projects → open a row → fixture tab',
  });
  const missingPanel = surface('missing-panel', {
    type: 'panel',
    roles: ['Admin', 'Project Manager'],
    parentId: 'fixture-tab',
    entryPoint: 'Projects → open a row → fixture tab → missing panel',
  });
  const missingNestedAction = surface('missing-nested-action', {
    type: 'action',
    roles: ['Admin', 'Project Manager'],
    parentId: 'missing-panel',
    entryPoint: 'Projects → open a row → fixture tab → missing panel → nested action',
  });
  const sharedPicker = surface('shared-record-picker', {
    type: 'control',
    module: 'Shared controls',
    roles: ['Admin', 'Project Manager'],
    entryPoint: 'Generated forms',
    consumers: [
      { id: 'project-form-picker', route: '/projects/new', sharedProofId: 'record-picker-v1' },
      { id: 'meeting-form-picker', route: '/meetings/new', sharedProofId: 'record-picker-v1' },
    ],
  });

  return {
    build,
    revision,
    roles,
    routes: [
      { path: '/projects', kind: 'page', surfaceId: 'projects-list' },
      { path: '/project-list', kind: 'alias', surfaceId: 'projects-list' },
      { path: '/projects-old', kind: 'alias', surfaceId: 'projects-list' },
      { path: '/legacy-projects', kind: 'redirect', target: '/projects' },
      { path: '/projects/:projectId', kind: 'page', surfaceId: 'project-detail' },
    ],
    surfaces: [projectList, projectDetail, adminSettings, adminUsersTab, roleOnlyForm, fixtureTab, missingPanel, missingNestedAction, sharedPicker],
    evidence: [
      evidence('projects-list', 'Admin', 'project-list'),
      evidence('projects-list', 'Project Manager', 'project-list'),
      evidence('shared-record-picker', 'Admin', 'project-form-picker', {
        sharedProofId: 'record-picker-v1',
        consumerContextResult: 'passed',
      }),
      evidence('shared-record-picker', 'Admin', 'meeting-form-picker', {
        sharedProofId: 'record-picker-v1',
        consumerContextResult: 'missing',
      }),
    ],
    exceptions: [],
  };
};

test('evidence from another role stays untested', () => {
  const data = fixture();
  const projectList = data.surfaces.find(({ id }) => id === 'projects-list');
  const consumer = projectList.consumers[0];
  const proof = data.evidence.find(({ surfaceId }) => surfaceId === 'projects-list');

  assert.deepEqual(classifyEvidence({ build, surface: projectList, role: 'Engineer', consumer, evidence: proof }), {
    status: 'untested',
    reason: 'wrong_role',
  });
});

test('a missing nested action remains untested and keeps every parent open', () => {
  const report = buildCoverageReport(fixture());
  const child = report.entries.find(({ surfaceId, role }) => surfaceId === 'missing-nested-action' && role === 'Admin');

  assert.equal(child.status, 'untested');
  assert.deepEqual(child.unknownFields, []);
  assert.ok(report.openSurfaceIds.includes('missing-nested-action'));
  assert.ok(report.openSurfaceIds.includes('missing-panel'));
  assert.ok(report.openSurfaceIds.includes('fixture-tab'));
  assert.ok(report.openSurfaceIds.includes('project-detail'));
});

test('a fixture tab is visible as untested without collapsing its parent', () => {
  const report = buildCoverageReport(fixture());
  const tab = report.entries.find(({ surfaceId, role }) => surfaceId === 'fixture-tab' && role === 'Admin');

  assert.equal(tab.status, 'untested');
  assert.equal(tab.parentId, 'project-detail');
  assert.ok(report.openSurfaceIds.includes('project-detail'));
});

test('a missing panel is untested and leaves its tab and page open', () => {
  const report = buildCoverageReport(fixture());
  const panel = report.entries.find(({ surfaceId, role }) => surfaceId === 'missing-panel' && role === 'Admin');

  assert.equal(panel.status, 'untested');
  assert.ok(report.openSurfaceIds.includes('fixture-tab'));
  assert.ok(report.openSurfaceIds.includes('project-detail'));
});

test('redirects are excluded and route aliases do not multiply unique role surfaces', () => {
  const report = buildCoverageReport(fixture());
  const projectManagerEntries = report.entries.filter(({ surfaceId, role }) => surfaceId === 'projects-list' && role === 'Project Manager');

  assert.equal(projectManagerEntries.length, 1);
  assert.equal(report.routeAudit.find(({ path }) => path === '/legacy-projects').classification, 'redirect');
  assert.equal(report.routeAudit.filter(({ surfaceId, kind }) => surfaceId === 'projects-list' && kind === 'alias').length, 2);
  assert.equal(report.summary.eligible, report.entries.length);
  assert.equal(report.summary.verified + report.summary.failed + report.summary.untested + report.summary.excepted, report.summary.eligible);
});

test('the role-only nested form is counted once for its applicable role', () => {
  const report = buildCoverageReport(fixture());
  const formEntries = report.entries.filter(({ surfaceId }) => surfaceId === 'role-only-nested-form');

  assert.deepEqual(formEntries.map(({ role }) => role), ['Admin']);
});

test('a changed revision invalidates earlier proof', () => {
  const data = fixture();
  const projectList = data.surfaces.find(({ id }) => id === 'projects-list');
  projectList.revision = 'r8';
  const proof = data.evidence.find(({ surfaceId, role }) => surfaceId === 'projects-list' && role === 'Admin');
  const consumer = projectList.consumers[0];

  assert.deepEqual(classifyEvidence({ build, surface: projectList, role: 'Admin', consumer, evidence: proof }), {
    status: 'untested',
    reason: 'obsolete_revision',
  });
});

test('a changed lazy page component invalidates proof independently of route preload source', () => {
  const routePreloadSource = "import('./pages/Procurement')";
  const originalLazyComponentSource = 'export const ProcurementPage = () => <main>Purchase list</main>;';
  const changedLazyComponentSource = 'export const ProcurementPage = () => <main>Purchase queue</main>;';
  const originalRevision = componentSourceRevision(originalLazyComponentSource);
  const changedRevision = componentSourceRevision(changedLazyComponentSource);
  const procurement = surface('procurement-list', { revision: changedRevision });
  const consumer = { ...procurement.consumers[0], revision: changedRevision };

  assert.equal(routePreloadSource, "import('./pages/Procurement')");
  assert.notEqual(originalRevision, changedRevision);
  assert.deepEqual(classifyEvidence({
    build,
    surface: procurement,
    role: 'Admin',
    consumer,
    evidence: evidence('procurement-list', 'Admin', 'procurement-list-consumer', { revision: originalRevision }),
  }), { status: 'untested', reason: 'obsolete_revision' });
});

test('shared proof requires a result in every consumer context', () => {
  const report = buildCoverageReport(fixture());
  const sharedEntry = report.entries.find(({ surfaceId, role }) => surfaceId === 'shared-record-picker' && role === 'Admin');

  assert.equal(sharedEntry.status, 'untested');
  assert.deepEqual(sharedEntry.consumers.map(({ consumerId, status, reason }) => [consumerId, status, reason]), [
    ['project-form-picker', 'verified', null],
    ['meeting-form-picker', 'untested', 'missing_consumer_context'],
  ]);
  assert.deepEqual(sharedEntry.sharedProofIds, ['record-picker-v1']);
});

test('empty result evidence cannot count as verified and current failures remain failed', () => {
  const data = fixture();
  const projectList = data.surfaces.find(({ id }) => id === 'projects-list');
  const consumer = projectList.consumers[0];
  const proof = evidence('projects-list', 'Admin', 'project-list', {
    observedResults: [],
    sharedProofId: 'record-picker-v1',
    consumerContextResult: 'passed',
  });

  assert.deepEqual(classifyEvidence({ build, surface: projectList, role: 'Admin', consumer, evidence: proof }), {
    status: 'untested',
    reason: 'missing_results',
  });
  assert.deepEqual(classifyEvidence({
    build,
    surface: projectList,
    role: 'Admin',
    consumer,
    evidence: evidence('projects-list', 'Admin', 'project-list', {
      result: 'failed',
      sharedProofId: 'record-picker-v1',
      consumerContextResult: 'passed',
    }),
  }), { status: 'failed', reason: 'observed_failure' });
});

test('unknown evidence fields stay visible and prevent a verified status', () => {
  const data = fixture();
  const projectList = data.surfaces.find(({ id }) => id === 'projects-list');
  projectList.owner = 'unknown';
  const report = buildCoverageReport(data);
  const entry = report.entries.find(({ surfaceId, role }) => surfaceId === 'projects-list' && role === 'Admin');

  assert.equal(entry.status, 'untested');
  assert.ok(entry.unknownFields.includes('owner'));
});

test('an explicitly accepted current exception counts separately and reconciles', () => {
  const exceptionSurface = surface('accepted-exception', { roles: ['Admin'], consumers: [{ id: 'accepted-consumer', route: '/projects/new' }] });
  const report = buildCoverageReport({
    build,
    roles: ['Admin'],
    surfaces: [exceptionSurface],
    exceptions: [{
      surfaceId: 'accepted-exception',
      consumerId: 'accepted-consumer',
      role: 'Admin',
      revision,
      accepted: true,
      owner: 'UX baseline owner',
      approvedBy: 'Product owner',
      reason: 'Documented synthetic exception for a fixture case.',
      decisionRef: 'owner-decision-1',
    }],
  });

  assert.equal(report.entries[0].status, 'excepted');
  assert.deepEqual(report.summary, { eligible: 1, verified: 0, failed: 0, untested: 0, excepted: 1 });
});

const inventoryScript = fileURLToPath(new URL('./inventory.mjs', import.meta.url));
const runInventory = (...args) => spawnSync(process.execPath, [inventoryScript, ...args], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});

test('the inventory lists the signed-in routes from the current route table', () => {
  const run = runInventory();
  assert.equal(run.status, 0, run.stderr);
  const { routes } = JSON.parse(run.stdout);
  const signedIn = routes.filter(({ source }) => source === 'authenticated-route-table');
  const projects = signedIn.find(({ path }) => path === '/projects');

  assert.ok(projects, 'the signed-in /projects route is listed');
  assert.equal(projects.sourceFile, 'pmo-portal/appRoutes.tsx');
  assert.equal(projects.componentFile, 'pmo-portal/pages/Projects.tsx');
  assert.equal(projects.status, 'untested');
  assert.equal(signedIn.find(({ path }) => path === '/reports').routeKind, 'redirect');
  assert.deepEqual(
    signedIn.filter(({ routeKind, componentFile }) => routeKind !== 'redirect' && !componentFile.startsWith('pmo-portal/')).map(({ path }) => path),
    [],
    'every signed-in page resolves to its own source file',
  );
  assert.equal(routes.find(({ path }) => path === '/login').sourceFile, 'pmo-portal/App.tsx');
});

for (const [name, source] of [
  ['has moved out of the file', 'export const somethingElse = [];'],
  ['is empty', 'export const appRouteConfig = [];'],
]) {
  test(`the inventory fails when the signed-in route table ${name}`, (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'ux-coverage-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const routeTable = join(directory, 'appRoutes.tsx');
    writeFileSync(routeTable, source);

    const run = runInventory('--route-table', routeTable);

    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /No signed-in route found/);
    assert.equal(run.stdout, '');
  });
}

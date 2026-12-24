// @e2e-isolation: self-isolated — owns its Project Manager login, its project and a budget version; removes them in finally.
import { test, expect, type Page, type Request } from '@playwright/test';
import { dropProject, need, ok, runId, serviceClient } from './support/jobFixtures';
import { managedProject } from './support/managedProject';
import { roleJobUser } from './support/roleJobUser';
import { ORG_ID } from './support/jobFixtures';

/**
 * #3742 — a Project Manager's Contract and Budget tabs start the money-scope read with the project row.
 *
 * The journey holds ONLY the project row's response, opens each tab by address, and requires the money-scope read
 * (`actor_money_projects`) to start while the row is still held. Releasing the row then shows the same contract
 * figure as before. The assertion is the start order and the figure, never the mechanism.
 */
test.use({ serviceWorkers: 'block' });
test.setTimeout(180_000);

const CONTRACT_VALUE = 654_321;

const isScopeRead = (request: Request) => request.url().includes('/rest/v1/rpc/actor_money_projects');

async function openHoldingTheProjectRow(page: Page, projectId: string, path: string) {
  let release!: () => void;
  const held = new Promise<void>((done) => { release = done; });
  let rowHeld = false;
  let released = false;
  let scopeBeforeRelease = false;
  await page.route((url) => url.pathname.endsWith('/rest/v1/projects') && url.searchParams.get('id') === `eq.${projectId}`, async (route) => {
    rowHeld = true;
    await held;
    await route.continue();
  });
  page.on('request', (request) => { if (isScopeRead(request) && !released) scopeBeforeRelease = true; });
  await page.goto(path);
  await expect.poll(() => rowHeld, { timeout: 20_000 }).toBe(true);
  // Give the scope read the time a late start would need; it has already started if it starts with the row.
  await expect.poll(() => scopeBeforeRelease, { timeout: 5_000 }).toBe(true);
  released = true;
  release();
  return scopeBeforeRelease;
}

test('AC-3742 a Project Manager opens Contract and Budget and the money scope starts before the project row returns', async ({ page }) => {
  const svc = serviceClient('#3742 manager reads');
  const run = runId('c3742');
  const manager = await roleJobUser(svc, 'project_manager', run);
  let projectId = '';
  try {
    projectId = need('project', await svc.from('projects').insert(managedProject(manager.id, {
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', contract_value: CONTRACT_VALUE,
      tax_treatment: 'exclusive', tax_amount: 0,
    })).select('id').single()).id;
    ok('budget version', await svc.from('budget_versions').insert({ org_id: ORG_ID, project_id: projectId, version_number: 1, status: 'Draft' }));

    await manager.signIn(page);

    // Contract: the scope read starts while the project row is held, and the contract figure then shows.
    expect(await openHoldingTheProjectRow(page, projectId, `/projects/${projectId}/contract`)).toBe(true);
    await expect(page.getByText(/654[.,]321/).first()).toBeVisible({ timeout: 30_000 });

    // Budget: the same start order, and the tab shows its version.
    await page.unroute(/.*/);
    const budgetPage = await page.context().newPage();
    expect(await openHoldingTheProjectRow(budgetPage, projectId, `/projects/${projectId}/budget`)).toBe(true);
    await expect(budgetPage.getByRole('tab', { name: /budget/i })).toBeVisible({ timeout: 30_000 });
    await expect(budgetPage.getByText(/version 1|v1/i).first()).toBeVisible({ timeout: 30_000 });
  } finally {
    if (projectId) {
      await svc.from('budget_versions').delete().eq('project_id', projectId);
      await dropProject(svc, projectId, []);
    }
    await manager.cleanup();
  }
});

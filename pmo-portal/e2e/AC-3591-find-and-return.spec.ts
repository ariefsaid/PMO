// @e2e-isolation: self-isolated — two disposable organisations, a Project Manager login in each, one project and one work order in each; both organisations and their users are removed in finally.
/**
 * AC-3591-002 — goal: a Project Manager finds a work order by ordinary words from another module's
 * screen, opens it, inspects its project, and comes back twice: focus returns to the link used and
 * the list keeps its search. A work order in another organisation never appears.
 */
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';

test.setTimeout(300_000);
const STEP = { timeout: 15_000 };

test('AC-3591-002 a project manager finds a work order from command search, inspects its project and returns', async ({ page }) => {
  const svc = serviceClient('AC-3591-002');
  const run = runId('hv3591');
  const orgs: string[] = [];
  const logins: { remove: () => Promise<void> }[] = [];
  const makeOrg = async (name: string) => {
    const org = need('organisation', await svc.from('organizations').insert({
      name: `${run} ${name}`, default_currency: 'USD', built_in_roles_enabled: true,
    }).select('id').single());
    orgs.push(org.id);
    return org.id as string;
  };
  const workOrder = async (orgId: string, managerId: string, projectName: string, title: string, number: string) => {
    const projectId = need('project', await svc.from('projects').insert({
      org_id: orgId, name: projectName, status: 'Ongoing Project', currency: 'USD', project_manager_id: managerId,
    }).select('id').single()).id as string;
    const id = randomUUID();
    ok('work order', await svc.from('work_orders').insert({
      id, org_id: orgId, project_id: projectId, title, wo_number: number, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }));
    return { id, projectId };
  };

  try {
    const ownOrg = await makeOrg('Kemang builders');
    const otherOrg = await makeOrg('Harbour builders');
    const pm = await createJobRoleUser(svc, ownOrg, 'project_manager');
    const stranger = await createJobRoleUser(svc, otherOrg, 'project_manager');
    logins.push(pm, stranger);
    const projectName = `${run} Kemang Office Tower`;
    const own = await workOrder(ownOrg, pm.id, projectName, `${run} Basement slab pour`, `WO-${run}-1`);
    await workOrder(otherOrg, stranger.id, `${run} Harbour Depot`, `${run} Basement slab hidden`, `WO-${run}-9`);

    // 1. The PM works in Projects with a search typed, then searches for the work order from there.
    await pm.signIn(page);
    await page.goto(`/projects?q=${encodeURIComponent(run)}`);
    await expect(page.getByText(projectName).first()).toBeVisible(STEP);
    await page.keyboard.press('Control+k');
    const commandSearch = page.getByRole('combobox');
    await commandSearch.fill('basement slab');
    const result = page.getByRole('option', { name: new RegExp(`${run} Basement slab pour`) });
    await expect(result).toBeVisible(STEP);
    // The row names its project and number, so two similar titles stay apart.
    await expect(result).toContainText(projectName);
    await expect(result).toContainText(`WO-${run}-1`);
    // A work order of another organisation never appears, by title or by number.
    await expect(page.getByRole('option', { name: /Basement slab hidden/ })).toHaveCount(0);
    await commandSearch.fill(`WO-${run}-9`);
    // The search has settled: either the empty message or the Ask AI fallback shows.
    await expect(page.getByText(/No results for/).or(page.getByRole('option', { name: /Ask AI/i })).first()).toBeVisible(STEP);
    await expect(page.getByRole('option', { name: /Basement slab hidden/ })).toHaveCount(0);

    // 2. The exact number finds it first; choosing it lands on the work order's own page.
    await commandSearch.fill(`WO-${run}-1`);
    await expect(result).toBeVisible(STEP);
    await result.click();
    await expect(page).toHaveURL((url) => url.pathname === `/work-orders/${own.id}`, STEP);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`WO-${run}-1`, STEP);

    // 3. The PM inspects the related project and comes back: focus is on the link they used.
    const projectLink = page.getByTestId('record-header').getByRole('link', { name: projectName });
    await projectLink.click(STEP);
    await expect(page).toHaveURL((url) => url.pathname === `/projects/${own.projectId}`, STEP);
    await page.goBack();
    await expect(page).toHaveURL((url) => url.pathname === `/work-orders/${own.id}`, STEP);
    await expect(page.getByTestId('record-header').getByRole('link', { name: projectName })).toBeFocused(STEP);

    // 4. Back again: the Projects list still holds the search the PM typed.
    await page.goBack();
    await expect(page).toHaveURL((url) => url.pathname === '/projects' && url.searchParams.get('q') === run, STEP);
    await expect(page.getByText(projectName).first()).toBeVisible(STEP);
  } finally {
    for (const login of logins) await login.remove();
    for (const org of orgs) removeJobOrganization(org);
  }
});

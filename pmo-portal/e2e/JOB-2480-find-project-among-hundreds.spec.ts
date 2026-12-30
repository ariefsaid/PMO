// @e2e-isolation: self-isolated — owns a disposable organisation, its Project Manager login and 350 projects; removes them all in finally.
/**
 * JOB-2480 — a Project Manager whose firm runs hundreds of projects finds one by name, first in the Projects list and
 * then in the project picker of a new meeting. The project sorts last in both, so neither shows it before the search:
 * a list or a picker that stops at its first rows cannot pass. The organisation is its own because hundreds of extra
 * projects in the seed organisation would push other journeys' projects off the first page.
 */
import { expect, test } from '@playwright/test';
import { ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

const PROJECTS = 350;

test('JOB-2480 a Project Manager finds a project by name from the list and from a picker among hundreds of projects', async ({ page }) => {
  const db = serviceClient('JOB-2480');
  const orgId = crypto.randomUUID();
  const tag = runId('large-org');
  // The list falls back to id order and the picker sorts by name.
  const wanted = { id: `ffffffff${crypto.randomUUID().slice(8)}`, name: `Zeta river bridge ${tag}` };
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true }));
    manager = await createJobRoleUser(db, orgId, 'project_manager');
    const managerId = manager.id;
    const others = Array.from({ length: PROJECTS - 1 }, (_, i) => ({ id: crypto.randomUUID(), name: `Large organisation site ${String(i + 1).padStart(3, '0')}` }));
    ok('projects', await db.from('projects').insert([...others, wanted].map((project) => ({
      ...project, org_id: orgId, status: 'Ongoing Project', currency: 'IDR', project_manager_id: managerId,
    }))));

    await manager.signIn(page);

    // From the list: every project is counted, the wanted one is past the first page, and its name finds it.
    await page.goto('/projects');
    const count = page.getByTestId('list-page-count');
    await expect(count).toHaveText(`${PROJECTS} projects`, { timeout: 30_000 });
    const table = page.getByTestId('projects-table-container');
    await expect(table.getByRole('link', { name: /^Large organisation site \d{3}$/ }).first()).toBeVisible();
    const row = table.getByRole('link', { name: wanted.name, exact: true });
    await expect(row).toHaveCount(0);
    await page.getByRole('searchbox', { name: 'Search projects' }).fill(wanted.name);
    await expect(count).toHaveText(`1 of ${PROJECTS} projects`);
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/projects/${wanted.id}$`), { timeout: 15_000 });
    await expect(page.getByTestId('record-header')).toContainText(wanted.name);

    // From a picker: the first page does not hold it, and its name finds it.
    await page.goto('/meetings/new');
    const picker = page.getByRole('combobox', { name: /^Project/ });
    await picker.click();
    const options = page.getByRole('listbox').getByRole('option');
    await expect(options.first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Show more projects' })).toBeVisible();
    const option = options.filter({ hasText: wanted.name });
    await expect(option).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Search projects', exact: true }).fill(wanted.name);
    await expect(option).toHaveCount(1, { timeout: 20_000 });
    await option.click();
    await expect(picker).toContainText(wanted.name);
  } finally {
    try { removeJobOrganization(orgId); } finally { if (manager) await manager.remove(); }
  }
});

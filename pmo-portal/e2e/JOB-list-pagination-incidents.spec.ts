// @e2e-isolation: self-isolated — owns its organisation, project manager, issue type and 51 issues.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

test('a project manager filters, pages and opens an issue', async ({ page }) => {
  const db = serviceClient('incident-list-pagination');
  const org = need('organisation', await db.from('organizations').insert({ name: `Issue pagination ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single());
  const manager = await createJobRoleUser(db, org.id, 'project_manager');
  try {
    const type = need('issue type', await db.from('incident_types').insert({ org_id: org.id, label: 'Journey issue' }).select('id').single());
    const issues = need('issues', await db.from('incident_reports').insert(Array.from({ length: 51 }, (_, i) => ({
      org_id: org.id, type_id: type.id, type: 'Journey issue', severity: 'Low', status: 'Open', reported_by: manager.id,
      location: `Journey location ${String(i).padStart(2, '0')}`,
      incident_date: new Date(Date.UTC(2026, 0, 51 - i)).toISOString().slice(0, 10),
    }))).select('id,location'));
    const first = issues.find((issue) => issue.location === 'Journey location 00');
    if (!first) throw new Error('The first fixture issue was not returned');
    await manager.signIn(page);
    await page.goto('/incidents');
    await page.getByRole('searchbox', { name: 'Search incidents' }).fill('Journey');
    await expect(page.getByRole('row').filter({ hasText: 'Journey location 00' })).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Journey location 50' })).toBeVisible();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('row').filter({ hasText: 'Journey location 00' }).getByRole('link', { name: /open journey issue/i }).click();
    await expect(page).toHaveURL(new RegExp(`/incidents/${first.id}$`));
  } finally {
    removeJobOrganization(org.id);
    await manager.remove();
  }
});

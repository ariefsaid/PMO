// @e2e-isolation: self-isolated — owns its organisation, project manager and 51 meetings.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

test('a project manager filters, pages and opens a meeting', async ({ page }) => {
  const db = serviceClient('meeting-list-pagination');
  const org = need('organisation', await db.from('organizations').insert({ name: `Meeting pagination ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single());
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    manager = await createJobRoleUser(db, org.id, 'project_manager');
    const managerId = manager.id;
    const meetings = need('meetings', await db.from('meetings').insert(Array.from({ length: 51 }, (_, i) => ({
      org_id: org.id, title: `Journey meeting ${String(i).padStart(2, '0')}`,
      occurred_at: new Date(Date.UTC(2026, 0, 1, 0, 0, 50 - i)).toISOString(), created_by_id: managerId,
    }))).select('id,title'));
    const first = meetings.find((meeting) => meeting.title === 'Journey meeting 00');
    if (!first) throw new Error('The first fixture meeting was not returned');
    await manager.signIn(page);
    await page.goto('/meetings');
    await page.getByRole('searchbox', { name: 'Search meetings' }).fill('Journey');
    await expect(page).toHaveURL(/[?&]q=Journey(?:&|$)/);
    await expect(page.getByTestId('list-page-count')).toContainText('51 of 51');
    await expect(page.getByRole('link', { name: 'Open Journey meeting 00' })).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('link', { name: 'Open Journey meeting 50' })).toBeVisible();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('link', { name: 'Open Journey meeting 00' }).click();
    await expect(page).toHaveURL(new RegExp(`/meetings/${first.id}$`));
  } finally {
    try { removeJobOrganization(org.id); } finally { if (manager) await manager.remove(); }
  }
});

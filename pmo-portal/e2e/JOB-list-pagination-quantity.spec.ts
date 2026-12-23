// @e2e-isolation: self-isolated — owns its organisation, project manager, project, work order and requests.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { chooseStatus } from './support/statusFilter';

test.setTimeout(120_000);

test('a project manager filters, pages and opens a quantity change request', async ({ page }) => {
  const db = serviceClient('quantity-list-pagination');
  const org = need('organisation', await db.from('organizations').insert({ name: `Quantity pagination ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single());
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    manager = await createJobRoleUser(db, org.id, 'project_manager');
    const managerId = manager.id;
    const project = need('project', await db.from('projects').insert({ org_id: org.id, name: 'Journey project', status: 'Ongoing Project', project_manager_id: managerId }).select('id').single());
    const workOrder = need('work order', await db.from('work_orders').insert({ org_id: org.id, project_id: project.id, title: 'Journey work order', status: 'Issued', order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0 }).select('id').single());
    const requests = need('requests', await db.from('quantity_change_requests').insert(Array.from({ length: 51 }, (_, i) => ({
      org_id: org.id, project_id: project.id, work_order_id: workOrder.id, author_id: managerId, editor_ids: [managerId], status: 'draft',
      note: `Journey request ${String(i).padStart(2, '0')}`, created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, 50 - i)).toISOString(),
    }))).select('id,note'));
    const first = requests.find((request) => request.note === 'Journey request 00');
    const last = requests.find((request) => request.note === 'Journey request 50');
    if (!first || !last) throw new Error('The fixture requests were not returned');
    await manager.signIn(page);
    await page.goto(`/quantity-changes?project=${project.id}`);
    await chooseStatus(page, /^Draft/i);
    await expect(page.locator(`a[href="/quantity-changes/${first.id}"]`)).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.locator(`a[href="/quantity-changes/${last.id}"]`)).toBeVisible();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.locator(`a[href="/quantity-changes/${first.id}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/quantity-changes/${first.id}$`));
  } finally {
    try { removeJobOrganization(org.id); } finally { if (manager) await manager.remove(); }
  }
});

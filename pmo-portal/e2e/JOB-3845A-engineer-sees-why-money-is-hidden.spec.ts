// @e2e-isolation: self-isolated — owns its project and one issued work order; reads the seeded Engineer and Project Manager and deletes only its own rows in finally.
/**
 * JOB-3845A — an Engineer opens a work order to read its cost and its site engineer.
 * Goal oracle: the page says the role does not see the money, offers no Retry for it, and shows the site engineer as a
 * name to read together with who may change it.
 */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { cleanupAll, ok, PM_ID, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(120_000);

test('JOB-3845A an Engineer reads why the cost is hidden and who names the site engineer', async ({ page }) => {
  const svc = serviceClient('JOB-3845A');
  let projectId = '';
  let workOrderId = '';
  try {
    const fx = await projectWithWorkOrders(svc, runId('JOB3845A'), ['Piling']);
    projectId = fx.projectId;
    workOrderId = fx.workOrders[0].id;
    ok('site engineer', await svc.from('work_orders').update({ responsible_person_id: PM_ID }).eq('id', workOrderId));

    await signIn(page, 'engineer@acme.test');
    await page.goto(`/work-orders/${workOrderId}`);

    // The site engineer is a name to read: no picker, and the line says which roles change it.
    const person = page.getByRole('region', { name: 'Responsible person' });
    await expect(person.getByText('Only Admin, Executive, Project Manager and Finance name the site engineer.', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(person.getByRole('combobox')).toHaveCount(0);

    // The money: a reason, not a failure. Asking again would not help, so nothing offers it.
    await openWorkOrderArea(page, 'cost');
    const cost = page.getByTestId('wo-area-cost');
    await expect(cost.getByText('Cost and plan are hidden for your role. Ask an administrator for access.')).toBeVisible({ timeout: 30_000 });
    await expect(cost.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  } finally {
    await cleanupAll(svc, [['work_orders', 'id', [workOrderId].filter(Boolean)], ['projects', 'id', [projectId].filter(Boolean)]]);
  }
});

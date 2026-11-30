// @e2e-isolation: self-isolated — a throwaway organisation of its own (project, two work orders, site location, item, stock, requests, the people of each role); the whole organisation is removed in finally.
// Scope 3.5.29-3.5.32 on screen as the job roles. The material coordinator reserves stock of an item at the site location for work order A and reads "free + reserved"
// with the holding work order one tap away. A's own request takes its reservation first. B asks for more than is free, so it borrows A's reservation: marked
// borrowing, and it goes to the borrowing approver.
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { runId, serviceClient } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { scopeOrg } from './support/scopeOrg';
import { clientFor, orgProject, receive, stockItem, warehouse } from './support/scopeStock';

test.setTimeout(240_000);

test('JOB-SC-3.5.29 the material coordinator reserves stock for a work order; free + reserved shows, the holder is one tap away, A uses its own reservation first and B borrows', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.5.29');
  const run = runId('sc3529');
  const org = await scopeOrg(svc, run);
  try {
    const admin = await org.user('administrator');
    const coordinator = await org.user('material_coordinator');
    const requesterA = await org.user('site_supervisor', 'req-a');
    const requesterB = await org.user('site_supervisor', 'req-b');
    const engineer = await org.user('engineer');
    const adminDb = await clientFor(admin);
    const fx = await orgProject(svc, org.id, run, ['A', 'B']);
    const [woA, woB] = fx.workOrders;
    const site = await warehouse(svc, org.id, `S${run.slice(-5)}`, 'site', fx.projectId);
    const item = await stockItem(svc, org.id, `ITM${run.slice(-6)}`);
    await receive(adminDb, site.id, item.id, '100');
    // The Administrator names the coordinator keeper of the site location (reserving there needs a keeper or a master-data role).
    const keeper = await adminDb.rpc('set_stock_warehouse_keeper', { p_warehouse_id: site.id, p_user_id: coordinator.id, p_assigned: true });
    if (keeper.error) throw new Error('keeper: ' + keeper.error.message);
    // What an Administrator sets: the engineer decides requests; borrowing another work order's reservation needs a Project Manager.
    const chain = await adminDb.rpc('mrq_set_chain', { p_steps: [{ role: 'Engineer', job_role: 'engineer', label: 'Engineer check', only_over_plan: false }] });
    if (chain.error) throw new Error('chain: ' + chain.error.message);
    const rsv = await adminDb.rpc('set_stock_reservations', { p_on: true, p_borrow_mode: 'approve', p_borrow_role: 'Project Manager', p_borrow_label: 'Borrowing approval' });
    if (rsv.error) throw new Error('reservations: ' + rsv.error.message);

    // 3.5.29: reserve 30 for work order A at the site location.
    await coordinator.signIn(page);
    await page.goto('/stock');
    await page.getByRole('combobox', { name: 'Warehouse', exact: true }).selectOption({ label: `${site.code} - ${site.name}` });
    const row = page.getByRole('row').filter({ hasText: item.code });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.getByRole('button', { name: 'Reserve' }).click();
    const dialog = page.getByRole('dialog', { name: 'Reserve stock' });
    await dialog.getByRole('combobox', { name: 'Project' }).click();
    await page.getByRole('option', { name: new RegExp(fx.name) }).click();
    await dialog.getByRole('combobox', { name: 'Work order' }).click();
    await page.getByRole('option', { name: new RegExp(woA.number) }).click();
    await dialog.getByLabel('Quantity').fill('30');
    await dialog.getByRole('button', { name: 'Reserve', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 20_000 });

    // 3.5.30: "70 free + 30 reserved", and the work order holding it is one tap away.
    await expect(row).toContainText('70 free + 30 reserved', { timeout: 20_000 });
    await row.getByRole('button', { name: 'Show work order' }).click();
    await expect(page.getByText(woA.number).first()).toBeVisible();

    // 3.5.31: work order A asks for 20 and uses its own reservation first.
    const reqA = await clientFor(requesterA);
    const draftA = await reqA.rpc('mrq_save_draft', { p_request_id: null, p_header: { work_order_id: woA.id, needed_by: inDays(5), to_warehouse_id: site.id }, p_lines: [{ item_id: item.id, quantity: '20' }], p_client_request_id: randomUUID() });
    if (draftA.error) throw new Error('draft A: ' + draftA.error.message);
    const subA = await reqA.rpc('mrq_submit', { p_request_id: draftA.data, p_client_request_id: randomUUID() });
    if (subA.error) throw new Error('submit A: ' + subA.error.message);
    await requesterA.signIn(page);
    await page.goto(`/material-requests/${draftA.data}`);
    await expect(page.getByTestId('mrq-chain')).toContainText('Engineer check', { timeout: 20_000 });
    await expect(page.getByText('Borrowing.')).toHaveCount(0); // covered by its own reservation: nothing is borrowed
    const lineA = await svc.from('material_request_lines').select('reserved_use_qty, borrowed_qty').eq('request_id', draftA.data as string).single();
    expect([Number(lineA.data?.reserved_use_qty), Number(lineA.data?.borrowed_qty)]).toEqual([20, 0]);

    // 3.5.32: work order B asks for 80, more than the 70 free: 10 borrows A's reservation, marked and sent to the borrowing approval step.
    const reqB = await clientFor(requesterB);
    const draftB = await reqB.rpc('mrq_save_draft', { p_request_id: null, p_header: { work_order_id: woB.id, needed_by: inDays(5), to_warehouse_id: site.id }, p_lines: [{ item_id: item.id, quantity: '80' }], p_client_request_id: randomUUID() });
    if (draftB.error) throw new Error('draft B: ' + draftB.error.message);
    const subB = await reqB.rpc('mrq_submit', { p_request_id: draftB.data, p_client_request_id: randomUUID() });
    if (subB.error) throw new Error('submit B: ' + subB.error.message);
    await requesterB.signIn(page);
    await page.goto(`/material-requests/${draftB.data}`);
    await expect(page.getByText('Borrowing.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/10 of this request comes from stock reserved for another work order/)).toBeVisible();
    await expect(page.getByTestId('mrq-chain')).toContainText('Borrowing approval');
    void engineer;
  } finally {
    await org.drop();
  }
});

// @e2e-isolation: self-isolated — its own organisation, a Project Manager who requests and schedules, a Storekeeper, a project, a work order, two client items and two requisitions; two browser contexts; deletes the organisation and its users in finally.
// JOB-3853 (Storekeeper). Goal: from My tasks alone, know what to collect from the client, how much and for which work order, and reach the request behind the task.
// The Project Manager raises two requisitions and schedules a pickup for one. The Storekeeper opens that task, reads the item, quantity and work order,
// and opens the request, which is marked among the others on the Materials tab.
import { test, expect, type Page } from '@playwright/test';
import { exactly, pickComboboxOption } from './helpers';
import { inDays, need, serviceClient } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(180_000);

/** Raise a requisition on the open Materials tab and send it to the client. */
async function requestFromClient(page: Page, reference: string, item: { code: string; name: string }, quantity: string) {
  await page.getByRole('button', { name: 'New requisition' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Client reference').fill(reference);
  await pickComboboxOption(form, page, /^Item/, exactly(item.name), item.code);
  await form.getByLabel(/Take-off quantity/).fill(quantity);
  await form.getByRole('button', { name: 'Create requisition' }).click();
  await expect(form).toBeHidden({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Send to client' }).click();
  await expect(page.getByRole('button', { name: 'Send to client' })).toHaveCount(0, { timeout: 15_000 });
}

test('JOB-3853 a storekeeper reads what to collect on the pickup task and opens the client request behind it', async ({ browser }) => {
  const db = serviceClient('JOB-3853');
  const must = need('JOB-3853');
  const suffix = crypto.randomUUID().slice(0, 8);
  const orderNumber = `WO-${suffix}`;
  const org = must('organisation', await db.from('organizations').insert({ name: `Client pickup ${suffix}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  const manager = await createJobRoleUser(db, org.id, 'project_manager');
  const storekeeper = await createJobRoleUser(db, org.id, 'storekeeper');
  const managerContext = await browser.newContext();
  const storekeeperContext = await browser.newContext();

  try {
    const project = must('project', await db.from('projects').insert({ org_id: org.id, name: `Jetty ${suffix}`, status: 'Ongoing Project', currency: 'USD', project_manager_id: manager.id }).select('id').single());
    const order = must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, wo_number: orderNumber, title: 'Jetty deck', status: 'Issued', order_value: 20_000, responsible_person_id: manager.id,
      issued_at: new Date().toISOString(), tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    const unit = must('unit', await db.from('stock_units').insert({ org_id: org.id, code: 'bag', name: 'Bag', whole_only: true }).select('id').single());
    const tag = must('tag', await db.from('stock_tags').insert({ org_id: org.id, name: `Client supplied ${suffix}`, zero_cost: true }).select('id').single());
    const item = async (code: string, name: string) => must('item', await db.from('stock_items').insert({ org_id: org.id, code: `${code}-${suffix}`, name: `${name} ${suffix}`, unit_id: unit.id, tag_id: tag.id }).select('id, code, name').single());
    const cement = await item('CEM', 'Client cement');
    const grout = await item('GRT', 'Client grout');

    // 1. The Project Manager asks the client for cement and, separately, for grout, then schedules the cement pickup for the Storekeeper.
    const theirs = await managerContext.newPage();
    await manager.signIn(theirs);
    await theirs.goto(`/work-orders/${order.id}`);
    await openWorkOrderArea(theirs, 'material');
    await expect(theirs.getByTestId('client-material-section')).toBeVisible({ timeout: 20_000 });
    await requestFromClient(theirs, 'K-77', cement, '40');
    const wanted = must('cement requisition', await db.from('client_requisitions').select('id, number').eq('work_order_id', order.id).single());
    await requestFromClient(theirs, 'K-78', grout, '6');
    await theirs.getByTestId(`csr-${wanted.number}`).getByRole('button', { name: 'Schedule pickup' }).click();
    const schedule = theirs.getByRole('dialog');
    await schedule.getByLabel(/Pickup date/).fill(inDays(3));
    await pickComboboxOption(schedule, theirs, /^Storekeeper/, exactly('Journey storekeeper'), 'Journey storekeeper');
    await schedule.getByRole('button', { name: 'Schedule pickup' }).click();
    await expect(schedule).toBeHidden({ timeout: 15_000 });

    // 2. The Storekeeper finds the pickup in My tasks: its name already says which request and which work order.
    const mine = await storekeeperContext.newPage();
    await storekeeper.signIn(mine);
    await mine.goto('/my-tasks');
    await mine.getByRole('link', { name: `Collect client material ${wanted.number} · ${orderNumber}`, exact: true }).click();
    await expect(mine).toHaveURL(/\/my-tasks\?open=[0-9a-f-]{36}/); // the task opens in the side panel over the list

    // 3. The task says what to collect and how much; the grout belongs to the other request.
    await expect(mine.getByText(`Collect 40 bag ${cement.name} (${cement.code})`)).toBeVisible({ timeout: 20_000 });
    await expect(mine.getByText(grout.name)).toHaveCount(0);
    const request = mine.getByRole('region', { name: 'Client material request' });
    await expect(request).toContainText(wanted.number);
    await expect(request).toContainText('K-77');
    await expect(request).toContainText('Open');

    // 4. One press opens that request, marked and in view among the work order's requests.
    // The stock section above answers just after the page has started to move to the request: its table must not push the request away.
    const row = mine.getByTestId(`csr-${wanted.number}`);
    await mine.route(/\/rpc\/get_work_order_stock_balance/, async (route) => { await row.and(mine.locator(':focus')).waitFor(); await route.continue(); });
    await request.getByRole('link', { name: 'Open request' }).click();
    await expect(mine).toHaveURL((url) => url.pathname === `/work-orders/${order.id}/material` && url.searchParams.get('csr') === wanted.id);
    await expect(row).toHaveAttribute('aria-current', 'true', { timeout: 20_000 });
    await expect(mine.getByTestId('wo-stock').getByText(cement.name).first()).toBeVisible({ timeout: 20_000 });
    await expect(row).toBeInViewport({ ratio: 1 });
    await expect(mine.locator('[data-testid^="csr-"][aria-current="true"]')).toHaveCount(1);

    // 5. The tab's own link row names the two open requests.
    await expect(mine.getByRole('navigation', { name: 'Sections of this tab' }).getByRole('button', { name: 'Client material · 2 open' })).toBeVisible();

    // 6. Back to the task and the same press again: everything is already read, and the request is in view again.
    await mine.goBack();
    await request.getByRole('link', { name: 'Open request' }).click();
    await expect(row).toBeFocused({ timeout: 20_000 });
    await expect(row).toBeInViewport({ ratio: 1 });
  } finally {
    await managerContext.close();
    await storekeeperContext.close();
    removeJobOrganization(org.id);
    await storekeeper.remove();
    await manager.remove();
  }
});

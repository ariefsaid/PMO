// @e2e-isolation: serial — turns the org-wide "hide prices from requesters" setting on and lends the seeded Engineer a job role; both are restored. The project, purchases and template are this run's own and are archived.
/**
 * #2789 — while prices are hidden, a planner still finds a purchase to create its tasks from, and an engineer reads that prices are
 * hidden where a panel would otherwise say that no rate, no subcontract line and no cost variation exists.
 */
import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../helpers';
import { need, ok, ORG_ID, runId, serviceClient } from '../support/jobFixtures';
import { seedSession } from '../support/seedSession';

test.setTimeout(180_000);

const HIDDEN = 'Prices are hidden from requesters.';
const run = runId('hidden');
const projectId = crypto.randomUUID();
const orderId = crypto.randomUUID();
const subcontractId = crypto.randomUUID();
const db = serviceClient('JOB-2789');
let engineer = { id: '', built_in_role: null as string | null };
let pricesWereHidden = false;
let purchaseLabel = '';
let templateId = '';

const holdRole = async (key: string | null) =>
  need('job role', await db.from('profiles').update({ built_in_role: key }).eq('id', engineer.id).select('id').single());

test.beforeAll(async () => {
  const [pm, admin, finance] = await Promise.all(['pm@acme.test', 'admin@acme.test', 'finance@acme.test'].map((email) => seedSession(email)));
  const manager = need('manager', await db.from('profiles').select('id').eq('email', 'pm@acme.test').single());
  engineer = need('engineer', await db.from('profiles').select('id, built_in_role').eq('email', 'engineer@acme.test').single());
  pricesWereHidden = need('setting', await db.from('organizations').select('hide_prices_from_requesters').eq('id', ORG_ID).single()).hide_prices_from_requesters;
  ok('project', await db.from('projects').insert({
    id: projectId, org_id: ORG_ID, name: `Harbour works ${run}`, status: 'Ongoing Project', currency: 'USD', contract_value: 0,
    tax_treatment: 'exclusive', tax_amount: 0, project_manager_id: manager.id,
  }));
  ok('work order', await db.from('work_orders').insert({
    id: orderId, org_id: ORG_ID, project_id: projectId, title: `Pump base ${run}`, status: 'Issued', order_value: 0, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
  }));

  // The purchase the planner looks for, and the template about a purchase.
  const purchase = need('purchase', await db.from('procurements').insert({
    org_id: ORG_ID, project_id: projectId, title: `Valve set ${run}`, requested_by_id: engineer.id, status: 'Draft', total_value: 0,
  }).select('code, title').single());
  purchaseLabel = purchase.code ? `${purchase.code} · ${purchase.title}` : purchase.title;
  templateId = need('template', await admin.rpc('set_task_template', { p_id: null, p_payload: {
    name: `Purchase follow-up ${run}`, record_type: 'purchase', auto_event: null,
    items: [{ key: 'a', parent_key: null, name: `Check delivery date ${run}`, description: null, owner: { kind: 'none' }, timing: null, depends_on: [] }],
  } })) as string;

  // One catalogue item with a rate.
  const item = need('catalogue item', await db.from('rate_catalogue_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: 'RC-1', description: 'Pipe welding', unit: 'm' }).select('id').single());
  const location = need('location', await db.from('rate_catalogue_variants').insert({ org_id: ORG_ID, project_id: projectId, name: 'Coastal' }).select('id').single());
  ok('rate', await db.from('rate_catalogue_rates').insert({ org_id: ORG_ID, item_id: item.id, variant_id: location.id, rate: 7654, effective_from: '2026-01-01' }));

  // An issued subcontract with one cost variation, linked to the work order.
  const vendor = need('vendor', await db.from('companies').insert({ org_id: ORG_ID, name: `Subcontractor ${run}`, type: 'Vendor' }).select('id').single());
  const line = need('contract line', await db.from('boq_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: `L1-${run}`, description: 'Concrete', unit: 'm3', quantity: 120, rate: 7654 }).select('id').single());
  ok('subcontract', await db.from('procurements').insert({
    id: subcontractId, org_id: ORG_ID, project_id: projectId, title: `Civil subcontract ${run}`, status: 'Ordered', currency: 'USD', total_value: 765400,
    approved_total_value: 765400, requested_by_id: engineer.id, vendor_id: vendor.id, is_subcontract: true, budget_category: 'Subcontractors',
  }));
  const order = need('purchase order', await db.from('purchase_orders').insert({
    org_id: ORG_ID, procurement_id: subcontractId, status: 'Issued', amount: 765400, currency: 'USD', po_number: `PO-${run}`,
  }).select('id').single());
  ok('order lines', await pm.rpc('set_subcontract_po_lines', { p_po_id: order.id, p_lines: [{ boq_item_id: line.id, quantity: 100, rate: 7654, unit: 'm3' }] }));
  ok('issue order lines', await pm.rpc('issue_subcontract_po_lines', { p_po_id: order.id }));
  const variation = need('variation', await finance.rpc('request_po_variation', {
    p_po_id: order.id, p_origin: 'pre_work', p_reason: 'Thicker base', p_lines: [{ boq_item_id: line.id, additional_quantity: 10 }],
  }));
  ok('variation link', await pm.rpc('link_po_variation', { p_variation_id: variation, p_work_order_id: orderId, p_not_passed_reason: null }));
  ok('hide prices', await admin.rpc('set_hide_prices_enabled', { p_enabled: true }));
});

test.afterAll(async () => {
  const admin = await seedSession('admin@acme.test');
  ok('restore prices', await admin.rpc('set_hide_prices_enabled', { p_enabled: pricesWereHidden }));
  if (engineer.id) await holdRole(engineer.built_in_role);
  if (templateId) ok('archive template', await admin.rpc('archive_task_template', { p_id: templateId }));
  // Issued subcontract lines are append-only, so the project is archived.
  ok('archive project', await db.from('projects').update({ archived_at: new Date().toISOString() }).eq('id', projectId));
});

test('JOB-2789 a planner who may not see prices finds the purchase and creates its tasks', async ({ page }) => {
  await holdRole('planner');
  await signIn(page, 'engineer@acme.test');
  await page.goto(`/projects/${projectId}/tasks`);
  await page.getByRole('button', { name: 'Create options' }).click();
  await page.getByRole('menuitem', { name: 'Create from template' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create from template' });
  await dialog.getByRole('combobox', { name: 'Template', exact: true }).click();
  await page.getByRole('combobox', { name: 'Search templates', exact: true }).fill(run);
  await page.getByRole('option', { name: `Purchase follow-up ${run} · Purchase` }).click();
  await dialog.getByRole('combobox', { name: 'Purchase', exact: true }).click();
  await page.getByRole('combobox', { name: 'Search records', exact: true }).fill('Valve set');
  await expect(page.getByRole('option')).toHaveText([purchaseLabel]);
  await page.getByRole('option', { name: purchaseLabel, exact: true }).click();
  await dialog.getByRole('button', { name: 'Create tasks' }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  const tasks = need('stored tasks', await db.from('tasks').select('name').eq('project_id', projectId));
  expect(tasks).toEqual([{ name: `Check delivery date ${run}` }]);
});

test('JOB-2789 an engineer reads that prices are hidden on the rate, subcontract and cost variation panels', async ({ page }) => {
  await holdRole('engineer');
  await signIn(page, 'engineer@acme.test');
  const noFigure = async (where: Page | ReturnType<Page['getByRole']>) => expect(where.getByText(/7[.,]654|765[.,]400/)).toHaveCount(0);

  await page.goto(`/projects/${projectId}/contract`);
  await page.getByRole('button', { name: 'Rate catalogue', exact: true }).click();
  const catalogue = page.getByRole('region', { name: 'Rate catalogue' });
  await expect(catalogue.getByText('Pipe welding')).toBeVisible({ timeout: 30_000 });
  await expect(catalogue.getByText(HIDDEN)).toBeVisible();
  await expect(catalogue.getByText('No rate yet')).toHaveCount(0);
  await noFigure(catalogue);

  await page.goto(`/procurement/${subcontractId}/items`);
  const lines = page.getByTestId('subcontract-lines');
  await expect(lines.getByText(HIDDEN)).toBeVisible({ timeout: 30_000 });
  await expect(lines.getByText('No BoQ lines issued')).toHaveCount(0);
  await noFigure(page);

  await page.goto(`/work-orders/${orderId}/cost`);
  await page.getByRole('button', { name: 'Cost variations', exact: true }).click();
  const variations = page.getByRole('region', { name: 'Cost variations' }).last();
  await expect(variations.getByText(HIDDEN)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('No linked cost variations')).toHaveCount(0);
  await noFigure(page);
});

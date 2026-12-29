// @e2e-isolation: self-isolated — its own organisation, a Lead Engineer, a Storekeeper, a project, a work order with one covered and one uncovered contract line, an item, a site location and a usage standard; two browser contexts; deletes the organisation and its users in finally.
// JOB-3853 (Lead Engineer, then Storekeeper). Goal: after "Generate plan" the Lead Engineer knows how much of the work the plan covers and who approves it;
// the Storekeeper who requests the planned item is told that the plan exists and waits for approval, instead of being sent back to an Engineer.
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption } from './helpers';
import { need, serviceClient } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(180_000);

test('JOB-3853 a lead engineer reads what the new plan covers, and a storekeeper sees it waits for approval', async ({ browser }) => {
  const db = serviceClient('JOB-3853');
  const must = need('JOB-3853');
  const suffix = crypto.randomUUID().slice(0, 8);
  const org = must('organisation', await db.from('organizations').insert({ name: `Waiting plan ${suffix}`, default_currency: 'USD', built_in_roles_enabled: true }).select('id').single());
  const lead = await createJobRoleUser(db, org.id, 'lead_engineer');
  const storekeeper = await createJobRoleUser(db, org.id, 'storekeeper');
  const leadContext = await browser.newContext();
  const storekeeperContext = await browser.newContext();

  try {
    const project = must('project', await db.from('projects').insert({ org_id: org.id, name: `Frame ${suffix}`, status: 'Ongoing Project', currency: 'USD' }).select('id').single());
    const order = must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, wo_number: `WO-${suffix}`, title: 'Frame block B', status: 'Issued', order_value: 20_000, responsible_person_id: lead.id,
      issued_at: new Date().toISOString(), tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    must('site location', await db.from('stock_warehouses').insert({ org_id: org.id, code: `SITE-${suffix}`, name: `Frame yard ${suffix}`, kind: 'site', project_id: project.id }).select('id').single());
    const unit = must('unit', await db.from('stock_units').insert({ org_id: org.id, code: 'bag', name: 'Bag', whole_only: true }).select('id').single());
    const cement = must('item', await db.from('stock_items').insert({ org_id: org.id, code: `CEM-${suffix}`, name: `Cement ${suffix}`, unit_id: unit.id }).select('id, code, name').single());
    // One contract line has a usage standard (100 m2 x 2 bags); the other has none.
    const contractLine = async (code: string, description: string, workUnit: string) => {
      const line = must('contract line', await db.from('boq_items').insert({ org_id: org.id, project_id: project.id, item_code: code, description, unit: workUnit, quantity: 100, rate: 10 }).select('id').single());
      must('work order line', await db.from('work_order_lines').insert({ org_id: org.id, work_order_id: order.id, boq_item_id: line.id, quantity: 100 }).select('id'));
    };
    await contractLine('WALL-01', 'Plaster wall', 'm2');
    await contractLine('EXC-01', 'Excavation', 'm3');
    must('usage standard', await db.from('consumable_usage_standards').insert({ org_id: org.id, item_id: cement.id, work_unit: 'm2', qty_per_unit: 2, margin_pct: 0 }).select('id'));

    // 1. The Lead Engineer generates the plan. The message says what it covers, what it does not, and who approves.
    const theirs = await leadContext.newPage();
    await lead.signIn(theirs);
    await theirs.goto(`/work-orders/${order.id}`);
    await openWorkOrderArea(theirs, 'material');
    const plan = theirs.getByTestId('consumable-plan');
    await plan.getByRole('button', { name: 'Generate plan' }).click();
    await expect(theirs.getByText('Plan made: 1 item has a quantity').first()).toBeVisible({ timeout: 20_000 });
    await expect(theirs.getByText('1 contract line has no standard yet. The plan waits for a Project Control Manager.').first()).toBeVisible();
    await expect(plan.getByTestId(`consumable-row-${cement.id}`)).toContainText('Plan 200');

    // 2. The uncovered line is one press away, closed until asked for.
    const uncovered = plan.getByText(/EXC-01: Excavation/);
    await expect(uncovered).toBeHidden();
    await plan.getByText('1 contract line without a usage standard').click();
    await expect(uncovered).toBeVisible();

    // 3. The Storekeeper requests the planned item and reads that the plan waits, and for whom.
    const mine = await storekeeperContext.newPage();
    await storekeeper.signIn(mine);
    await mine.goto('/material-requests/new');
    await pickComboboxOption(mine, mine, /^project/i, exactly(`Frame ${suffix}`), `Frame ${suffix}`);
    await mine.getByRole('combobox', { name: /^work order/i }).click();
    await mine.getByRole('option', { name: new RegExp(`WO-${suffix}`) }).first().click();
    await pickComboboxOption(mine, mine, /^item/i, exactly(cement.name), cement.code);
    await mine.getByLabel(/^quantity/i).fill('12');
    await expect(mine.getByTestId('mrq-plan-qty')).toContainText('Awaiting approval', { timeout: 20_000 });
    await expect(mine.getByTestId('mrq-no-plan-hint')).toContainText('A plan was made and waits for a Project Control Manager.');
    await expect(mine.getByText(/Ask an Engineer/)).toHaveCount(0);

    // 4. The figure of earlier requests says what it counts.
    await mine.getByTestId('mrq-prior-toggle').click();
    await expect(mine.getByTestId('mrq-prior-counted')).toContainText('Draft, rejected and cancelled requests are not counted.');

    // 5. A reason is still required; with one, the draft is saved.
    const reason = mine.getByLabel(/why do you need this without a plan/i);
    await expect(reason).toHaveAttribute('aria-required', 'true');
    await reason.fill('Plaster starts before the approval');
    await mine.getByRole('button', { name: 'Save draft' }).click();
    await expect(mine).toHaveURL(/\/material-requests\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  } finally {
    await leadContext.close();
    await storekeeperContext.close();
    removeJobOrganization(org.id);
    await storekeeper.remove();
    await lead.remove();
  }
});

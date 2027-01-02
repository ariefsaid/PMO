// @e2e-isolation: self-isolated — its own organisation, role login, project, work orders, purchases and claims; deletes the organisation and its user in finally.
/**
 * JOB-claim-link-costs — a project control manager reads what a project and its work orders cost. An expense claim that names the
 * purchase it paid adds nothing beside that purchase, so the spending counts once in project cost and in work order cost.
 * A claim that names no purchase still counts. Every name and amount is made up.
 */
import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { inDays, need, serviceClient } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { sqlAsOwner } from './support/jobFixtures';
import { openWorkOrderArea } from './support/workOrderArea';
import { openCostLedger } from './costLedger';
import { waitForFonts } from './helpers';

test.setTimeout(180_000);
test.use({ viewport: { width: 1440, height: 900 } });

const FIRST_LOAD = { timeout: 30_000 };
/** An amount as a screen writes it, with or without cents, and never as a part of a longer amount. */
const usd = (amount: string) => new RegExp(`(?<![\\d,.])${amount}(?:\\.00)?(?![\\d,.])`);

test('JOB-claim-link-costs a project control manager reads a purchase and its claim once in project cost and work order cost', async ({ page }, info) => {
  const db = serviceClient('JOB-claim-link-costs');
  const must = need('JOB-claim-link-costs');
  const org = must('organisation', await db.from('organizations').insert({
    name: `Costs once ${randomUUID()}`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    manager = await createJobRoleUser(db, org.id, 'project_control_manager');
    const reader = manager;
    const project = must('project', await db.from('projects').insert({
      org_id: org.id, name: 'Slipway repair', status: 'Ongoing Project', currency: 'USD', project_manager_id: reader.id,
    }).select('id').single());
    const version = must('budget', await db.from('budget_versions').insert({
      org_id: org.id, project_id: project.id, name: 'Slipway budget', version: 1, status: 'Draft', currency: 'USD',
    }).select('id').single());
    must('budget line', await db.from('budget_line_items').insert({ org_id: org.id, budget_version_id: version.id, category: 'Materials', budgeted_amount: 10_000 }).select('id'));
    must('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', version.id).select('id').single());
    const workOrder = async (title: string) => must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, title, status: 'Issued', order_value: 50_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id as string;
    const linked = await workOrder('Deck welding');
    const separate = await workOrder('Rail painting');

    // A paid purchase with its bill on the work order, and a paid claim on the same work order. The database owner writes them as the payment leaves them.
    const day = inDays(-3);
    const purchase = (order: string, title: string, amount: number) => {
      const [id, bill] = [randomUUID(), randomUUID()];
      sqlAsOwner(`insert into public.procurements (id, org_id, project_id, work_order_id, title, status, currency, budget_category, total_value, requested_by_id)
          values ('${id}', '${org.id}', '${project.id}', '${order}', '${title}', 'Paid', 'USD', 'Materials', ${amount}, '${reader.id}');
        insert into public.procurement_invoices (id, org_id, procurement_id, work_order_id, vi_number, invoice_date, status, amount, tax_treatment, tax_amount, currency)
          values ('${bill}', '${org.id}', '${id}', '${order}', 'VI ${title}', '${day}', 'Paid', ${amount}, 'exclusive', 0, 'USD');
        insert into public.payments (org_id, procurement_id, invoice_id, status, date, amount, currency) values ('${org.id}', '${id}', '${bill}', 'Paid', '${day}', ${amount}, 'USD');`);
      return id;
    };
    const claim = (order: string, title: string, lines: [amount: number, purchase: string | null][]) => {
      const id = randomUUID();
      sqlAsOwner(`insert into public.expense_claims (id, org_id, kind, claimant_id, project_id, work_order_id, budget_category, title, amount, currency, status, submitted_at, approved_at, paid_at, paid_on)
          values ('${id}', '${org.id}', 'claim', '${reader.id}', '${project.id}', '${order}', 'Materials', '${title}', ${lines.reduce((sum, [amount]) => sum + amount, 0)}, 'USD', 'Paid', now(), now(), now(), '${day}');
        ${lines.map(([amount, buy]) => `insert into public.expense_claim_lines (org_id, claim_id, expense_date, expense_type, description, amount, procurement_id)
          values ('${org.id}', '${id}', '${day}', 'Other', 'Made-up line', ${amount}, ${buy ? `'${buy}'` : 'null'});`).join('\n')}`);
      return id;
    };
    const rods = purchase(linked, 'Welding rods', 800);
    const linkedClaim = claim(linked, 'Rods paid in cash', [[900, rods], [50, null]]);
    purchase(separate, 'Primer', 300);
    claim(separate, 'Brushes', [[300, null]]);

    const openCosts = async (target: Page, order: string) => {
      await target.goto(`/work-orders/${order}`);
      await openWorkOrderArea(target, 'cost');
      await expect(target.getByTestId('wo-category-direct-total')).toBeVisible(FIRST_LOAD);
    };

    await reader.signIn(page);

    await test.step('the work order counts the purchase of 800 and the other line of 50, not the claim of 900 for the same goods', async () => {
      await openCosts(page, linked);
      await expect(page.getByTestId('wo-category-direct-total')).toContainText(usd('850'));
      await shot('work-order-once-1440');
      await openCostLedger(page);
      await expect(page.getByTestId('cost-total-vendor_bill')).toContainText(usd('800'));
      await expect(page.getByTestId('cost-total-expense_claim')).toContainText(usd('50'));
    });

    await test.step('a claim that names no purchase counts beside the purchase of its work order', async () => {
      await openCosts(page, separate);
      await expect(page.getByTestId('wo-category-direct-total')).toContainText(usd('600'));
    });

    await test.step('project cost holds each spending once: 850 and 600 make 1,450', async () => {
      await page.goto(`/projects/${project.id}/budget`);
      const figures = page.getByTestId('project-budget-figures');
      await expect(figures).toBeVisible(FIRST_LOAD);
      await expect(page.locator('main')).toContainText(usd('1,450'));
      await expect(page.locator('main')).not.toContainText(usd('2,350'));
      await shot('project-once-1440');
    });

    await test.step('a claim that adds nothing stays in the cost records and names the reason', async () => {
      const bolts = await workOrder('Bolt supply');
      const carried = claim(bolts, 'Bolts paid in cash', [[200, purchase(bolts, 'Bolts', 200)]]);
      await openCosts(page, bolts);
      await expect(page.getByTestId('wo-category-direct-total')).toContainText(usd('200'));
      await openCostLedger(page);
      await expect(page.getByTestId('cost-total-vendor_bill')).toContainText(usd('200'));
      await expect(page.getByTestId(`cost-line-${carried}`)).toContainText('Counted with its purchase');
      await shot('claim-counted-with-purchase-1440');
      await page.goto(`/projects/${project.id}/budget`);
      await expect(page.locator('main')).toContainText(usd('1,650'), FIRST_LOAD);
    });

    await test.step('an open order of 1,000 and its paid claim of 1,000 lower what is left after open orders by 1,000', async () => {
      const left = page.getByTestId('project-budget-figures').getByTestId('stat-tile').filter({ hasText: 'Left after open orders' });
      await expect(left.getByText('$8,350', { exact: true })).toBeVisible();   // 10,000 less the spending of 1,650
      const pipes = randomUUID();
      sqlAsOwner(`insert into public.procurements (id, org_id, project_id, title, status, currency, budget_category, total_value, requested_by_id)
        values ('${pipes}', '${org.id}', '${project.id}', 'Pipes', 'Ordered', 'USD', 'Materials', 1000, '${reader.id}');`);
      await page.goto(`/projects/${project.id}/budget`);
      await expect(left.getByText('$7,350', { exact: true })).toBeVisible(FIRST_LOAD);
      const pipesClaim = claim(separate, 'Pipes paid in cash', [[1000, pipes]]);
      await page.goto(`/projects/${project.id}/budget`);
      await expect(page.locator('main')).toContainText(usd('2,650'), FIRST_LOAD);   // the claim is spending now
      await expect(left.getByText('$7,350', { exact: true })).toBeVisible();
      await shot('left-after-open-orders-1440');
      sqlAsOwner(`delete from public.expense_claim_lines where claim_id = '${pipesClaim}'; delete from public.expense_claims where id = '${pipesClaim}'; delete from public.procurements where id = '${pipes}';`);
    });

    await test.step('the work order figure fits a phone', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openCosts(page, linked);
      await expect(page.getByTestId('wo-category-direct-total')).toContainText(usd('850'));
      await waitForFonts(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await shot('work-order-once-390');
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await test.step('without the link the same spending counts twice', async () => {
      // The lines of a paid claim are frozen for every person, so the database owner takes the link away.
      sqlAsOwner(`update public.expense_claim_lines set procurement_id = null where claim_id = '${linkedClaim}';`);
      await openCosts(page, linked);
      await expect(page.getByTestId('wo-category-direct-total')).toContainText(usd('1,750'));
      await page.goto(`/projects/${project.id}/budget`);
      await expect(page.locator('main')).toContainText(usd('2,550'), FIRST_LOAD);
    });
  } finally {
    removeJobOrganization(org.id);
    await manager?.remove();
  }
});

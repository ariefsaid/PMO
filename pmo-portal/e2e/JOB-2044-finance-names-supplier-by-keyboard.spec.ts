// @e2e-isolation: self-isolated — its own supplier, project, purchase, bill and notice under unique names; removes only its own rows.
// JOB-2044 (Finance completes a bill that has no supplier, by keyboard). Goal: Finance reads a notice and comes back to the bell,
// names the missing supplier from the bill's row without losing their place, and tells a colleague in a comment. The library parts own
// the focus and the keys; the oracles are the saved supplier, the saved mention and where the focus is.
// Run: E2E_SERVER=build scripts/e2e-local.sh e2e/JOB-2044-finance-names-supplier-by-keyboard.spec.ts
import { test, expect } from '@playwright/test';
import { login } from './helpers';
import { ORG_ID, PM_ID, need, orgToday, serviceClient } from './support/jobJourney';

test.setTimeout(120_000);

test('JOB-2044 Finance reads a notice, names the missing supplier and mentions a colleague, all by keyboard', async ({ page }) => {
  const db = serviceClient('JOB-2044');
  const must = need('JOB-2044');
  const run = `Keyboard ${crypto.randomUUID().slice(0, 8)}`;
  const finance = must('finance', await db.from('profiles').select('id').eq('email', 'finance@acme.test').single());
  const colleague = must('colleague', await db.from('profiles').select('full_name').eq('id', PM_ID).single());
  const ids = { vendor: crypto.randomUUID(), project: crypto.randomUUID(), purchase: crypto.randomUUID(), bill: crypto.randomUUID(), notice: crypto.randomUUID() };

  try {
    must('supplier', await db.from('companies').insert({ id: ids.vendor, org_id: ORG_ID, name: `${run} supplier`, type: 'Vendor' }).select('id').single());
    must('project', await db.from('projects').insert({ id: ids.project, org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'IDR', project_manager_id: PM_ID }).select('id').single());
    must('purchase', await db.from('procurements').insert({ id: ids.purchase, org_id: ORG_ID, project_id: ids.project, title: `${run} purchase`, status: 'Ordered', currency: 'IDR' }).select('id').single());
    must('bill', await db.from('procurement_invoices').insert({
      id: ids.bill, org_id: ORG_ID, procurement_id: ids.purchase, vi_number: `VI-${run}`, invoice_date: orgToday(), status: 'Paid', amount: 100000,
      currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0, withheld_amount: 20000, withheld_pph_type: 'pph23',
    }).select('id').single());
    must('notice', await db.from('notifications').insert({ id: ids.notice, org_id: ORG_ID, owner_id: finance.id, severity: 'info', title: `${run} notice` }).select('id').single());

    await login(page, 'finance@acme.test');
    await page.goto(`/procurement/${ids.purchase}/files`);
    await expect(page.getByTestId('procurement-ledger')).toBeVisible({ timeout: 20_000 });

    await test.step('the bell opens its inbox, and Escape from a notice returns to the bell', async () => {
      const bell = page.getByRole('button', { name: /^Notifications, / });
      await bell.focus();
      await page.keyboard.press('Enter');
      const inbox = page.getByRole('group', { name: 'Notifications inbox' });
      const notice = inbox.getByRole('button', { name: new RegExp(`${run} notice`) });
      await expect(notice).toBeVisible();
      await notice.focus();
      await page.keyboard.press('Escape');
      await expect(inbox).toBeHidden();
      await expect(bell).toBeFocused();
    });

    await test.step('Set supplier takes the focus; Escape closes the picker, then the dialog, and returns to its button', async () => {
      const opener = page.getByRole('button', { name: 'Set supplier' }).first();
      const dialog = page.getByRole('dialog', { name: 'Set supplier' });
      const picker = dialog.getByRole('combobox', { name: 'Supplier' });
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(picker).toBeEnabled({ timeout: 20_000 });
      await picker.focus();
      await page.keyboard.press('Enter');
      const search = page.getByRole('combobox', { name: /search/i });
      await expect(search).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(search).toBeHidden();
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(picker).toBeFocused();
      await page.keyboard.press('Enter');
      await page.keyboard.type(`${run} supplier`);
      await expect(page.getByRole('option', { name: `${run} supplier` })).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(picker).toContainText(`${run} supplier`);
      await dialog.getByRole('button', { name: 'Save supplier' }).press('Enter');
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      const saved = must('saved supplier', await db.from('procurements').select('vendor_id').eq('id', ids.purchase).single());
      expect(saved.vendor_id).toBe(ids.vendor);
    });

    await test.step('a colleague is picked from the mention list with the arrow keys', async () => {
      await page.goto(`/projects/${ids.project}/activity`);
      // The project page behind the drawer has a comment box of its own, which arrives later.
      const drawer = page.getByRole('dialog');
      const box = drawer.getByRole('textbox', { name: 'Add a comment' });
      await box.focus();
      await page.keyboard.type(`${run} @${colleague.full_name.split(' ')[0]}`);
      const option = page.getByRole('listbox', { name: 'Mention a colleague' }).getByRole('option', { name: colleague.full_name, exact: true });
      await expect(option).toBeVisible({ timeout: 20_000 });
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(box).toHaveValue(`${run} @${colleague.full_name} `);
      await expect(box).toBeFocused();
      await drawer.getByRole('button', { name: 'Post comment' }).press('Enter');
      await expect(box).toHaveValue('', { timeout: 20_000 });
      const comment = must('saved comment', await db.from('comments').select('body, mentions').eq('entity_id', ids.project).single());
      expect(comment.mentions).toEqual([PM_ID]);
    });
  } finally {
    await db.from('notifications').delete().eq('id', ids.notice);
    await db.from('notifications').delete().eq('org_id', ORG_ID).like('body', `%${run}%`);
    await db.from('comments').delete().eq('entity_id', ids.project);
    await db.from('procurement_invoices').delete().eq('id', ids.bill);
    await db.from('procurements').delete().eq('id', ids.purchase);
    await db.from('projects').delete().eq('id', ids.project);
    await db.from('companies').delete().eq('id', ids.vendor);
  }
});

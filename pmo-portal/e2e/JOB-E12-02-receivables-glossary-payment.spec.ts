// @e2e-isolation: self-isolated — owns its organisation, finance officer, client, project, unpaid invoice and recorded payment.
/**
 * Story 12.2 (E12-REQ-06..09) — Receivables names follow the approved Indonesian glossary and
 * payments lead with the client name and payment code on a muted second line.
 * Role-job journey as an isolated Finance user (`finance_officer` in a disposable IDR org,
 * equivalent to hosted `finance@mp-pmo.test`): read the Invoice and Pembayaran tabs, verify the
 * glossary wording, record a payment from "Catat pembayaran", and verify the client-first row.
 */
import { expect, test } from '@playwright/test';
import { pickComboboxOption, waitForFonts } from './helpers';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { expectShortCardMoney } from './support/cardFigure';
import { orgDay } from './support/orgDay';
import { localePatch, overrideProfile } from './support/profile-override';

test.use({ viewport: { width: 1440, height: 900 } });

test('E12-REQ-06..09 Finance reads Invoice and Pembayaran tabs in Indonesian and records a payment from Catat pembayaran', async ({ page }) => {
  const db = serviceClient('receivables-glossary-payment');
  const suffix = crypto.randomUUID().slice(0, 8);
  const clientName = `PT Klien Glosarium ${suffix}`;
  const invoiceCode = `INV-E1202-${suffix.toUpperCase()}`;
  const org = need('organisation', await db.from('organizations').insert({
    name: `Receivables glossary ${suffix}`,
    built_in_roles_enabled: true,
    default_currency: 'IDR',
    default_timezone: 'Asia/Jakarta',
  }).select('id').single());
  let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;

  try {
    officer = await createJobRoleUser(db, org.id, 'finance_officer');
    const client = need('client company', await db.from('companies').insert({
      org_id: org.id,
      name: clientName,
      type: 'Client',
    }).select('id').single());
    const project = need('project', await db.from('projects').insert({
      org_id: org.id,
      name: `Proyek Glosarium ${suffix}`,
      status: 'Ongoing Project',
      currency: 'IDR',
      client_id: client.id,
      contract_value: 5_000_000,
      tax_treatment: 'exclusive',
      tax_amount: 0,
      tax_rate: 12,
      tax_base_numerator: 11,
      tax_base_denominator: 12,
    }).select('id').single());
    const invoiceDay = await orgDay(-10);
    const dueDay = await orgDay(-5);
    need('unpaid native invoice', await db.from('sales_invoices').insert({
      org_id: org.id,
      project_id: project.id,
      customer_id: client.id,
      si_number: null,
      pmo_number: invoiceCode,
      pmo_native: true,
      native_lines: [{ description: invoiceCode, qty: 1, rate: 1_000_000 }],
      invoice_date: invoiceDay,
      erp_due_date: dueDay,
      amount: 1_000_000,
      tax_amount: 0,
      tax_treatment: 'exclusive',
      currency: 'IDR',
      status: 'Unpaid',
      erp_outstanding_amount: 1_000_000,
      approved_at: new Date().toISOString(),
    }).select('id').single());

    await overrideProfile(page, localePatch('id'));
    await officer.signIn(page);

    // 1. Read the Invoice tab: approved Indonesian glossary terms, no Pelanggan / Terima pembayaran / Belum dibayar column.
    await page.goto('/finance/receivables');
    await expect(page.getByRole('link', { name: 'Invoice · 1' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pembayaran · 0' })).toBeVisible();
    await expect(page.getByText('Saldo klien', { exact: true })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Klien' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Invoice' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Pengiriman' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Saldo' })).toBeVisible();

    const invoiceRow = page.locator('tbody tr', { hasText: invoiceCode }).first();
    await expect(invoiceRow).toBeVisible();
    await expect(invoiceRow).toContainText('Terlambat 5 hari');

    // #3849: at 1280 px the age card shows its amount short and whole, with the full amount on focus.
    await page.setViewportSize({ width: 1280, height: 720 });
    await expectShortCardMoney(page.getByTestId('ageing-bucket-IDR-d1_30'), /1\s*jt/, /1\.000\.000/);

    // 2. Record a payment from the "Catat pembayaran" header action.
    await page.getByTestId('receivables-header-receive-payment').getByRole('button', { name: 'Catat pembayaran' }).click();
    const form = page.getByRole('dialog');
    await expect(form.getByRole('heading', { name: 'Catat pembayaran' })).toBeVisible();

    // #3849: the narrow panel holds one column, so its fields share both edges and end inside the panel.
    await waitForFonts(page);
    const [panelBox, clientBox, invoiceBox] = [await form.boundingBox(), await form.getByRole('combobox', { name: /^Klien/ }).boundingBox(), await form.getByRole('combobox', { name: /^Invoice Penjualan/ }).boundingBox()];
    expect(invoiceBox!.x).toBeCloseTo(clientBox!.x, 0);
    expect(invoiceBox!.width).toBeCloseTo(clientBox!.width, 0);
    expect(clientBox!.x + clientBox!.width).toBeLessThan(panelBox!.x + panelBox!.width);
    await pickComboboxOption(form, page, /^Klien/, new RegExp(clientName));
    await pickComboboxOption(form, page, /^Invoice Penjualan/, new RegExp(invoiceCode));
    await form.getByRole('button', { name: 'Catat pembayaran' }).click();
    await expect(form).toBeHidden({ timeout: 15_000 });

    // 3. Read the Pembayaran tab: client name first, muted payment code second line, Invoice column keeps invoice code.
    await page.getByRole('link', { name: 'Pembayaran · 1' }).click();
    await expect(page).toHaveURL(/\/finance\/receivables\/payments(?:\?|$)/);
    await expect(page.getByRole('columnheader', { name: 'Klien' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Invoice' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Pelanggan' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'No. Pembayaran' })).toHaveCount(0);

    const paymentRow = page.locator('tbody tr', { hasText: clientName }).first();
    await expect(paymentRow).toBeVisible();
    const firstDataCell = paymentRow.locator('td').nth(1);
    await expect(firstDataCell).toContainText(clientName);
    await expect(firstDataCell.locator('.record-id')).toContainText(/^RCV-/);
    await expect(paymentRow.locator('td').nth(2)).toContainText(invoiceCode);
    await expect(paymentRow.locator('[data-slot="badge"]', { hasText: 'Diterima' })).toBeVisible();
  } finally {
    try { removeJobOrganization(org.id); } finally { if (officer) await officer.remove(); }
  }
});

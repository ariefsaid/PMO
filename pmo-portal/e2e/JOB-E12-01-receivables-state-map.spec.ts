// @e2e-isolation: read-only — reads seeded paid invoice and received payment in Indonesian; no DB writes.
/**
 * Story 12.1 (E12-REQ-01..05) — Invoice and payment states read one state map (`STATUS_MAP`).
 * Role-job journey as the local seeded Finance user (`finance@acme.test`, equivalent to hosted `finance@mp-pmo.test`):
 * find one seeded paid invoice (`DEMO-SI-2402-001`) in the tab, list row, drawer header, record header and mobile filter,
 * all reading "Lunas" (never "Dibayar"), and verify a seeded received payment (`DEMO-IP-2402-001`) reads "Diterima".
 */
import { expect, test } from '@playwright/test';
import { signIn } from './helpers';
import { localePatch, overrideProfile } from './support/profile-override';

const SEEDED_PAID_INVOICE_ID = 'b5000000-0000-0000-0000-000000000001';
const SEEDED_PAID_INVOICE_NUMBER = 'DEMO-SI-2402-001';
const SEEDED_RECEIVED_PAYMENT_ID = 'b5010000-0000-0000-0000-000000000001';
const SEEDED_RECEIVED_PAYMENT_NUMBER = 'DEMO-IP-2402-001';

test('E12-REQ-01 Finance finds one paid invoice in tab, list row, drawer and record header, all reading Lunas', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await overrideProfile(page, localePatch('id'));
  await signIn(page, 'finance@acme.test');

  // 1. Desktop receivables list: tab, filter URL, row pill, and drawer header all read "Lunas".
  await page.goto('/finance/receivables');
  const paidTab = page.getByRole('tab', { name: 'Lunas', exact: true });
  await expect(paidTab).toBeVisible({ timeout: 30_000 }); // first load of the page: every chunk, then the invoices
  await expect(page.getByRole('tab', { name: 'Dibayar', exact: true })).toHaveCount(0);

  await paidTab.click();
  await expect(paidTab).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/[?&]status=Paid(?:&|$)/);

  const searchBox = page.getByRole('searchbox', { name: 'Cari invoice penjualan' });
  await searchBox.fill(SEEDED_PAID_INVOICE_NUMBER);

  const invoiceRow = page.locator('tbody tr', { hasText: SEEDED_PAID_INVOICE_NUMBER }).first();
  await expect(invoiceRow).toBeVisible();
  await expect(invoiceRow.locator('[data-slot="badge"]', { hasText: 'Lunas' })).toBeVisible();
  await expect(invoiceRow.locator('[data-slot="badge"]', { hasText: 'Dibayar' })).toHaveCount(0);

  // Open side drawer from the row and confirm the drawer status badge reads "Lunas".
  await invoiceRow.getByRole('button', { name: new RegExp(SEEDED_PAID_INVOICE_NUMBER) }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('[data-slot="badge"]', { hasText: 'Lunas' })).toBeVisible();
  await expect(drawer.locator('[data-slot="badge"]', { hasText: 'Dibayar' })).toHaveCount(0);

  // Open full invoice record and confirm the record header status badge reads "Lunas".
  await drawer.getByRole('button', { name: 'Buka halaman lengkap' }).click();
  await expect(page).toHaveURL(new RegExp(`/sales-invoices/${SEEDED_PAID_INVOICE_ID}(?:\\?|$)`));
  const recordHeader = page.getByTestId('record-header');
  await expect(recordHeader).toBeVisible();
  await expect(recordHeader.locator('[data-slot="badge"]', { hasText: 'Lunas' })).toBeVisible();
  await expect(recordHeader.locator('[data-slot="badge"]', { hasText: 'Dibayar' })).toHaveCount(0);
});

test('E12-REQ-01 Finance reads Lunas for a paid invoice in the phone filter and list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await overrideProfile(page, localePatch('id'));
  await signIn(page, 'finance@acme.test');
  await page.goto(`/finance/receivables?status=Paid&q=${encodeURIComponent(SEEDED_PAID_INVOICE_NUMBER)}`);
  const statusSelect = page.getByRole('combobox', { name: 'Filter berdasarkan status', exact: true });
  await expect(statusSelect).toBeVisible();
  await expect(statusSelect.locator('option[value="Paid"]')).toContainText('Lunas');
  await expect(page.locator('[data-slot="badge"]', { hasText: 'Lunas' }).first()).toBeVisible();
});

test('E12-REQ-03 Finance finds one received payment in tab, list row and record header, all reading Diterima', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await overrideProfile(page, localePatch('id'));
  await signIn(page, 'finance@acme.test');

  await page.goto('/finance/receivables?view=payments');
  const receivedTab = page.getByRole('tab', { name: 'Diterima', exact: true });
  await expect(receivedTab).toBeVisible();
  await receivedTab.click();
  await page.getByRole('searchbox', { name: 'Cari pembayaran' }).fill(SEEDED_RECEIVED_PAYMENT_NUMBER);

  const paymentRow = page.locator('tbody tr', { hasText: SEEDED_RECEIVED_PAYMENT_NUMBER }).first();
  await expect(paymentRow).toBeVisible();
  await expect(paymentRow.locator('[data-slot="badge"]', { hasText: 'Diterima' })).toBeVisible();

  await page.goto(`/incoming-payments/${SEEDED_RECEIVED_PAYMENT_ID}`);
  const paymentHeader = page.getByTestId('record-header');
  await expect(paymentHeader).toBeVisible();
  await expect(page.getByRole('main')).toHaveCount(1); // #2087: one main landmark, the shell's
  await expect(paymentHeader.locator('[data-slot="badge"]', { hasText: 'Diterima' })).toBeVisible();
});

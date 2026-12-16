import type { Locator, Page } from '@playwright/test';
import { exactly, pickComboboxOption } from '../helpers';
import type { BillingFixture } from './billingFixture';
import { openContractWork } from './contractWork';

/** Choose the work order a new progress claim bills, through the searchable "Bills" picker (an option reads "<number> — <title>"). */
export async function pickClaimScope(form: Locator, page: Page, fx: Pick<BillingFixture, 'workOrderNumber'>) {
  await pickComboboxOption(form, page, /^(Bills|Menagih)$/i, exactly(fx.workOrderNumber));
}

/** Same journey as raiseClaimAndOpen in billingFixture.ts, with the Bills field driven as a combobox. */
export async function raiseClaimAndOpenViaPicker(page: Page, fx: BillingFixture, qty: string): Promise<void> {
  await openContractWork(page, `/projects/${fx.projectId}/contract`);
  await page.getByRole('button', { name: /new claim|tagihan baru/i }).click();
  const form = page.getByRole('dialog');
  await pickClaimScope(form, page, fx);
  await form.getByLabel(/SURVEY/).fill(qty);
  await form.getByRole('button', { name: /create claim|buat tagihan/i }).click();
  const evidence = page.getByRole('dialog');
  await evidence.getByRole('button', { name: /^(close|tutup|cancel|batal|skip|lewati)/i }).first().click();
  await page.getByRole('button', { name: /open progress claim|buka tagihan progres/i }).click();
}

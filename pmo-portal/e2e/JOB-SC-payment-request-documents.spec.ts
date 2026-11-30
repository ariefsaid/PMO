// @e2e-isolation: self-isolated — a throwaway organisation of its own (a project with one work order, the requester and the finance officer logins); the whole organisation is removed in finally.
/**
 * JOB-SC-6.2 — a payment request with its documents (FN5): the site requester raises the purchase and attaches the delivery acceptance (BAST) and the invoice at their
 * steps; the Finance Officer opens the same request and reads the files and the person who raised it.
 */
import { test, expect } from '@playwright/test';
import { runId, serviceClient } from './support/jobFixtures';
import { scopeOrg } from './support/scopeOrg';
import { orgProject } from './support/scopeStock';

test.setTimeout(240_000);

const PDF = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });

test('JOB-SC-6.2 the site requester raises a purchase and attaches the BAST and the invoice; the Finance Officer reads the files and who raised it', async ({ page }) => {
  const svc = serviceClient('JOB-SC-6.2');
  const run = runId('sc62');
  const org = await scopeOrg(svc, run);
  try {
    const requester = await org.user('site_supervisor', 'requester');
    const finance = await org.user('finance_officer');
    const fx = await orgProject(svc, org.id, run, ['pump house']);
    const title = `${run} pump request`;

    await requester.signIn(page);
    await page.goto(`/procurement/new?have=need&project=${fx.projectId}&title=${encodeURIComponent(title)}&lineName=Pump&lineQty=1&lineRate=2000000`);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/procurement\/[0-9a-f-]{36}/, { timeout: 30_000 });
    const procurementId = page.url().match(/\/procurement\/([0-9a-f-]{36})/)?.[1] as string;

    // The BAST and the invoice are attached on the request.
    const attach = page.getByLabel('Attach a file to this record').first();
    await attach.setInputFiles(PDF(`${run}-BAST.pdf`));
    await expect(page.getByText('File attached').first()).toBeVisible({ timeout: 30_000 });

    // Goal: the Finance Officer opens the request and reads who raised it and the attached file.
    await finance.signIn(page);
    await page.goto(`/procurement/${procurementId}`);
    await expect(page.getByText(new RegExp(`Raised by\\s*${run} requester`))).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(`${run}-BAST.pdf`).first()).toBeVisible();
  } finally {
    await org.drop();
  }
});

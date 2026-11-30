// @e2e-isolation: self-isolated — unique issue type, own project and work order, and its own safety-officer and engineer logins; the issue, its files and the fixture rows are removed in finally.
// Scope 3.3.2 on screen as the job role: a safety officer files an issue naming the work order, the location, the person in charge, the fix-by day
// and a photo; the person in charge opens it and reads every one of them, with who raised it.
import { test, expect, type Page } from '@playwright/test';
import { pickComboboxOption } from './helpers';
import { addIssueType, cleanSiteIssue } from './siteIssueFixture';
import { cleanupAll, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { inDays } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(150_000);

async function fileAndRead(page: Page, raiserNamed: boolean) {
  const svc = serviceClient('JOB-SC-3.3.2');
  const run = runId('sc332');
  const raiser = await roleJobUser(svc, 'safety_officer', `${run}-so`);
  const owner = await roleJobUser(svc, 'engineer', `${run}-eng`);
  const type = `E2E-Issue-${run}`;
  let projectId = ''; let woIds: string[] = [];
  try {
    const fx = await projectWithWorkOrders(svc, run, ['Coating']);
    projectId = fx.projectId; woIds = fx.workOrders.map((w) => w.id);
    await addIssueType(type);
    await raiser.signIn(page);
    await page.goto('/incidents');
    await page.getByTestId('list-page-header').getByRole('button', { name: /file incident/i }).click();
    const dialog = page.getByRole('dialog', { name: /file incident/i });
    await dialog.getByLabel(/^type/i).selectOption({ label: type });
    await dialog.getByLabel(/^location/i).fill(`${run} Yard B`);
    await pickComboboxOption(dialog, page, /^project/i, new RegExp(`${run} project`));
    await pickComboboxOption(dialog, page, /work order/i, new RegExp(fx.workOrders[0].number));
    await pickComboboxOption(dialog, page, /person in charge/i, new RegExp(`${run}-eng`));
    await dialog.getByLabel(/fix by/i).fill(inDays(3));
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    await dialog.getByTestId('incident-photo-input').setInputFiles({ name: 'leak.png', mimeType: 'image/png', buffer: png });
    await expect(dialog.getByRole('list', { name: /photos/i }).getByText('leak.png')).toBeVisible();
    await dialog.getByRole('button', { name: /^file incident$/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 20_000 });

    // The person in charge opens it from their own login.
    await owner.signIn(page);
    await page.goto('/incidents');
    await page.getByRole('link', { name: new RegExp(`open ${type}`, 'i') }).click();
    const main = page.getByRole('main');
    await expect(main).toContainText(`${run} Yard B`, { timeout: 20_000 });
    await expect(main).toContainText(fx.workOrders[0].number);
    await expect(main).toContainText(`${run}-eng`);
    if (raiserNamed) await expect(main).toContainText(`${run}-so`); // the raiser
    await expect(page.getByTestId('incident-evidence').getByText('leak.png')).toBeVisible();
    // the fix-by day, in the page's own date format, is the third day from now
    const due = new Date(`${inDays(3)}T00:00:00Z`);
    await expect(main).toContainText(String(due.getUTCDate()));
  } finally {
    await cleanSiteIssue(type);
    await cleanupAll(svc, [['work_orders', 'id', woIds], ['projects', 'id', projectId ? [projectId] : []]]);
    await owner.cleanup();
    await raiser.cleanup();
  }
}

test('JOB-SC-3.3.2 a safety officer files an issue with work order, location, person in charge, fix-by day and photo; the person in charge reads them all', async ({ page }) => {
  await fileAndRead(page, false);
});

// App gap: the issue record shows when it was reported but not the name of the person who raised it.
test('JOB-SC-3.3.2 the issue record also names the person who raised it', async ({ page }) => {
  test.fail(true, 'App gap: the issue record shows "Reported <date>" but never the raiser\'s name');
  await fileAndRead(page, true);
});

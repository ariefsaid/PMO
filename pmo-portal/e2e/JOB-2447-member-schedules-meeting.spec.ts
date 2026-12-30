// @e2e-isolation: self-isolated — creates uniquely named meetings and deletes them in afterEach; no seed row is changed.
/** #2447 — goal: a member who may create meetings schedules one and lands on it, on a desktop and on a phone. Leaving first
 *  is the breadcrumb on a desktop and the one back link on a phone, and both ask before typed input is lost. */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { need, ok, serviceClient, uniq } from './support/jobFixtures';

const admin = serviceClient('JOB-2447-MTG');
let title = '';

test.afterEach(async () => {
  if (!title) return;
  const ids = need('meetings', await admin.from('meetings').select('id').eq('title', title)).map((m) => m.id as string);
  if (ids.length) {
    ok('attendees cleanup', await admin.from('meeting_attendees').delete().in('meeting_id', ids));
    ok('meetings cleanup', await admin.from('meetings').delete().in('id', ids));
  }
  title = '';
});

for (const { name, width, height, phone } of [
  { name: 'desktop', width: 1440, height: 900, phone: false },
  { name: 'phone', width: 390, height: 844, phone: true },
]) {
  test(`JOB-2447-MTG a member leaves and then schedules a meeting on a ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    title = `Weekly coordination ${uniq()}`;
    await page.setViewportSize({ width, height });
    await signIn(page, 'engineer@acme.test');

    // Leave with typed input: one way back at this width, and it asks first.
    await page.goto('/meetings/new');
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Half typed');
    const back = page.getByRole('button', { name: 'Back to Meetings' });
    const parentLink = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Meetings' });
    if (phone) {
      await expect(parentLink).toHaveCount(0);
      await back.click();
    } else {
      await expect(back).toHaveCount(0);
      await parentLink.click();
    }
    await page.getByRole('alertdialog', { name: 'Discard your changes?' }).getByRole('button', { name: 'Discard' }).click();
    await expect(page).toHaveURL(/\/meetings(\?.*)?$/);

    // Schedule it.
    await page.goto('/meetings/new');
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
    await page.getByTestId('form-bar').getByRole('button', { name: 'Save meeting' }).click();

    await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}$/i, { timeout: 15_000 });
    await expect(page.getByTestId('record-header')).toContainText(title);
    const saved = need('meeting', await admin.from('meetings').select('id').eq('title', title).single());
    expect(page.url()).toContain(saved.id);
  });
}

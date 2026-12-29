// @e2e-isolation: self-isolated — disposable organisation, project, 45 catalogue items and job-role logins; the organisation is removed in finally.
/**
 * #3851 picture 5: the Lead Engineer finds one rate by a word of the item's name in a catalogue of 45 items (three pages of 20).
 * The matching item sits on page 3. The search runs on the server, the item shows once with all its locations, and clearing the
 * search brings page 1 back.
 */
import { test, expect } from '@playwright/test';
import { need, ok, serviceClient } from './support/jobFixtures';
import { waitForFonts } from './helpers';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);

test('JOB-3851 the lead engineer finds one rate by name on a later page and clears the search', async ({ page }) => {
  const db = serviceClient('JOB-3851-rates');
  const org = need('org', await db.from('organizations').insert({ name: `Rate search ${crypto.randomUUID()}`, built_in_roles_enabled: true }).select('id').single());
  const lead = await createJobRoleUser(db, org.id, 'lead_engineer');
  const manager = await createJobRoleUser(db, org.id, 'project_manager');
  try {
    const project = need('project', await db.from('projects').insert({
      org_id: org.id, name: 'Rate search project', status: 'Ongoing Project', currency: 'USD', contract_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, project_manager_id: manager.id,
    }).select('id').single());
    const code = (n: number) => `RC-${String(n).padStart(3, '0')}`;
    const items = need('items', await db.from('rate_catalogue_items').insert(Array.from({ length: 45 }, (_, i) => ({
      org_id: org.id, project_id: project.id, item_code: code(i + 1), description: i === 44 ? 'Black sand backfill' : `Catalogue work ${i + 1}`, unit: 'm3',
    }))).select('id, item_code'));
    const variants = need('locations', await db.from('rate_catalogue_variants').insert([
      { org_id: org.id, project_id: project.id, name: 'Remote location' }, { org_id: org.id, project_id: project.id, name: 'Coastal location' },
    ]).select('id'));
    const target = items.find((item) => item.item_code === code(45));
    if (!target) throw new Error('The fixture item was not returned');
    ok('rates', await db.from('rate_catalogue_rates').insert(variants.map((variant, i) => ({
      org_id: org.id, item_id: target.id, variant_id: variant.id, rate: 100 + i * 10, effective_from: '2026-01-01',
    }))));

    // RC-001 has twelve yearly rates at one location: two more than the list shows first.
    ok('yearly rates', await db.from('rate_catalogue_rates').insert(Array.from({ length: 12 }, (_, i) => ({
      org_id: org.id, item_id: items.find((item) => item.item_code === code(1))!.id, variant_id: variants[0].id, rate: 200 + i, effective_from: `${2014 + i}-01-01`,
    }))));

    await lead.signIn(page);
    await page.goto(`/projects/${project.id}/contract`);
    await page.getByRole('button', { name: 'Rate catalogue', exact: true }).click();
    const catalogue = page.getByRole('region', { name: 'Rate catalogue' });
    await expect(catalogue.getByText('45 items · showing 1–20')).toBeVisible({ timeout: 30_000 });
    await expect(catalogue.getByRole('rowheader', { name: /RC-045/ })).toHaveCount(0);

    await catalogue.getByRole('searchbox', { name: 'Search by item code or name' }).fill('black sand');
    await expect(catalogue.getByText('1 of 45 items match · showing 1–1')).toBeVisible({ timeout: 30_000 });
    await expect(catalogue.getByRole('rowheader', { name: /RC-045/ })).toHaveCount(1);
    await expect(catalogue.getByTestId('rate-line')).toHaveCount(2);
    // The location name stays on one line beside its rate, in the desktop panel and on a phone.
    for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(size);
      await waitForFonts(page);
      await expect.poll(async () => (await catalogue.getByText('Remote location', { exact: true }).first().boundingBox())?.height ?? 999).toBeLessThan(30);
    }

    await catalogue.getByRole('searchbox', { name: 'Search by item code or name' }).fill('');
    await expect(catalogue.getByText('45 items · showing 1–20')).toBeVisible({ timeout: 30_000 });
    await expect(catalogue.getByRole('rowheader', { name: /RC-001/ })).toBeVisible();

    // The newest rate shows first. The older ones open with "Older rates", and "Newest rates" goes back.
    await expect(catalogue.getByTestId('rate-line')).toHaveCount(10);
    await expect(catalogue.getByTestId('rate-line').first()).toContainText('$211.00');
    await catalogue.getByRole('button', { name: 'Older rates' }).click();
    await expect(catalogue.getByTestId('rate-line')).toHaveCount(2, { timeout: 30_000 });
    await expect(catalogue.getByTestId('rate-line').last()).toContainText('$200.00');
    await catalogue.getByRole('button', { name: 'Newest rates' }).click();
    await expect(catalogue.getByTestId('rate-line').first()).toContainText('$211.00', { timeout: 30_000 });
  } finally { removeJobOrganization(org.id); await lead.remove(); await manager.remove(); }
});

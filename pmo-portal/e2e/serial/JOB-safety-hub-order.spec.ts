// @e2e-isolation: serial — enables the organisation-wide safety switch and restores it after the journey.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { SEED_PASSWORD } from '../helpers';
import { clearFeatureOverride } from './_orgFeatureHelpers';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';

test('a safety officer changes the summary month and opens the client view', async ({ page }) => {
  const svc = serviceClient('JOB-safety-hub-order');
  const officer = await roleJobUser(svc, 'safety_officer', runId('safety-hub'), 'Engineer');
  let before: boolean | undefined;
  let featureBefore: boolean | null = null;
  let featureChanged = false;
  const operator = createClient(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321', process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? '', { auth: { persistSession: false } });
  try {
    const org = need('read safety switch', await svc.from('organizations').select('safety_records_enabled').eq('id', ORG_ID).single());
    before = org.safety_records_enabled;
    ok('enable safety', await svc.from('organizations').update({ safety_records_enabled: true }).eq('id', ORG_ID));
    const feature = await svc.from('org_features').select('enabled').eq('org_id', ORG_ID).eq('feature_key', 'incidents').maybeSingle();
    if (feature.error) throw feature.error;
    featureBefore = feature.data?.enabled ?? null;
    const login = await operator.auth.signInWithPassword({ email: 'operator@pmo.test', password: SEED_PASSWORD });
    if (login.error) throw login.error;
    ok('enable incidents', await operator.rpc('operator_toggle_feature', { p_org_id: ORG_ID, p_key: 'incidents', p_enabled: true }));
    featureChanged = true;
    await officer.signIn(page);
    await page.goto('/safety');
    await expect(page.getByTestId('safety-figures')).toBeVisible();
    const incidentLink = page.getByTestId('safety-open-incidents').getByRole('link', { name: /open incidents/i });
    await expect(incidentLink).toContainText(/\d+/);
    await incidentLink.click();
    await expect(page).toHaveURL(/\/incidents/);
    await expect(page.getByRole('heading', { name: 'Incidents', exact: true })).toBeVisible();
    await page.goto('/safety');
    const month = page.getByLabel('Month');
    await month.fill('2025-03-01');
    await month.blur();
    await expect(page.getByTestId('safety-figures')).toBeVisible();
    await page.getByTestId('safety-client-view').click();
    await expect(page).toHaveURL(/view=client/);
    await expect(page.getByTestId('safety-figures')).toBeVisible();
    await expect(page.getByLabel('Month')).toHaveValue(/Mar|2025-03-01/i);
    await expect(page.getByRole('combobox', { name: 'Project' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();
  } finally {
    try {
      if (featureChanged && featureBefore === null) await clearFeatureOverride('incidents');
      else if (featureChanged) ok('restore incident override', await operator.rpc('operator_toggle_feature', { p_org_id: ORG_ID, p_key: 'incidents', p_enabled: featureBefore! }));
      if (before !== undefined) ok('restore safety switch', await svc.from('organizations').update({ safety_records_enabled: before }).eq('id', ORG_ID));
    } finally {
      await officer.cleanup();
    }
  }
});

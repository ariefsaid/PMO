// @e2e-isolation: self-isolated — creates its own project with a two-rate catalogue item; deletes it (and its lines) in afterEach.
// JOB-PC10 (project control): two rates per item, by area. A catalogue item carries a remote and a non-remote rate; adding it as a contract line
// at the remote location takes the remote rate. PARTLY LANDED: the location is chosen on the line, there is no "area of the work order" field yet.
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { pickComboboxOption } from './helpers';
import { cleanupAll, need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

let admin: SupabaseClient;
let projectId = '';
let pcm: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.afterEach(async () => {
  if (!admin) return;
  await cleanupAll(admin, [['boq_items', 'project_id', projectId ? [projectId] : []]]);
  // Catalogue rows and the project go together (the project FK cascades the catalogue).
  await cleanupAll(admin, [['projects', 'id', projectId ? [projectId] : []]]);
  projectId = '';
  await pcm?.cleanup();
  pcm = undefined;
});

// 3.1.4 / 3.1.5: the project control manager (the chart's PC, who sets contract items on the work order) does the job; no access-level login.
test('JOB-PC10 a catalogue line added at the remote location takes the remote rate', async ({ page }) => {
  admin = serviceClient('JOB-PC10');
  const run = runId('JOBPC10');
  pcm = await roleJobUser(admin, 'project_control_manager', `${run}-pcm`);
  projectId = need('project', await admin.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
  const remote = need('remote', await admin.from('rate_catalogue_variants').insert({ org_id: ORG_ID, project_id: projectId, name: 'Remote' }).select('id').single()).id;
  const nonRemote = need('non-remote', await admin.from('rate_catalogue_variants').insert({ org_id: ORG_ID, project_id: projectId, name: 'Non-remote', is_default: true }).select('id').single()).id;
  const item = need('item', await admin.from('rate_catalogue_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: `${run}-WELD`, description: `${run} butt weld`, unit: 'inch' }).select('id').single()).id;
  ok('rates', await admin.from('rate_catalogue_rates').insert([
    { org_id: ORG_ID, item_id: item, variant_id: remote, rate: 120, effective_from: '2026-01-01' },
    { org_id: ORG_ID, item_id: item, variant_id: nonRemote, rate: 100, effective_from: '2026-01-01' },
  ]));

  await pcm.signIn(page);
  await page.goto(`/projects/${projectId}/contract`);
  await page.getByRole('button', { name: 'Edit lines' }).click({ timeout: 30_000 });
  await page.getByRole('button', { name: /^add line$/i }).click();
  const dialog = page.getByRole('dialog');
  await pickComboboxOption(dialog, page, /catalogue item/i, new RegExp(`${run}-WELD`));
  await dialog.getByLabel(/^location/i).selectOption({ label: 'Remote' });
  await expect(dialog.getByText(/Rate:.*120\.00/)).toBeVisible();
  await dialog.getByLabel(/^(item code|erp item)/i).fill(`${run}-WELD`);
  await dialog.getByLabel('Description').fill('Butt weld');
  await dialog.getByLabel('Unit').fill('inch');
  await dialog.getByLabel(/quantity/i).fill('10');
  await dialog.getByRole('button', { name: /save line/i }).click();
  // The saved line carries the remote rate, not the non-remote one.
  await expect.poll(async () => (await admin.from('boq_items').select('id').eq('project_id', projectId)).data?.length, { timeout: 20_000 }).toBe(1);
  const line = need('line', await admin.from('boq_items').select('rate, catalogue_variant_id').eq('project_id', projectId).single());
  expect(Number(line.rate)).toBe(120);
  expect(line.catalogue_variant_id).toBe(remote);
});

// 3.1.5: rates carry dates. The line takes the rate in effect today: a newer past rate replaces the old one, a rate that starts later is not used.
test('JOB-PC10 a catalogue line takes the rate in effect today, not an older or a future-dated one', async ({ page }) => {
  admin = serviceClient('JOB-PC10-dated');
  const run = runId('JOBPC10D');
  pcm = await roleJobUser(admin, 'project_control_manager', `${run}-pcm`);
  projectId = need('project', await admin.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
  const variant = need('variant', await admin.from('rate_catalogue_variants').insert({ org_id: ORG_ID, project_id: projectId, name: 'Standard', is_default: true }).select('id').single()).id;
  const item = need('item', await admin.from('rate_catalogue_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: `${run}-PIPE`, description: `${run} pipe`, unit: 'm' }).select('id').single()).id;
  ok('rates', await admin.from('rate_catalogue_rates').insert([
    { org_id: ORG_ID, item_id: item, variant_id: variant, rate: 100, effective_from: '2026-01-01' },
    { org_id: ORG_ID, item_id: item, variant_id: variant, rate: 140, effective_from: '2026-06-01' },
    { org_id: ORG_ID, item_id: item, variant_id: variant, rate: 190, effective_from: '2099-01-01' },
  ]));

  await pcm.signIn(page);
  await page.goto(`/projects/${projectId}/contract`);
  await page.getByRole('button', { name: 'Edit lines' }).click({ timeout: 30_000 });
  await page.getByRole('button', { name: /^add line$/i }).click();
  const dialog = page.getByRole('dialog');
  await pickComboboxOption(dialog, page, /catalogue item/i, new RegExp(`${run}-PIPE`));
  await expect(dialog.getByText(/Rate:.*140\.00/)).toBeVisible();
  await dialog.getByLabel(/^(item code|erp item)/i).fill(`${run}-PIPE`);
  await dialog.getByLabel('Description').fill('Pipe');
  await dialog.getByLabel('Unit').fill('m');
  await dialog.getByLabel(/quantity/i).fill('10');
  await dialog.getByRole('button', { name: /save line/i }).click();
  await expect.poll(async () => (await admin.from('boq_items').select('rate').eq('project_id', projectId)).data?.[0]?.rate, { timeout: 20_000 }).toBe(140);
});

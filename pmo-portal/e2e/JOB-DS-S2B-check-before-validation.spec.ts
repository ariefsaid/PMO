// @e2e-isolation: self-isolated — its own organisation, role logins, foreman, project, work order and contract line; the check step is an organisation setting; deletes the organisation and its users in finally
/**
 * JOB-DS-S2B the check step (REQ-13 to REQ-20, REQ-43). The administrator turns the step on in the settings.
 * Wati (site supervisor) sends 36 m with the paper-form photo. Sari (engineer) opens "Waiting for check", corrects the quantity to 34
 * with a reason and marks the report as checked. Budi (project control manager) sees what changed and validates. Revenue uses 34 m.
 * With the step off, no screen shows a word of the check. Screens are drawn in Indonesian, desktop and phone, into DS_SHOTS_DIR.
 * Written for the test box.
 */
import { mkdirSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { pickComboboxOption, exactly } from './helpers';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';
import { chooseStatus } from './support/statusFilter';
import { asUser, call } from './support/dsrFixtures';
import { inDays, orgToday } from './support/jobJourney';

test.setTimeout(420_000);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const CHECK_WORDS = /waiting for check|marked as checked|checked quantity|checked by|check before validation|checker/i;

test('JOB-DS-S2B the typist sends 36 m, the checker corrects it to 34 m with a reason, the validator validates and revenue uses 34 m', async ({ page }, testInfo) => {
  const svc = serviceClient('JOB-DS-S2B');
  const run = runId('s2b');
  const org = need('organisation', await svc.from('organizations').insert({
    name: `Check step ${run}`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const admin = await jobRoleUser({ service: svc, org: org.id, jobRole: 'administrator', displayName: 'Ada Admin', run: runId('s2b-admin') });
  const wati = await jobRoleUser({ service: svc, org: org.id, jobRole: 'site_supervisor', displayName: 'Wati Typist', run: runId('s2b-wati') });
  const sari = await jobRoleUser({ service: svc, org: org.id, jobRole: 'engineer', displayName: 'Sari Checker', run: runId('s2b-sari') });
  const budi = await jobRoleUser({ service: svc, org: org.id, jobRole: 'project_control_manager', displayName: 'Budi Validator', run: runId('s2b-budi') });
  const shots = process.env.E2E_SHOTS_DIR ?? process.env.DS_SHOTS_DIR ?? testInfo.outputDir;
  mkdirSync(shots, { recursive: true });
  const shoot = async (name: string) => {
    for (const vp of [{ n: 'desktop', width: 1440, height: 900 }, { n: 'phone', width: 390, height: 844 }]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${shots}/${vp.n}-${name}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  try {
    const project = need('project', await svc.from('projects').insert({
      org_id: org.id, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single());
    const wo = need('work order', await svc.from('work_orders').insert({
      org_id: org.id, project_id: project.id, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    const boq = need('boq item', await svc.from('boq_items').insert({
      org_id: org.id, project_id: project.id, item_code: 'D-1', description: 'Weld joints', unit: 'm', quantity: 1000, rate: 5,
    }).select('id').single());
    ok('allocation', await svc.from('work_order_lines').insert({ org_id: org.id, work_order_id: wo.id, boq_item_id: boq.id, quantity: 1000 }));
    need('foreman', await svc.from('people').insert({ org_id: org.id, kind: 'own', name: `${run} Foreman` }).select('id').single());

    // 1. The administrator turns the step on.
    await admin.signIn(page);
    await page.goto('/administration/projects#projects-site');
    const stepSwitch = page.getByRole('switch', { name: 'A second person checks every report before it is validated' });
    await expect(stepSwitch).toBeVisible({ timeout: 20_000 });
    await stepSwitch.click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(async () => (await svc.from('organizations').select('daily_report_check_step').eq('id', org.id).single()).data?.daily_report_check_step, { timeout: 20_000 }).toBe(true);

    // 2. Wati writes 36 m, adds the paper-form photo and sends the report.
    await wati.signIn(page);
    await page.goto('/site-reports');
    await page.getByRole('button', { name: 'New report' }).first().click();
    await pickComboboxOption(page, page, /^Project/, exactly(`${run} project`), `${run} project`);
    await pickComboboxOption(page, page, /^Work order/, exactly(`${run} pipe run`), `${run} pipe run`);
    await pickComboboxOption(page, page, /^Foreman/, exactly(`${run} Foreman`), `${run} Foreman`);
    await page.getByRole('button', { name: 'Start report' }).click();
    await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    const reportId = page.url().split('/').pop()!;
    await page.getByRole('button', { name: 'Add progress' }).click();
    await pickComboboxOption(page, page, /^Contract item/, exactly('Weld joints'), 'D-1');
    await page.getByLabel(/^(Checked quantity|Quantity done)/).fill('36');
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('dsr-photos')).toContainText('paper-form.png', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 15_000 });

    const lineOf = async () => {
      const r = await svc.from('dsr_progress_lines').select('quantity, reported_quantity, frozen_amount').eq('report_id', reportId).single();
      if (r.error) throw new Error('line: ' + r.error.message);
      return r.data;
    };

    // 3. Sari opens the waiting list, corrects the quantity with a reason and marks the report as checked.
    await sari.signIn(page);
    await page.goto('/site-reports');
    await chooseStatus(page, /^Waiting for check/);
    await expect(page.getByText(`${run} Foreman`).first()).toBeVisible({ timeout: 20_000 });
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 15_000 });
    await page.getByLabel('Checked quantity, Weld joints').fill('34');
    await page.getByTestId('dsr-check-reason').fill('The paper form says 34 m');
    await shoot('check-mode');
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });
    const checked = await lineOf();
    expect(Number(checked.reported_quantity)).toBe(36);
    expect(Number(checked.quantity)).toBe(34);

    // 4. Budi sees what the checker changed and validates.
    await budi.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-checker-notice')).toContainText('Sari Checker', { timeout: 15_000 });
    await expect(page.getByTestId('dsr-checker-notice')).toContainText('The paper form says 34 m');
    await expect(page.getByTestId('dsr-read-reported-0')).toContainText('36');
    await expect(page.getByTestId('dsr-read-checked-0')).toContainText('34');
    await shoot('validate');
    await page.getByRole('button', { name: 'Validate' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 15_000 });
    const done = await lineOf();
    expect(Number(done.frozen_amount)).toBe(170);
    expect(Number(done.reported_quantity)).toBe(36);

    // 5. The same screens in Indonesian.
    ok('locale', await svc.from('profiles').update({ locale: 'id', number_locale: 'id-ID' }).in('id', [wati.id, sari.id, budi.id, admin.id]));
    await budi.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-checker-notice')).toBeVisible({ timeout: 20_000 });
    await shoot('id-validated');
    await admin.signIn(page);
    await page.goto('/administration/projects#projects-site');
    await expect(page.getByTestId('daily-report-steps')).toBeVisible({ timeout: 20_000 });
    await shoot('id-settings');
  } finally {
    try { removeJobOrganization(org.id); } catch (err) { console.error(err); }
    for (const u of [wati, sari, budi, admin]) { try { await u.cleanup(); } catch (err) { console.error(err); } }
  }
});

test('JOB-DS-S2B with the step off no screen shows a word of the check except the setting itself', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-off');
  const run = runId('s2boff');
  const org = need('organisation', await svc.from('organizations').insert({
    name: `Step off ${run}`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const admin = await jobRoleUser({ service: svc, org: org.id, jobRole: 'administrator', displayName: 'Ada Admin', run: runId('s2boff-admin') });
  const wati = await jobRoleUser({ service: svc, org: org.id, jobRole: 'site_supervisor', displayName: 'Wati Typist', run: runId('s2boff-wati') });
  const budi = await jobRoleUser({ service: svc, org: org.id, jobRole: 'project_control_manager', displayName: 'Budi Validator', run: runId('s2boff-budi') });
  const bodyHasNoCheck = async (p: Page) => {
    const text = await p.locator('body').innerText();
    expect(text).not.toMatch(CHECK_WORDS);
  };
  try {
    const project = need('project', await svc.from('projects').insert({
      org_id: org.id, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single());
    const wo = need('work order', await svc.from('work_orders').insert({
      org_id: org.id, project_id: project.id, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    const boq = need('boq item', await svc.from('boq_items').insert({
      org_id: org.id, project_id: project.id, item_code: 'D-1', description: 'Weld joints', unit: 'm', quantity: 1000, rate: 5,
    }).select('id').single());
    ok('allocation', await svc.from('work_order_lines').insert({ org_id: org.id, work_order_id: wo.id, boq_item_id: boq.id, quantity: 1000 }));
    need('foreman', await svc.from('people').insert({ org_id: org.id, kind: 'own', name: `${run} Foreman` }).select('id').single());

    await wati.signIn(page);
    await page.goto('/site-reports');
    await expect(page.getByRole('button', { name: 'New report' }).first()).toBeVisible({ timeout: 20_000 });
    await bodyHasNoCheck(page);
    await page.getByRole('button', { name: 'New report' }).first().click();
    await pickComboboxOption(page, page, /^Project/, exactly(`${run} project`), `${run} project`);
    await pickComboboxOption(page, page, /^Work order/, exactly(`${run} pipe run`), `${run} pipe run`);
    await pickComboboxOption(page, page, /^Foreman/, exactly(`${run} Foreman`), `${run} Foreman`);
    await page.getByRole('button', { name: 'Start report' }).click();
    await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    const reportId = page.url().split('/').pop()!;
    await page.getByRole('button', { name: 'Add progress' }).click();
    await pickComboboxOption(page, page, /^Contract item/, exactly('Weld joints'), 'D-1');
    await page.getByLabel(/^(Checked quantity|Quantity done)/).fill('36');
    await page.getByRole('button', { name: 'Done' }).click();
    await bodyHasNoCheck(page);
    await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('dsr-photos')).toContainText('paper-form.png', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });
    await bodyHasNoCheck(page);

    await budi.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByRole('button', { name: 'Validate' })).toBeVisible({ timeout: 15_000 });
    await bodyHasNoCheck(page);
    await page.goto('/site-reports');
    await expect(page.getByText(`${run} Foreman`).first()).toBeVisible({ timeout: 20_000 });
    await bodyHasNoCheck(page);

    // The setting itself is the one place that names the check.
    await admin.signIn(page);
    await page.goto('/administration/projects#projects-site');
    await expect(page.getByRole('switch', { name: 'A second person checks every report before it is validated' })).toBeVisible({ timeout: 20_000 });
  } finally {
    try { removeJobOrganization(org.id); } catch (err) { console.error(err); }
    for (const u of [wati, budi, admin]) { try { await u.cleanup(); } catch (err) { console.error(err); } }
  }
});

test('JOB-DS-S2B the checker returns the report with a reason, the typist sees it and resubmits it to the check', async ({ page }, testInfo) => {
  const svc = serviceClient('JOB-DS-S2B-return');
  const run = runId('s2bret');
  const org = need('organisation', await svc.from('organizations').insert({
    name: `Check return ${run}`, default_currency: 'USD', built_in_roles_enabled: true, daily_report_check_step: true,
  }).select('id').single());
  const wati = await jobRoleUser({ service: svc, org: org.id, jobRole: 'site_supervisor', displayName: 'Wati Typist', run: runId('s2bret-wati') });
  const sari = await jobRoleUser({ service: svc, org: org.id, jobRole: 'engineer', displayName: 'Sari Checker', run: runId('s2bret-sari') });
  const shots = process.env.E2E_SHOTS_DIR ?? process.env.DS_SHOTS_DIR ?? testInfo.outputDir;
  mkdirSync(shots, { recursive: true });
  const shoot = async (name: string) => {
    for (const vp of [{ n: 'desktop', width: 1440, height: 900 }, { n: 'phone', width: 390, height: 844 }]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${shots}/${vp.n}-${name}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  try {
    const project = need('project', await svc.from('projects').insert({
      org_id: org.id, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single());
    const wo = need('work order', await svc.from('work_orders').insert({
      org_id: org.id, project_id: project.id, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    const boq = need('boq item', await svc.from('boq_items').insert({
      org_id: org.id, project_id: project.id, item_code: 'D-1', description: 'Weld joints', unit: 'm', quantity: 1000, rate: 5,
    }).select('id').single());
    ok('allocation', await svc.from('work_order_lines').insert({ org_id: org.id, work_order_id: wo.id, boq_item_id: boq.id, quantity: 1000 }));
    need('foreman', await svc.from('people').insert({ org_id: org.id, kind: 'own', name: `${run} Foreman` }).select('id').single());

    await wati.signIn(page);
    await page.goto('/site-reports');
    await page.getByRole('button', { name: 'New report' }).first().click();
    await pickComboboxOption(page, page, /^Project/, exactly(`${run} project`), `${run} project`);
    await pickComboboxOption(page, page, /^Work order/, exactly(`${run} pipe run`), `${run} pipe run`);
    await pickComboboxOption(page, page, /^Foreman/, exactly(`${run} Foreman`), `${run} Foreman`);
    await page.getByRole('button', { name: 'Start report' }).click();
    await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    const reportId = page.url().split('/').pop()!;
    await page.getByRole('button', { name: 'Add progress' }).click();
    await pickComboboxOption(page, page, /^Contract item/, exactly('Weld joints'), 'D-1');
    await page.getByLabel(/^(Checked quantity|Quantity done)/).fill('36');
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('dsr-photos')).toContainText('paper-form.png', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 15_000 });

    // The checker changes the quantity, writes a reason and returns the report.
    ok('locale', await svc.from('profiles').update({ locale: 'id', number_locale: 'id-ID' }).in('id', [wati.id, sari.id]));
    await sari.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    await page.getByLabel('Jumlah dicek, Weld joints').fill('34');
    await page.getByTestId('dsr-check-reason').fill('Foto formulir terpotong');
    await shoot('id-check-mode');
    await page.getByRole('button', { name: 'Tindakan laporan' }).click();
    await page.getByRole('menuitem', { name: 'Kembalikan', exact: true }).click();
    await page.getByRole('dialog').getByRole('textbox').fill('Foto formulir terpotong');
    await page.getByRole('dialog').getByRole('button', { name: 'Kembalikan', exact: true }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'returned', { timeout: 15_000 });

    // The typist reads who returned it and why, then resubmits it to the check.
    await wati.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-returned')).toContainText('Sari Checker', { timeout: 20_000 });
    await expect(page.getByTestId('dsr-returned')).toContainText('Foto formulir terpotong');
    await shoot('id-returned');
    await page.getByRole('button', { name: 'Kirim ulang' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 15_000 });
  } finally {
    try { removeJobOrganization(org.id); } catch (err) { console.error(err); }
    for (const u of [wati, sari]) { try { await u.cleanup(); } catch (err) { console.error(err); } }
  }
});

/** A disposable organisation with the check step on, four people, one contract item at rate 5 and a report of 36 m that waits for its check. */
async function seedWaitingReport(svc: ReturnType<typeof serviceClient>, page: Page, tag: string, step = true, second = false, withForeman = true) {
  const run = runId(tag);
  const org = need('organisation', await svc.from('organizations').insert({
    name: `Check ${run}`, default_currency: 'USD', built_in_roles_enabled: true, daily_report_check_step: step,
  }).select('id').single());
  const mk = (jobRole: string, displayName: string, t: string) => jobRoleUser({ service: svc, org: org.id, jobRole, displayName, run: runId(`${tag}-${t}`) });
  const people = { wati: await mk('site_supervisor', 'Wati Typist', 'wati'), sari: await mk('engineer', 'Sari Checker', 'sari'), sinta: await mk('engineer', 'Sinta Checker', 'sinta'), budi: await mk('project_control_manager', 'Budi Validator', 'budi') };
  const project = need('project', await svc.from('projects').insert({ org_id: org.id, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single());
  const wo = need('work order', await svc.from('work_orders').insert({
    org_id: org.id, project_id: project.id, title: `${run} pipe run`, status: 'Issued', issued_at: new Date().toISOString(),
    order_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
  }).select('id').single());
  const boq = need('boq item', await svc.from('boq_items').insert({ org_id: org.id, project_id: project.id, item_code: 'D-1', description: 'Weld joints', unit: 'm', quantity: 1000, rate: 5 }).select('id').single());
  const line = need('allocation', await svc.from('work_order_lines').insert({ org_id: org.id, work_order_id: wo.id, boq_item_id: boq.id, quantity: 1000 }).select('id').single());
  const boq2 = second ? need('boq item two', await svc.from('boq_items').insert({ org_id: org.id, project_id: project.id, item_code: 'D-2', description: 'Cut pipe', unit: 'm', quantity: 1000, rate: 3 }).select('id').single()) : null;
  const line2 = boq2 ? need('allocation two', await svc.from('work_order_lines').insert({ org_id: org.id, work_order_id: wo.id, boq_item_id: boq2.id, quantity: 1000 }).select('id').single()) : null;
  const foreman = need('foreman', await svc.from('people').insert({ org_id: org.id, kind: 'own', name: `${run} Foreman` }).select('id').single());
  const watiDb = await asUser(people.wati);
  await call(watiDb, 'dsr_save_draft', { p: { work_order_id: wo.id, work_date: orgToday(), ...(withForeman ? { foreman_person_id: foreman.id } : {}), idle: [], consumables: [], progress: [{ work_order_line_id: line.id, quantity: '36' }, ...(line2 ? [{ work_order_line_id: line2.id, quantity: '20' }, { description: 'Install clamp', quantity: '12', unit: 'ea' }] : [])] } });
  const reportId = need('report', await svc.from('daily_site_reports').select('id').eq('work_order_id', wo.id).single()).id as string;
  await people.wati.signIn(page);
  await page.goto(`/site-reports/${reportId}`);
  await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByTestId('dsr-photos')).toContainText('paper-form.png', { timeout: 20_000 });
  await call(watiDb, 'dsr_submit', { p_report: reportId });
  const cleanup = async () => {
    try { removeJobOrganization(org.id); } catch (err) { console.error(err); }
    for (const u of Object.values(people)) { try { await u.cleanup(); } catch (err) { console.error(err); } }
  };
  return { org, run, people, reportId, lineId: line.id as string, line2Id: (line2?.id ?? null) as string | null, watiDb, mkAdmin: () => jobRoleUser({ service: svc, org: org.id, jobRole: 'administrator', displayName: 'Ayu Admin', run: runId(`${tag}-ayu`) }), cleanup };
}

test('JOB-DS-S2B on a phone the checker corrects the quantity in the sheet and marks the report, and the validator validates from the bottom bar', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-phone');
  const w = await seedWaitingReport(svc, page, 's2bph');
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await w.people.sari.signIn(page);
    // The reports answer before the check setting: until the setting is known, the list offers no status choices at all, never a list without "Waiting for check".
    let settingMayAnswer!: () => void;
    const reportsShown = new Promise<void>((resolve) => { settingMayAnswer = resolve; });
    await page.route(/\/rpc\/get_daily_report_steps/, async (route) => { await reportsShown; await route.continue(); });
    await page.goto('/site-reports');
    await expect(page.getByText(`${w.run} Foreman`).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('group', { name: 'Status loading' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toHaveCount(0);
    settingMayAnswer();
    await chooseStatus(page, /^Waiting for check/);
    await expect(page.getByText(`${w.run} Foreman`).first()).toBeVisible({ timeout: 20_000 });
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    // The whole card opens the sheet. The sheet shows the reported quantity read-only beside the checked one.
    await page.getByRole('button', { name: /^Open Weld joints/ }).click();
    const sheet = page.getByTestId('dsr-check-sheet-0');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel(/^Reported/)).toBeDisabled();
    await sheet.getByLabel(/^Checked quantity/).fill('34');
    await sheet.getByRole('button', { name: 'Done' }).click();
    await page.getByTestId('dsr-check-reason').fill('The paper form says 34 m');
    // The decision bar at the foot holds Return and the primary action.
    await expect(page.getByRole('button', { name: 'Return', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });

    await w.people.budi.signIn(page);
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-checker-notice')).toContainText('Sari Checker', { timeout: 20_000 });
    await expect(page.getByTestId('dsr-read-cards')).toBeVisible();
    await page.getByRole('button', { name: 'Validate' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 15_000 });
    const done = need('line', await svc.from('dsr_progress_lines').select('frozen_amount, reported_quantity').eq('report_id', w.reportId).single());
    expect(Number(done.frozen_amount)).toBe(170);
    expect(Number(done.reported_quantity)).toBe(36);
  } finally { await w.cleanup(); }
});

test('JOB-DS-S2B two checkers on one report: the second to save sees the choices and keeps what they typed', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-conflict');
  const w = await seedWaitingReport(svc, page, 's2bcf');
  try {
    await w.people.sari.signIn(page);
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    await page.getByLabel('Checked quantity, Weld joints').fill('34');
    await page.getByTestId('dsr-check-reason').fill('The paper form says 34 m');
    // Sinta saves her own correction first.
    const sintaDb = await asUser(w.people.sinta);
    const rev = need('report', await svc.from('daily_site_reports').select('updated_at').eq('id', w.reportId).single()).updated_at as string;
    const line = need('line', await svc.from('dsr_progress_lines').select('id').eq('report_id', w.reportId).single()).id as string;
    await call(sintaDb, 'dsr_save_check', { p_report: w.reportId, p_expected_revision: rev, p_lines: [{ id: line, quantity: '35' }] });
    // Sari marks the report: the save is refused, the choices show and her typed values stay.
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await expect(page.getByTestId('dsr-conflict')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('dsr-conflict-keep')).toBeVisible();
    await expect(page.getByTestId('dsr-conflict-theirs')).toBeVisible();
    await expect(page.getByLabel('Checked quantity, Weld joints')).toHaveValue('34');
    await expect(page.getByTestId('dsr-check-reason')).toHaveValue('The paper form says 34 m');
    // She keeps hers and marks the report: her quantity stands.
    await page.getByTestId('dsr-conflict-keep').click();
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });
    const after = need('line', await svc.from('dsr_progress_lines').select('quantity, reported_quantity').eq('report_id', w.reportId).single());
    expect(Number(after.quantity)).toBe(34);
    expect(Number(after.reported_quantity)).toBe(36);
  } finally { await w.cleanup(); }
});

test('JOB-DS-S2B revenue for the checker follows the setting: the report revenue shows with it on, the work order total stays hidden, and nothing shows with it off', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-revenue');
  const w = await seedWaitingReport(svc, page, 's2brv');
  try {
    ok('setting on', await svc.from('organizations').update({ dsr_checker_sees_revenue: true }).eq('id', w.org.id));
    await w.people.sari.signIn(page);
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    // 36 m at rate 5.
    await expect(page.getByText("This report's revenue")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('record-header')).toContainText('$180');
    await expect(page.getByTestId('dsr-revenue-hidden')).toHaveCount(0);
    // The work order total keeps its own rule: no total of validated revenue is shown to a checker.
    await expect(page.getByTestId('record-header')).not.toContainText('$10,000');
    // The person who entered the report reads none through this arm.
    await w.people.wati.signIn(page);
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    await expect(page.getByTestId('dsr-revenue-hidden')).toBeVisible();

    ok('setting off', await svc.from('organizations').update({ dsr_checker_sees_revenue: false }).eq('id', w.org.id));
    await w.people.sari.signIn(page);
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    await expect(page.getByTestId('dsr-revenue-hidden')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("This report's revenue")).toHaveCount(0);
  } finally { await w.cleanup(); }
});

/** The checker corrects the quantity and adds a free line, then marks the report while one network call is lost. */
async function lostCall(page: Page, w: Awaited<ReturnType<typeof seedWaitingReport>>, svc: ReturnType<typeof serviceClient>, which: 'dsr_save_check' | 'dsr_mark_checked', lost: 'blocked' | 'reply') {
  await w.people.sari.signIn(page);
  await page.goto(`/site-reports/${w.reportId}`);
  await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
  await page.getByLabel('Checked quantity, Weld joints').fill('34');
  await page.getByTestId('dsr-check-add-free').click();
  await page.locator('[data-testid^="dsr-check-work-"]').last().fill('Help unload material');
  await page.getByTestId('dsr-check-reason').fill('The paper form says 34 m and one more job');
  let hits = 0;
  await page.route(`**/rest/v1/rpc/${which}`, async (route) => {
    hits += 1;
    if (hits > 1) return route.continue();
    // "blocked": the call never reaches the database. "reply": the database does the work, the answer is lost.
    if (lost === 'reply') await route.fetch();
    return route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Mark as checked' }).click();
  await expect.poll(() => hits, { timeout: 15_000 }).toBeGreaterThan(0);
  // The person presses again. Whatever was lost, the report ends checked and each line exists once.
  // The page may settle by itself (it reads the report to find what is true). If it shows the button again, press it once.
  const status = page.getByTestId('dsr-status');
  const settled = await expect(status).toHaveAttribute('data-status', 'submitted', { timeout: 10_000 }).then(() => true, () => false);
  if (!settled) await page.getByRole('button', { name: 'Mark as checked' }).click({ timeout: 10_000 });
  await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 20_000 });
  const lines = need('lines', await svc.from('dsr_progress_lines').select('description, quantity, reported_quantity').eq('report_id', w.reportId).order('position'));
  expect(lines).toHaveLength(2);
  expect(lines.filter((l) => l.description === 'Help unload material')).toHaveLength(1);
  expect(Number(lines.find((l) => l.description !== 'Help unload material')?.quantity)).toBe(34);
  // Budi validates: revenue counts the checked quantity once (34 m at 5).
  await w.people.budi.signIn(page);
  await page.goto(`/site-reports/${w.reportId}`);
  await page.getByRole('button', { name: 'Validate' }).first().click();
  await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 20_000 });
  const frozen = need('lines', await svc.from('dsr_progress_lines').select('frozen_amount').eq('report_id', w.reportId));
  expect(frozen.reduce((n, l) => n + Number(l.frozen_amount ?? 0), 0)).toBe(170);
}

for (const [which, lost] of [['dsr_mark_checked', 'blocked'], ['dsr_mark_checked', 'reply'], ['dsr_save_check', 'blocked'], ['dsr_save_check', 'reply']] as const) {
  test(`JOB-DS-S2B a lost ${which === 'dsr_save_check' ? 'save' : 'mark'} (${lost === 'reply' ? 'the database did it, the answer was lost' : 'the call never arrived'}): pressing again adds no line twice and revenue uses 34 m`, async ({ page }) => {
    const svc = serviceClient('JOB-DS-S2B-lost');
    const w = await seedWaitingReport(svc, page, `s2bl${which === 'dsr_save_check' ? 's' : 'm'}${lost === 'reply' ? 'r' : 'b'}`);
    try { await lostCall(page, w, svc, which, lost); } finally { await w.cleanup(); }
  });
}

test('JOB-DS-S2B REQ-20 with the step off, validating a line that has a quantity and no item is refused, names the line, and Return is offered', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-req20');
  const w = await seedWaitingReport(svc, page, 's2bq20', false);
  try {
    const line = need('line', await svc.from('dsr_progress_lines').select('id').eq('report_id', w.reportId).single()).id as string;
    ok('line without item', await svc.from('dsr_progress_lines').update({ work_order_line_id: null, description: 'Help unload material', quantity: 3 }).eq('id', line));
    await w.people.budi.signIn(page);
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Validate' }).first().click();
    await expect(page.getByText(/Help unload material.*no contract item/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted');
    await page.getByRole('button', { name: 'Report actions' }).click();
    await page.getByRole('menuitem', { name: 'Return', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('textbox')).toBeVisible();
  } finally { await w.cleanup(); }
});

for (const how of ['stepOff', 'withdrawn'] as const) {
  test(`JOB-DS-S2B M4 ${how === 'stepOff' ? 'the step is switched off' : 'the author withdraws'} while the checker types: the notice shows, Copy and Discard work, nothing typed is lost silently`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const svc = serviceClient('JOB-DS-S2B-m4');
    const w = await seedWaitingReport(svc, page, how === 'stepOff' ? 's2bm4s' : 's2bm4w');
    let admin: Awaited<ReturnType<typeof w.mkAdmin>> | null = null;
    try {
      await w.people.sari.signIn(page);
      await page.goto(`/site-reports/${w.reportId}`);
      await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
      await page.getByLabel('Checked quantity, Weld joints').fill('34');
      await page.getByTestId('dsr-check-reason').fill('The paper form says 34 m');
      if (how === 'stepOff') {
        admin = await w.mkAdmin();
        await call(await asUser(admin), 'set_daily_report_steps', { p_check_step: false, p_enter_roles: [], p_check_roles: [], p_checker_sees_revenue: false });
      } else {
        await call(w.watiDb, 'dsr_withdraw', { p_report: w.reportId });
      }
      // The page learns of the change when it is read again.
      await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
      const notice = page.getByTestId('dsr-lost-check');
      // The page learns of it when it reads the report again. If it has not by itself, the checker's next press does.
      if (!(await expect(notice).toBeVisible({ timeout: 5_000 }).then(() => true, () => false))) await page.getByRole('button', { name: 'Mark as checked' }).click();
      await expect(notice).toBeVisible({ timeout: 20_000 });
      await expect(notice).toContainText('The paper form says 34 m');
      await notice.getByRole('button', { name: 'Copy' }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('The paper form says 34 m');
      await notice.getByRole('button', { name: 'Discard' }).click();
      await expect(page.getByTestId('dsr-lost-check')).toHaveCount(0);
    } finally { await w.cleanup(); if (admin) await admin.cleanup(); }
  });
}

test('JOB-DS-S2B journey 1 (checker): REQ-18 reason first, REQ-43 item needed, REQ-07 activity line, REQ-13 added and removed lines, REQ-15 list and count', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-j1');
  const w = await seedWaitingReport(svc, page, 's2bj1', true, true);
  try {
    await w.people.sari.signIn(page);
    // REQ-15 list: the Waiting for check view shows the report and the count.
    await page.goto('/site-reports');
    await chooseStatus(page, /^Waiting for check/);
    await expect(page.getByText(`${w.run} pipe run`).first()).toBeVisible({ timeout: 20_000 });
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    // REQ-13: she removes one line and adds one. The removed line stays with Restore. The added line has no reported quantity.
    await page.getByLabel('Checked quantity, Weld joints').fill('34');
    await page.getByRole('button', { name: 'Actions for Cut pipe' }).click();
    await page.getByRole('menuitem', { name: 'Remove line' }).click();
    await expect(page.locator('[data-testid^="dsr-check-restore-"]').first()).toBeVisible();
    await page.getByTestId('dsr-check-add-free').click();
    await page.locator('[data-testid^="dsr-check-work-"]').last().fill('Help unload material');
    // REQ-18: no reason, so the mark is refused and the reason field takes focus.
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await expect(page.getByTestId('dsr-check-reason')).toBeFocused({ timeout: 10_000 });
    expect(need('status unchanged', await svc.from('daily_site_reports').select('status').eq('id', w.reportId).single()).status).toBe('waiting_check');
    // REQ-43: the author's line "Install clamp" has a quantity and no item. With the reason written, the mark is refused and names the line.
    await page.getByTestId('dsr-check-reason').fill('Weld corrected, one line removed, one activity added');
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await expect(page.getByTestId('dsr-check-needs-item-2')).toBeVisible({ timeout: 10_000 });
    expect(need('status unchanged', await svc.from('daily_site_reports').select('status').eq('id', w.reportId).single()).status).toBe('waiting_check');
    await page.getByRole('combobox', { name: /^Contract item/ }).first().click();
    await page.getByRole('option', { name: /Weld joints/ }).first().click();
    // REQ-07: the line "Help unload material" has no quantity and no item: an activity line, and the mark goes through.
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 20_000 });
    const rows = need('lines', await svc.from('dsr_progress_lines').select('description, work_order_line_id, quantity, reported_quantity, frozen_amount').eq('report_id', w.reportId).order('position')) as unknown as Array<{ description: string | null; work_order_line_id: string | null; quantity: number | null; reported_quantity: number | null }>;
    const weld = rows.find((r) => r.work_order_line_id === w.lineId)!;
    const cut = rows.find((r) => r.work_order_line_id === w.line2Id)!;
    const added = rows.find((r) => r.description === 'Help unload material')!;
    expect([Number(weld.quantity), Number(weld.reported_quantity)]).toEqual([34, 36]);
    expect([Number(cut.quantity), Number(cut.reported_quantity)]).toEqual([0, 20]);   // REQ-13 removed: checked 0, reported kept
    expect(added.reported_quantity).toBeNull();                                      // REQ-13 added: reported empty
    expect(added.quantity === null || Number(added.quantity) === 0).toBe(true);      // REQ-07 activity line
    // REQ-15 list: with the report checked, the view no longer holds it.
    await page.goto('/site-reports');
    await chooseStatus(page, /^Waiting for check/);
    await expect(page.getByText(`${w.run} pipe run`)).toHaveCount(0);
  } finally { await w.cleanup(); }
});

test('JOB-DS-S2B journey 2 (author after a return): REQ-13 author no action on a removed line, REQ-17 history, REQ-12 author remove and restore', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-j2');
  const w = await seedWaitingReport(svc, page, 's2bj2', true, true);
  try {
    const sariDb = await asUser(w.people.sari);
    const rev = async () => String(need('report', await svc.from('daily_site_reports').select('updated_at').eq('id', w.reportId).single()).updated_at);
    const ids = need('lines', await svc.from('dsr_progress_lines').select('id, work_order_line_id').eq('report_id', w.reportId)) as unknown as Array<{ id: string; work_order_line_id: string }>;
    const weldId = ids.find((l) => l.work_order_line_id === w.lineId)!.id;
    const cutId = ids.find((l) => l.work_order_line_id === w.line2Id)!.id;
    // The checker sets 34, removes Cut pipe, and returns the report to the author.
    await call(sariDb, 'dsr_save_check', { p_report: w.reportId, p_expected_revision: await rev(), p_lines: [{ id: weldId, quantity: '34' }, { id: cutId, removed: true }] });
    await call(sariDb, 'dsr_return', { p_report: w.reportId, p_reason: 'Paper form says 34 and no cut pipe' });
    await w.people.wati.signIn(page);
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'returned', { timeout: 20_000 });
    const saveDraft = async () => { await page.getByRole('button', { name: 'Report actions' }).click(); await page.getByRole('menuitem', { name: 'Save draft' }).click(); };
    // REQ-13 author: the screen offers no action on the line the checker removed, and a direct request to change it is refused.
    await expect(page.getByTestId('dsr-history')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Actions for Cut pipe' })).toHaveCount(0);
    await expect(call(w.watiDb, 'dsr_save_draft', { p: { id: w.reportId, expected_revision: await rev(), work_order_id: need('wo', await svc.from('daily_site_reports').select('work_order_id').eq('id', w.reportId).single()).work_order_id, work_date: orgToday(), idle: [], consumables: [], progress: [{ id: cutId, work_order_line_id: w.line2Id, quantity: '20' }, { id: weldId, work_order_line_id: w.lineId, quantity: '34' }] } })).rejects.toThrow();
    // REQ-17: the author sets 35. The line says "Changed by author" and the history holds both changes.
    await page.getByRole('button', { name: 'Change' }).first().click({ timeout: 15_000 });
    await page.getByTestId('dsr-line-editor-0').getByLabel(/^(Checked quantity|Quantity done)/).fill('35');
    await saveDraft();
    await expect(page.getByText('Changed by author').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('dsr-history')).toContainText(/34/);
    await expect(page.getByTestId('dsr-history')).toContainText(/35/);
    // REQ-12 author: the author removes the submitted Weld line, then restores it with 96. The reported quantity stays 36.
    if (!(await page.getByTestId('dsr-line-editor-0').isVisible())) await page.getByRole('button', { name: 'Change' }).first().click({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Delete line' }).click({ timeout: 15_000 });
    await saveDraft();
    await expect.poll(async () => Number(need('weld', await svc.from('dsr_progress_lines').select('quantity').eq('id', weldId).single()).quantity), { timeout: 20_000 }).toBe(0);
    expect(Number(need('weld', await svc.from('dsr_progress_lines').select('reported_quantity').eq('id', weldId).single()).reported_quantity)).toBe(36);
    await page.getByRole('button', { name: 'Restore' }).first().click();
    await page.getByTestId('dsr-line-editor-0').getByLabel(/^(Checked quantity|Quantity done)/).fill('96');
    await saveDraft();
    await expect.poll(async () => Number(need('weld', await svc.from('dsr_progress_lines').select('quantity').eq('id', weldId).single()).quantity), { timeout: 20_000 }).toBe(96);
    expect(Number(need('weld', await svc.from('dsr_progress_lines').select('reported_quantity').eq('id', weldId).single()).reported_quantity)).toBe(36);
  } finally { await w.cleanup(); }
});

test('JOB-DS-S2B REQ-15 list: three reports wait, the view shows the three and the count 3, and the view is absent with the step off', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-req15');
  const w = await seedWaitingReport(svc, page, 's2bq15');
  let admin: Awaited<ReturnType<typeof w.mkAdmin>> | null = null;
  try {
    const wo = need('report', await svc.from('daily_site_reports').select('work_order_id, foreman_person_id').eq('id', w.reportId).single());
    for (const day of [inDays(-1), inDays(-2)]) {
      await call(w.watiDb, 'dsr_save_draft', { p: { work_order_id: wo.work_order_id, work_date: day, foreman_person_id: wo.foreman_person_id, idle: [], consumables: [], progress: [{ work_order_line_id: w.lineId, quantity: '10' }] } });
    }
    ok('three wait', await svc.from('daily_site_reports').update({ status: 'waiting_check', submitted_at: new Date().toISOString() }).eq('work_order_id', wo.work_order_id));
    await w.people.sari.signIn(page);
    await page.goto('/site-reports');
    const view = page.getByRole('tab', { name: /^Waiting for check/ }).or(page.getByRole('option', { name: /^Waiting for check/ })).first();
    await expect(view).toContainText('3', { timeout: 20_000 });
    await chooseStatus(page, /^Waiting for check/);
    await expect.poll(async () => page.locator('a[href^="/site-reports/"]').evaluateAll((els) => els.filter((e) => /\/site-reports\/[0-9a-f-]{36}$/.test(e.getAttribute('href') ?? '')).length), { timeout: 20_000 }).toBe(3);
    // The Admin switches the step off: the view is gone and the three reports wait for validation.
    admin = await w.mkAdmin();
    await call(await asUser(admin), 'set_daily_report_steps', { p_check_step: false, p_enter_roles: [], p_check_roles: [], p_checker_sees_revenue: false });
    await page.goto('/site-reports');
    await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toBeVisible({ timeout: 20_000 });   // the choices show once the setting is read
    await expect(page.getByText(/Waiting for check/)).toHaveCount(0, { timeout: 20_000 });
    expect(need('moved', await svc.from('daily_site_reports').select('id').eq('work_order_id', wo.work_order_id).eq('status', 'submitted')).length).toBe(3);
  } finally { await w.cleanup(); if (admin) await admin.cleanup(); }
});

test('JOB-DS-S2B offline draft: a draft stored before line ids existed, of a report sent once, opens, saves, is sent, and each reported quantity is kept', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-offline');
  // A draft from before the release belongs to a report without a foreman (the foreman came with 3181) and holds no line ids and no foreman key.
  const w = await seedWaitingReport(svc, page, 's2bofl', true, true, false);
  try {
    const sariDb = await asUser(w.people.sari);
    const rev = async () => String(need('report', await svc.from('daily_site_reports').select('updated_at').eq('id', w.reportId).single()).updated_at);
    const weld = need('line', await svc.from('dsr_progress_lines').select('id').eq('report_id', w.reportId).eq('work_order_line_id', w.lineId).single()).id as string;
    await call(sariDb, 'dsr_save_check', { p_report: w.reportId, p_expected_revision: await rev(), p_lines: [{ id: weld, quantity: '34' }] });
    await call(sariDb, 'dsr_return', { p_report: w.reportId, p_reason: 'Please look at the weld again' });
    await w.people.wati.signIn(page);
    // The device holds a copy typed before line ids existed: the lines carry no id.
    const baseRevision = await rev();
    const copy = { form: { startTime: '', endTime: '', weatherId: '', weatherNote: '', note: '', crewId: '', personId: '', areaId: '', progress: [
      { workOrderLineId: w.lineId, subStage: '', quantity: '35' }, { workOrderLineId: w.line2Id, subStage: '', quantity: '20' }, { workOrderLineId: '', subStage: '', quantity: '12', description: 'Install clamp', unit: 'ea' },
    ], idle: [], consumables: [] }, baseSig: 'old', baseRevision, savedAt: Date.now() };
    const ownerId = w.people.wati.id;
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [`pmo:dsr:v1:draft:${w.org.id}:${ownerId}:${w.reportId}`, JSON.stringify(copy)]);
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'returned', { timeout: 20_000 });
    await page.getByRole('button', { name: 'Report actions' }).click();
    await page.getByRole('menuitem', { name: 'Save draft' }).click();
    await expect.poll(async () => Number(need('weld', await svc.from('dsr_progress_lines').select('quantity').eq('id', weld).single()).quantity), { timeout: 20_000 }).toBe(35);
    await page.getByRole('button', { name: 'Resubmit' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    const rows = need('lines', await svc.from('dsr_progress_lines').select('work_order_line_id, quantity, reported_quantity').eq('report_id', w.reportId).order('position')) as unknown as Array<{ work_order_line_id: string | null; quantity: number; reported_quantity: number | null }>;
    const byLine = (id: string) => rows.filter((r) => r.work_order_line_id === id);
    expect(byLine(w.lineId!)).toHaveLength(1);
    expect(byLine(w.line2Id!)).toHaveLength(1);
    expect([Number(byLine(w.lineId!)[0].quantity), Number(byLine(w.lineId!)[0].reported_quantity)]).toEqual([35, 36]);
    expect([Number(byLine(w.line2Id!)[0].quantity), Number(byLine(w.line2Id!)[0].reported_quantity)]).toEqual([20, 20]);
  } finally { await w.cleanup(); }
});

test('JOB-DS-S2B an added line whose save landed without a reply or a re-read, then changed to 6, is stored once: one added line with 6, revenue counts it once, and the lines are read-only while a save is held', async ({ page }) => {
  const svc = serviceClient('JOB-DS-S2B-addonce');
  const w = await seedWaitingReport(svc, page, 's2bao');
  try {
    await w.people.sari.signIn(page);
    await page.goto(`/site-reports/${w.reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    await page.getByTestId('dsr-check-add').click();
    await page.getByRole('combobox', { name: /^Contract item/ }).last().click();
    await page.getByRole('option', { name: /Weld joints/ }).first().click();
    await page.getByTestId('dsr-check-quantity-1').fill('5');
    await page.getByTestId('dsr-check-reason').fill('One more weld run seen on the paper form');
    // The save is held on its way out, then goes through, and its reply is lost. The re-read of the report is blocked too.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let saves = 0;
    let readsBlocked = true;
    await page.route('**/rest/v1/rpc/dsr_save_check', async (route) => {
      saves += 1;
      if (saves > 1) return route.continue();
      await gate;
      await route.fetch();
      return route.abort('connectionreset');
    });
    await page.route('**/rest/v1/daily_site_reports?*', async (route) => (readsBlocked ? route.abort('connectionreset') : route.continue()));
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await expect.poll(() => saves, { timeout: 15_000 }).toBe(1);
    // While the save is held nothing can be typed.
    await expect(page.getByTestId('dsr-check-quantity-1')).toBeDisabled();
    await expect(page.getByTestId('dsr-check-reason')).toBeDisabled();
    release();
    await expect(page.getByTestId('dsr-check-quantity-1')).toBeEnabled({ timeout: 20_000 });
    // The save landed (the database holds the line), the page knows nothing. The checker changes 5 to 6, the connection returns, and the button is pressed again.
    expect(need('lines', await svc.from('dsr_progress_lines').select('id').eq('report_id', w.reportId)).length).toBe(2);
    await page.getByTestId('dsr-check-quantity-1').fill('6');
    readsBlocked = false;
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 25_000 });
    const rows = need('lines', await svc.from('dsr_progress_lines').select('quantity, reported_quantity').eq('report_id', w.reportId).order('position')) as unknown as Array<{ quantity: number; reported_quantity: number | null }>;
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.reported_quantity === null)).toHaveLength(1);
    expect(Number(rows.find((r) => r.reported_quantity === null)!.quantity)).toBe(6);
    await w.people.budi.signIn(page);
    await page.goto(`/site-reports/${w.reportId}`);
    await page.getByRole('button', { name: 'Validate' }).first().click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 20_000 });
    const frozen = need('frozen', await svc.from('dsr_progress_lines').select('frozen_amount').eq('report_id', w.reportId));
    expect(frozen.reduce((n, l) => n + Number(l.frozen_amount ?? 0), 0)).toBe(210);   // (36 + 6) m at 5
  } finally { await w.cleanup(); }
});

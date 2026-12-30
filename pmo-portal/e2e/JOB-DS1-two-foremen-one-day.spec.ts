// @e2e-isolation: self-isolated — creates its own disposable site supervisor and project control manager logins, two foreman people, project, work order and contract line per run, and deletes all owned rows in finally.
/**
 * JOB-DS1 — one daily site report for each foreman (REQ-01, REQ-03, REQ-22).
 * A site supervisor enters a report for each of two foremen on one work order and day. A second report for the first foreman is
 * refused with a link to the first. A project control manager, a third person, validates both reports. The work order's
 * validated revenue is the sum of the two reports.
 */
import { test, expect } from '@playwright/test';
import { pickComboboxOption, exactly } from './helpers';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { waitingReportLink } from './support/waitingReports';

test.setTimeout(300_000);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test('JOB-DS1 two foremen report one work order and day, a third person validates both, and the work order adds them', async ({ page }, testInfo) => {
  const svc = serviceClient('JOB-DS1');
  const run = runId('ds1');
  const author = await roleJobUser(svc, 'site_supervisor', runId('ds1-author'));
  const validator = await roleJobUser(svc, 'project_control_manager', runId('ds1-pcm'));
  let projectId = '';
  let workOrderId = '';
  const foremen: string[] = [];
  try {
    projectId = need('project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id;
    const boq = need('boq item', await svc.from('boq_items').insert({
      org_id: ORG_ID, project_id: projectId, item_code: 'F-1', description: 'Weld joints', unit: 'm', quantity: 100, rate: 5,
    }).select('id').single());
    ok('allocation', await svc.from('work_order_lines').insert({
      org_id: ORG_ID, work_order_id: workOrderId, boq_item_id: boq.id, quantity: 100,
    }));
    // Two foremen, one with no login: people of the organisation.
    for (const name of [`${run} Foreman A`, `${run} Foreman B`]) {
      foremen.push(need('foreman', await svc.from('people').insert({ org_id: ORG_ID, kind: 'own', name }).select('id').single()).id);
    }
    // A third foreman is a person with a login who also holds the validate right: the project control manager.
    foremen.push(need('foreman', await svc.from('people').insert({ org_id: ORG_ID, kind: 'own', name: `${run} Foreman V`, profile_id: validator.id }).select('id').single()).id);

    const enter = async (foreman: string) => {
      await page.goto('/site-reports');
      await page.getByRole('button', { name: 'New report' }).first().click();
      await pickComboboxOption(page, page, /^Project/, exactly(`${run} project`), `${run} project`);
      await pickComboboxOption(page, page, /^Work order/, exactly(`${run} pipe run`), `${run} pipe run`);
      await pickComboboxOption(page, page, /^Foreman/, exactly(foreman), foreman);
      await page.getByRole('button', { name: 'Start report' }).click();
    };

    // 1. The site supervisor enters one report for each foreman, with the paper-form photo, and submits both.
    await author.signIn(page);
    const reportIds: string[] = [];
    for (const [i, quantity] of [['A', '12'], ['B', '8'], ['V', '5']] as const) {
      await enter(`${run} Foreman ${i}`);
      await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/, { timeout: 15_000 });
      reportIds.push(page.url().split('/').pop()!);
      await expect(page.getByTestId('dsr-foreman')).toContainText(`${run} Foreman ${i}`);
      await page.getByRole('button', { name: 'Add progress' }).click();
      await pickComboboxOption(page, page, /^Contract item/, exactly('Weld joints'), 'F-1');
      await page.getByLabel(/^Quantity/).fill(quantity);
      await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: PNG });
      await expect(page.getByTestId('dsr-photos')).toContainText('paper-form.png', { timeout: 20_000 });
      await page.getByRole('button', { name: 'Submit' }).click();
      await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 15_000 });
    }

    // Each report holds its own author, quantity and photo (REQ-04).
    const mine = await svc.from('daily_site_reports').select('id, author_id, dsr_progress_lines(quantity), dsr_photos(id)').in('id', reportIds);
    if (mine.error) throw new Error('reports: ' + mine.error.message);
    expect(mine.data).toHaveLength(3);
    for (const r of mine.data as unknown as { author_id: string; dsr_progress_lines: { quantity: number }[]; dsr_photos: unknown[] }[]) {
      expect(r.author_id).toBe(author.id);
      expect(r.dsr_progress_lines).toHaveLength(1);
      expect(r.dsr_photos).toHaveLength(1);
    }

    // 2. A second report for the first foreman, the same work order and day, is refused with a link to the first.
    await enter(`${run} Foreman A`);
    await expect(page.getByText(new RegExp(`${run} Foreman A already has a report for`))).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('dsr-new-existing-link').click();
    await expect(page).toHaveURL(new RegExp(`/site-reports/${reportIds[0]}$`));
    // Each report links to the other one of the day and labels its own amount.
    await expect(page.getByTestId('dsr-other-reports')).toContainText(`${run} Foreman B`);

    // 3. A third person validates both. The work order's validated revenue is the sum of the two reports.
    await validator.signIn(page);
    // The foreman who holds the validate right: no Validate or Return, and the line that says why (INV-3).
    await page.goto(`/site-reports/${reportIds[2]}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted');
    await expect(page.getByTestId('dsr-foreman-why')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('record-header')).toContainText("This report's revenue");
    await expect(page.getByRole('button', { name: 'Validate' })).toHaveCount(0);
    // The "Waiting to validate" view is a status filter: it lists all three submitted reports, the foreman's own among them.
    await page.goto('/site-reports');
    await expect(await waitingReportLink(page, new RegExp(`${run} pipe run`))).toHaveCount(3, { timeout: 20_000 });
    for (const id of reportIds.slice(0, 2)) {
      await page.goto(`/site-reports/${id}`);
      await page.getByRole('button', { name: 'Validate' }).click();
      await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 15_000 });
    }
    // Only the foreman's own report is still waiting: nobody else is left for this person to decide.
    await page.goto('/site-reports');
    await expect(await waitingReportLink(page, new RegExp(`${run} pipe run`))).toHaveCount(1, { timeout: 20_000 });
    const lines = await svc.from('dsr_progress_lines').select('frozen_amount').in('report_id', reportIds.slice(0, 2));
    if (lines.error) throw new Error('lines: ' + lines.error.message);
    const expected = (lines.data as { frozen_amount: number | string | null }[]).reduce((sum, l) => sum + Number(l.frozen_amount ?? 0), 0);
    expect(expected).toBeGreaterThan(0);
    await page.goto(`/site-reports/${reportIds[0]}`);
    const toDate = page.getByTestId('record-header').getByText('Validated to date').locator('..');
    await expect(toDate).toContainText('/');
    const shown = Number(((await toDate.textContent()) ?? '').replace('Validated to date', '').replace(/[^0-9./]/g, '').split('/')[0]);
    expect(shown).toBeCloseTo(expected, 2);
    await expect(page.getByTestId('dsr-typed-by')).toContainText('Typed by');
    await expect(page.getByTestId('dsr-foreman')).toContainText(`${run} Foreman A`);

    // The work order lists each report with its foreman.
    await page.goto(`/work-orders/${workOrderId}`);
    const section = page.getByTestId('wo-site-reports');
    await expect(section).toContainText(`${run} Foreman A`, { timeout: 20_000 });
    await expect(section).toContainText(`${run} Foreman B`);

    // 4. The same screens in Indonesian at desktop and phone width, for the side-by-side look against the approved pictures.
    // Working hours on two reports, so the day group shows its total.
    ok('hours', await svc.from('daily_site_reports').update({ start_time: '07:00', end_time: '16:00' }).in('id', reportIds.slice(0, 2)));
    ok('locale', await svc.from('profiles').update({ locale: 'id', number_locale: 'id-ID' }).eq('id', author.id));
    await author.signIn(page);
    const shots = process.env.DS_SHOTS_DIR ?? testInfo.outputDir;
    for (const vp of [{ n: 'desktop', width: 1440, height: 900 }, { n: 'phone', width: 390, height: 844 }]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`/site-reports/${reportIds[1]}`);
      await expect(page.getByTestId('dsr-foreman')).toBeVisible({ timeout: 20_000 });
      await page.screenshot({ path: `${shots}/${vp.n}-report.png`, fullPage: true });
      await page.goto(`/work-orders/${workOrderId}`);
      // The section loads when it nears the viewport: scroll down until it shows.
      const reportsSection = page.getByTestId('wo-site-reports');
      for (let n = 0; n < 40 && !(await reportsSection.isVisible()); n++) {
        await page.mouse.move(vp.width / 2, vp.height / 2);
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(250);
      }
      await expect(reportsSection).toContainText(`${run} Foreman A`, { timeout: 20_000 });
      await reportsSection.scrollIntoViewIfNeeded();
      await page.getByTestId('wo-site-reports').screenshot({ path: `${shots}/${vp.n}-workorder-section.png` });
      await page.goto('/site-reports');
      await page.getByRole('button', { name: 'Laporan baru' }).first().click();
      // The dialog keeps the choices of the width before: start over when it offers to.
      if (vp.n === 'phone') {
        await expect(page.getByTestId('dsr-new-start-over')).toBeVisible();
        await page.getByTestId('dsr-new-start-over').click();
      }
      await pickComboboxOption(page, page, /^Proyek/, exactly(`${run} project`), `${run} project`);
      await pickComboboxOption(page, page, /^Perintah kerja/, exactly(`${run} pipe run`), `${run} pipe run`);
      await pickComboboxOption(page, page, /^Mandor/, exactly(`${run} Foreman A`), `${run} Foreman A`);
      await page.getByRole('button', { name: 'Mulai laporan' }).click();
      await expect(page.getByTestId('dsr-new-existing-link')).toBeVisible({ timeout: 15_000 });
      await page.screenshot({ path: `${shots}/${vp.n}-duplicate-banner.png` });
    }
  } finally {
    if (projectId) {
      ok('reports cleanup', await svc.from('daily_site_reports').delete().eq('project_id', projectId));
      if (workOrderId) ok('allocations cleanup', await svc.from('work_order_lines').delete().eq('work_order_id', workOrderId));
      ok('boq cleanup', await svc.from('boq_items').delete().eq('project_id', projectId));
      ok('work orders cleanup', await svc.from('work_orders').delete().eq('project_id', projectId));
      ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    }
    if (foremen.length) ok('foremen cleanup', await svc.from('people').delete().in('id', foremen));
    try { await author.cleanup(); } catch (err) { console.error(err); }
    try { await validator.cleanup(); } catch (err) { console.error(err); }
  }
});

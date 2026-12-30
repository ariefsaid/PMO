// @e2e-isolation: self-isolated — its own organisation with the check step on, role logins, foremen, project, work order, contract items with a catalogue stage list and one organisation line column; deletes the organisation and its users in finally
/**
 * JOB-DS-S2B-pictures: builds the report of the approved pictures and draws every state of the check step in Indonesian, at desktop and phone width,
 * each as one tall picture with all lines visible (DS_SHOTS_DIR / E2E_SHOTS_DIR). It also proves that the report names the other report of the same day.
 * Lines: Fabrikasi pipa baja (Las 60%, Bengkel B, 36 to 34), "Pasang klem jalur 3" (12 bh, no item, then item chosen), Bantu bongkar material (no quantity),
 * Pasang pipa di rak (8, removed by the checker), Las sambungan pipa (added, 4 titik), Cat primer (removed by the author), and one line changed by the author after the return.
 * The states are built with the same database calls the screens make. Written for the test box.
 */
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { jobRoleUser } from './support/jobRole';
import { removeJobOrganization } from './support/jobRoleUser';
import { asUser, call } from './support/dsrFixtures';

test.setTimeout(480_000);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

type Person = Awaited<ReturnType<typeof jobRoleUser>>;

test('JOB-DS-S2B-pictures every state of the check step is drawn with the report of the approved pictures', async ({ page }, testInfo) => {
  page.setDefaultTimeout(30_000);
  const svc = serviceClient('JOB-DS-S2B-pictures');
  const run = runId('s2bpic');
  const shots = process.env.E2E_SHOTS_DIR ?? process.env.DS_SHOTS_DIR ?? testInfo.outputDir;
  mkdirSync(shots, { recursive: true });
  const org = need('organisation', await svc.from('organizations').insert({
    name: `Pictures ${run}`, default_currency: 'IDR', built_in_roles_enabled: true, daily_report_check_step: true,
  }).select('id').single());
  const mk = (jobRole: string, displayName: string, tag: string) => jobRoleUser({ service: svc, org: org.id, jobRole, displayName, run: runId(`s2bpic-${tag}`) });
  const admin = await mk('administrator', 'Ada Admin', 'admin');
  const wati = await mk('site_supervisor', 'Wati Suryani', 'wati');
  const sari = await mk('engineer', 'Sari Wulandari', 'sari');
  const budi = await mk('project_manager', 'Budi Santoso', 'budi');
  const everyone = [admin, wati, sari, budi];

  /** One tall picture: the page is made as high as its content, so every line shows. */
  const shoot = async (name: string, prepare?: () => Promise<void>) => {
    for (const vp of [{ n: 'desktop', width: 1440 }, { n: 'phone', width: 390 }]) {
      await page.setViewportSize({ width: vp.width, height: 900 });
      await page.waitForTimeout(500);
      if (prepare) await prepare();
      const tall = await page.evaluate(() => Math.max(...[...document.querySelectorAll<HTMLElement>('*')].map((e) => (e.scrollHeight > e.clientHeight + 40 ? e.scrollHeight : 0)), document.documentElement.scrollHeight));
      await page.setViewportSize({ width: vp.width, height: Math.min(Math.max(tall + 60, 900), 7000) });
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${shots}/${vp.n}-${name}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  };

  try {
    // The organisation's data: one project, one work order, five contract items (one priced from the catalogue with two stages), one line column.
    const project = need('project', await svc.from('projects').insert({
      org_id: org.id, name: 'Pabrik Timur Tahap 2', status: 'Ongoing Project', currency: 'IDR', project_manager_id: budi.id,
    }).select('id').single());
    const wo = need('work order', await svc.from('work_orders').insert({
      org_id: org.id, project_id: project.id, title: 'Jalur pipa blok A', status: 'Issued', issued_at: new Date().toISOString(),
      order_value: 960_000_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'IDR',
    }).select('id').single());
    const variant = need('variant', await svc.from('rate_catalogue_variants').insert({ org_id: org.id, project_id: project.id, name: 'Standar', is_default: true }).select('id').single());
    const cat = need('catalogue item', await svc.from('rate_catalogue_items').insert({
      org_id: org.id, project_id: project.id, item_code: 'F-1', description: 'Fabrikasi pipa baja', unit: 'm',
    }).select('id').single());
    ok('catalogue rate', await svc.from('rate_catalogue_rates').insert({ org_id: org.id, item_id: cat.id, variant_id: variant.id, rate: 750_000, effective_from: '2020-01-01' }));
    ok('stage weights', await svc.from('rate_catalogue_stage_weights').insert([
      { org_id: org.id, item_id: cat.id, effective_from: '2020-01-01', position: 1, stage: 'Las 60%', weight_pct: 60 },
      { org_id: org.id, item_id: cat.id, effective_from: '2020-01-01', position: 2, stage: 'Las 100%', weight_pct: 40 },
    ]));
    const items: Record<string, { lineId: string; unit: string }> = {};
    const addItem = async (code: string, description: string, unit: string, rate: number, catalogue = false) => {
      const boq = need(`boq ${code}`, await svc.from('boq_items').insert({
        org_id: org.id, project_id: project.id, item_code: code, description, unit, quantity: 1000, rate,
        ...(catalogue ? { catalogue_item_id: cat.id, catalogue_variant_id: variant.id, catalogue_priced_as_of: '2020-01-01' } : {}),
      }).select('id').single());
      const line = need(`line ${code}`, await svc.from('work_order_lines').insert({ org_id: org.id, work_order_id: wo.id, boq_item_id: boq.id, quantity: 1000 }).select('id').single());
      items[description] = { lineId: line.id, unit };
    };
    await addItem('F-1', 'Fabrikasi pipa baja', 'm', 750_000, true);
    await addItem('K-1', 'Pasang klem pipa', 'bh', 145_000);
    await addItem('R-1', 'Pasang pipa di rak', 'm', 600_000);
    await addItem('L-1', 'Las sambungan pipa', 'titik', 650_000);
    await addItem('C-1', 'Cat primer', 'm²', 50_000);
    const column = need('line column', await svc.from('dsr_line_columns').insert({ org_id: org.id, label: 'Diameter las (inci)', kind: 'number', sort_order: 1 }).select('id').single());
    const rudi = need('foreman', await svc.from('people').insert({ org_id: org.id, kind: 'own', name: 'Rudi Hartono' }).select('id').single());
    const anton = need('second foreman', await svc.from('people').insert({ org_id: org.id, kind: 'own', name: 'Anton Prasetya' }).select('id').single());
    ok('crew', await svc.from('crews').insert({ org_id: org.id, code: 'RP1', name: 'Regu Pipa 1' }));
    ok('locale', await svc.from('profiles').update({ locale: 'id', number_locale: 'id-ID' }).in('id', everyone.map((u) => u.id)));
    const day = orgToday();
    const line = (name: string, over: object) => ({ work_order_line_id: items[name].lineId, ...over });

    // 1. Wati writes the first report and a second one for another foreman on the same day.
    const watiDb = await asUser(wati);
    const draft = (foreman: string, progress: object[], extra: object = {}) => ({
      p: { work_order_id: wo.id, work_date: day, foreman_person_id: foreman, start_time: '07:00', end_time: '16:00', weather_note: 'Hujan siang', note: null, idle: [], consumables: [], progress, ...extra },
    });
    await call(watiDb, 'dsr_save_draft', draft(rudi.id, [
      line('Fabrikasi pipa baja', { sub_stage: 'Las 60%', quantity: '36', sub_area: 'Bengkel B', extra: { [column.id]: 6 } }),
      { description: 'Pasang klem jalur 3', quantity: '12', unit: 'bh' },
      { description: 'Bantu bongkar material' },
      line('Pasang pipa di rak', { quantity: '8', sub_area: 'Bengkel B' }),
      line('Cat primer', { quantity: '96', sub_area: 'Bengkel B' }),
    ]));
    await call(watiDb, 'dsr_save_draft', draft(anton.id, [line('Fabrikasi pipa baja', { quantity: '20' })]));
    const reports = need('reports', await svc.from('daily_site_reports').select('id, foreman_person_id').eq('work_order_id', wo.id)) as unknown as { id: string; foreman_person_id: string }[];
    const reportId = reports.find((r) => r.foreman_person_id === rudi.id)!.id;
    const otherId = reports.find((r) => r.foreman_person_id === anton.id)!.id;
    const photo = async (id: string) => {
      await page.goto(`/site-reports/${id}`);
      await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'formulir-2-nov.png', mimeType: 'image/png', buffer: PNG });
      await expect(page.getByTestId('dsr-photos')).toContainText('formulir-2-nov.png', { timeout: 20_000 });
    };
    await wati.signIn(page);
    await photo(otherId);
    await photo(reportId);
    await page.getByRole('button', { name: 'Ubah' }).nth(3).click();
    await expect(page.getByTestId('dsr-line-editor-3')).toBeVisible();
    await shoot('1-entry-draft');
    await call(watiDb, 'dsr_submit', { p_report: otherId });
    await call(watiDb, 'dsr_submit', { p_report: reportId });

    // 2. Sari checks: she changes a quantity, chooses nothing for the line without an item yet, removes a line, adds one and writes the reason.
    await sari.signIn(page);
    await page.goto('/site-reports');
    await expect(page.getByText('Anton Prasetya').first()).toBeVisible({ timeout: 20_000 });
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'waiting_check', { timeout: 20_000 });
    await expect(page.getByTestId('dsr-other-reports')).toContainText('Anton Prasetya');
    await expect(page.getByTestId('dsr-history')).toBeVisible();
    await page.getByLabel('Jumlah dicek, Fabrikasi pipa baja').fill('34');
    await page.getByRole('button', { name: 'Tindakan untuk Pasang pipa di rak' }).click();
    await page.getByRole('menuitem', { name: 'Hapus baris' }).click();
    await page.getByTestId('dsr-check-add').click();
    await expect(page.getByTestId('dsr-check-line-5')).toBeVisible({ timeout: 10_000 });
    // The line without an item (row 1) and the new line both show a picker: the new one is the last.
    await page.getByRole('combobox', { name: /^Item kontrak/ }).last().click();
    await page.getByRole('option', { name: /Las sambungan pipa/ }).click();
    await page.getByTestId('dsr-check-quantity-5').fill('4');
    await page.getByTestId('dsr-check-reason').fill('Ukur ulang di lokasi bersama Rudi. Pipa di rak sudah masuk laporan Anton.');
    await page.getByRole('button', { name: 'Tandai sudah dicek' }).click();
    await expect(page.getByTestId('dsr-check-needs-item-1')).toBeVisible();
    await page.getByRole('button', { name: 'Tindakan laporan' }).click();
    await expect(page.getByRole('menuitem', { name: 'Buang perubahan' })).toBeVisible();
    await page.keyboard.press('Escape');
    await shoot('2-check-working');
    // The checker's sheet on a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: /^Buka Fabrikasi pipa baja/ }).click();
    await expect(page.getByTestId('dsr-check-sheet-0')).toBeVisible();
    await page.screenshot({ path: `${shots}/phone-2-check-sheet.png` });
    await page.getByRole('button', { name: 'Selesai' }).click();
    await page.setViewportSize({ width: 1440, height: 900 });

    // The check is then saved the way the screen saves it: the item is chosen, and the report is marked as checked.
    const sariDb = await asUser(sari);
    const rev = async () => String(need('report', await svc.from('daily_site_reports').select('updated_at').eq('id', reportId).single()).updated_at);
    const lines = need('lines', await svc.from('dsr_progress_lines').select('id, position, description, work_order_line_id').eq('report_id', reportId).order('position')) as unknown as { id: string; position: number; description: string | null; work_order_line_id: string | null }[];
    const byPos = (n: number) => lines.find((l) => l.position === n)!.id;
    const newRev = await call(sariDb, 'dsr_save_check', {
      p_report: reportId, p_expected_revision: await rev(), p_lines: [
        { id: byPos(1), quantity: '34' },
        { id: byPos(2), work_order_line_id: items['Pasang klem pipa'].lineId },
        { id: byPos(4), removed: true },
        { work_order_line_id: items['Las sambungan pipa'].lineId, quantity: '4' },
      ],
    });
    await call(sariDb, 'dsr_mark_checked', { p_report: reportId, p_expected_revision: String(newRev), p_reason: 'Ukur ulang di lokasi bersama Rudi. Pipa di rak sudah masuk laporan Anton.' });

    // 3. Budi reads the checked report.
    await budi.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-checker-notice')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('dsr-history')).toBeVisible();
    await expect(page.getByTestId('dsr-other-reports')).toContainText('Anton Prasetya');
    await shoot('3-validate');
    // The validator sends it back to the check, and the checker sends it back to the author with the reason.
    await call(await asUser(budi), 'dsr_return', { p_report: reportId, p_reason: 'Jumlah perlu dicek lagi.' });
    await call(sariDb, 'dsr_return', { p_report: reportId, p_reason: 'Foto formulir terpotong di bagian bawah. Unggah foto yang lengkap, lalu kirim ulang.' });

    // 4. Wati reads the return, removes Cat primer and sets the sub area of a line.
    const l2 = need('lines after the check', await svc.from('dsr_progress_lines').select('id, position, work_order_line_id, description, quantity, sub_stage, sub_area, extra, removed').eq('report_id', reportId).order('position')) as unknown as { id: string; position: number; work_order_line_id: string | null; description: string | null; quantity: number | null; sub_stage: string | null; sub_area: string | null; extra: object | null; removed: boolean }[];
    await wati.signIn(page);
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-returned')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('dsr-history')).toBeVisible();
    await shoot('4-returned-as-sent-back');
    const keep = l2.filter((l) => l.work_order_line_id !== items['Cat primer'].lineId || l.removed);
    const payload = keep.filter((l) => !(l.work_order_line_id === items['Cat primer'].lineId)).map((l) => ({
      id: l.id, work_order_line_id: l.work_order_line_id, sub_stage: l.sub_stage, quantity: l.removed ? null : (l.quantity === null ? null : String(l.quantity)),
      ...(l.description !== null && l.work_order_line_id === null ? { description: l.description } : {}),
      sub_area: l.position === 2 ? 'Bengkel B' : l.sub_area,
    }));
    await call(watiDb, 'dsr_save_draft', { p: { id: reportId, expected_revision: await rev(), work_order_id: wo.id, work_date: day, foreman_person_id: rudi.id, start_time: '07:00', end_time: '16:00', weather_note: 'Hujan siang', note: null, idle: [], consumables: [], progress: payload } });
    await page.goto(`/site-reports/${reportId}`);
    await expect(page.getByTestId('dsr-line-label-0')).toBeVisible({ timeout: 20_000 });
    await shoot('5-returned');
    await page.getByRole('button', { name: 'Ubah' }).first().click();
    await expect(page.getByTestId('dsr-line-editor-0')).toBeVisible();
    await shoot('6-returned-editing');

    // 5. The setting itself.
    await admin.signIn(page);
    await page.goto('/administration/projects#projects-site');
    const setting = page.getByTestId('daily-report-steps');
    await expect(setting).toBeVisible({ timeout: 20_000 });
    await setting.scrollIntoViewIfNeeded();
    await setting.screenshot({ path: `${shots}/desktop-7-setting.png` });
    await shoot('7-settings-page');
  } finally {
    try { removeJobOrganization(org.id); } catch (err) { console.error(err); }
    for (const u of everyone) { try { await u.cleanup(); } catch (err) { console.error(err); } }
  }
});

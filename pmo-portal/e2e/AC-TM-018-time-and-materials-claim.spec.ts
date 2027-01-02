// @e2e-isolation: self-isolated — creates a unique client, project, evidence document, rates and claim; uses the first empty week for the dedicated TSE-021 engineer. A confirmed claim is immutable, so that complete fixture (including its PMO-native invoice) is retained and its project archived per AC-CQ-020.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, test, type Route } from '@playwright/test';
import { prepareTmJourney } from './support/tmJourneySetup';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { localePatch } from './support/profile-override';
import { randomUUID } from 'node:crypto';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';
import {
  login,
  exactly,
  pickComboboxOption,
  pinEnglishLocale,
  requireServiceRoleKey,
  visibleToast, decisionOutcome,
  waitForFonts,
} from './helpers';

const ENGINEER_EMAIL = 'tse-021-eng@acme.test';
const MANAGER_EMAIL = 'pm@acme.test';
const FINANCE_EMAIL = 'finance@acme.test';
const ENGINEER_NAME = 'TSE-021 Engineer';
const LINE_LABEL = 'Field engineer';
const ITEM_NAME = 'Professional services';
const RATE = 50_000;
const HOURS = 8;
// AC-TSE-021 starts one week ahead and walks at most 26 weeks (its `stepToEmptyWeek` window).
const TSE_021_WINDOW_WEEKS = 27;

let admin: SupabaseClient | null = null;
let orgId = '';
let projectId = '';
let projectName = '';
let companyId = '';
let documentId = '';
let engineerId = '';
let managerId = '';
let financeId = '';
let weekStart = '';
let today = '';
let workdayLabel = '';
let timesheetSlotReserved = false;
let itemCode = '';

test.setTimeout(180_000);

test.beforeEach(async ({ request: _request }, testInfo) => {
  projectId = '';
  companyId = '';
  weekStart = '';
  timesheetSlotReserved = false;
  const serviceKey = requireServiceRoleKey();
  if (!serviceKey) throw new Error('AC-TM-018 requires the local fixture service client.');

  const now = new Date(Math.floor(Date.now() / 60_000) * 60_000);

  admin = createClient(requireMatchingLocalSupabaseUrls(undefined, undefined), serviceKey, { auth: { persistSession: false } });
  const suffix = `TM018-${Date.now()}-${randomUUID().slice(0, 8)}`;
  itemCode = `TM-SVC-${suffix}`;
  projectName = `Time materials ${suffix}`;

  const profileResult = await admin
    .from('profiles')
    .select('id, email, org_id')
    .in('email', [ENGINEER_EMAIL, MANAGER_EMAIL, FINANCE_EMAIL]);
  if (profileResult.error) throw new Error(`AC-TM-018 fixture profiles: ${profileResult.error.message}`);
  const profiles = new Map((profileResult.data ?? []).map((profile) => [profile.email, profile]));
  const engineer = profiles.get(ENGINEER_EMAIL);
  const manager = profiles.get(MANAGER_EMAIL);
  const finance = profiles.get(FINANCE_EMAIL);
  if (!engineer || !manager || !finance) throw new Error('AC-TM-018 fixture roles are missing from the local seed.');
  if (new Set([engineer.org_id, manager.org_id, finance.org_id]).size !== 1) {
    throw new Error('AC-TM-018 fixture roles must belong to the same local organisation.');
  }
  orgId = finance.org_id;
  engineerId = engineer.id;
  managerId = manager.id;
  financeId = finance.id;

  const existingSheets = await admin
    .from('timesheets')
    .select('week_start_date')
    .eq('user_id', engineerId);
  if (existingSheets.error) throw new Error(`AC-TM-018 timesheet slot check: ${existingSheets.error.message}`);
  const occupiedWeeks = new Set((existingSheets.data ?? []).map((sheet) => sheet.week_start_date));
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())); // e2e-org-day: allow — slot-search origin only; the chosen week is weeks ahead and never compared to org today
  dayStart.setUTCDate(dayStart.getUTCDate() - ((dayStart.getUTCDay() + 6) % 7));
  // #1882: AC-TSE-021 uses the SAME engineer and walks forward from next week (at most 26 weeks), so
  // both specs, run in parallel, picked the same "first empty" week and wrote over each other. This
  // spec searches only the weeks beyond that window, so the two can never choose the same one.
  for (let offset = TSE_021_WINDOW_WEEKS + 1 + testInfo.parallelIndex; offset < TSE_021_WINDOW_WEEKS + 53; offset += 4) {
    const candidate = new Date(dayStart);
    candidate.setUTCDate(candidate.getUTCDate() + (offset * 7));
    const candidateWeek = candidate.toISOString().slice(0, 10); // e2e-org-day: allow — slot-search candidate weeks, weeks ahead of any org day
    if (occupiedWeeks.has(candidateWeek)) continue;
    weekStart = candidateWeek;
    break;
  }
  if (!weekStart) throw new Error('AC-TM-018 could not find an empty engineer week within the next year.');
  // The journey is driven to the fixture week through the app's own week deep link
  // (pages/Timesheets.tsx owns the selected week in `?week=YYYY-MM-DD`), so the test never fakes the
  // browser clock: hours go into the week's Monday cell and the claim period is that same Monday.
  today = weekStart;
  workdayLabel = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${weekStart}T00:00:00.000Z`).getUTCDay()] ?? 'Mon';
  timesheetSlotReserved = true;

  const company = await admin
    .from('companies')
    .insert({ org_id: orgId, name: `${suffix} Client`, type: 'Client' })
    .select('id')
    .single();
  if (company.error) throw new Error(`AC-TM-018 fixture client: ${company.error.message}`);
  companyId = company.data.id;

  const project = await admin
    .from('projects')
    .insert({
      org_id: orgId,
      name: projectName,
      status: 'Ongoing Project',
      currency: 'IDR',
      client_id: companyId,
      project_manager_id: managerId,
      contract_value: 10_000_000,
      tax_treatment: 'exclusive',
      tax_amount: 0,
      subject_to_vat: false,
      tax_rate: null,
      tax_base_numerator: 1,
      tax_base_denominator: 1,
      start_date: weekStart,
      end_date: `${Number(weekStart.slice(0, 4)) + 1}${weekStart.slice(4)}`,
    })
    .select('id')
    .single();
  if (project.error) throw new Error(`AC-TM-018 fixture project: ${project.error.message}`);
  projectId = project.data.id;

  documentId = randomUUID();
  const evidence = await admin.from('project_documents').insert({
    id: documentId,
    org_id: orgId,
    project_id: projectId,
    category: 'Client sign-off',
    title: `Approved hours ${suffix}`,
    revision: 'A',
    status: 'Approved',
    file_path: `${orgId}/${projectId}/${documentId}/${suffix}.pdf`,
    author_id: managerId,
  });
  if (evidence.error) throw new Error(`AC-TM-018 fixture evidence: ${evidence.error.message}`);
});

test.afterEach(async () => {
  if (!admin) return;
  const cleanupFailures: string[] = [];
  const runCleanup = async (label: string, operation: () => PromiseLike<{ error: { message: string } | null }>) => {
    try {
      const result = await operation();
      if (result.error) cleanupFailures.push(`${label}: ${result.error.message}`);
    } catch (error) {
      cleanupFailures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  if (projectId) {
    const claims = await admin.from('tm_claims').select('id').eq('project_id', projectId);
    if (claims.error) cleanupFailures.push(`read claims: ${claims.error.message}`);
    const claimIds = (claims.data ?? []).map((claim) => claim.id);
    const signedOff = claimIds.length > 0
      ? await admin.from('tm_claims').select('id').in('id', claimIds).eq('status', 'SignedOff').limit(1)
      : { data: [], error: null };
    if (signedOff.error) cleanupFailures.push(`read signed-off claims: ${signedOff.error.message}`);

    const preserveFixture = Boolean(claims.error || signedOff.error || signedOff.data?.length);
    if (preserveFixture) {
      // A confirmed claim and its billing evidence are immutable. If status readback failed, fail
      // closed the same way: retain the source chain and archive its project instead of guessing.
      await runCleanup('archive confirmed project', () => admin!.from('projects')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', projectId)
        .select('id')
        .single());
    } else {
      if (claimIds.length > 0) {
        await runCleanup('claim evidence', () => admin!.from('progress_claim_evidence').delete().in('claim_id', claimIds));
        await runCleanup('progress claims', () => admin!.from('progress_claims').delete().in('id', claimIds));
        await runCleanup('time-and-materials claims', () => admin!.from('tm_claims').delete().in('id', claimIds));
      }
      await runCleanup('rate assignments', () => admin!.from('contract_rate_assignees').delete().eq('project_id', projectId));
      await runCleanup('rate lines', () => admin!.from('contract_rate_lines').delete().eq('project_id', projectId));
      await runCleanup('project evidence', () => admin!.from('project_documents').delete().eq('project_id', projectId));
      await runCleanup('timesheet entries', () => admin!.from('timesheet_entries').delete().eq('project_id', projectId));
    }

    if (!preserveFixture && timesheetSlotReserved && engineerId && weekStart) {
      const sheet = await admin
        .from('timesheets')
        .select('id')
        .eq('user_id', engineerId)
        .eq('week_start_date', weekStart)
        .maybeSingle();
      if (sheet.error) cleanupFailures.push(`read timesheet: ${sheet.error.message}`);
      else if (sheet.data) {
        const entries = await admin.from('timesheet_entries').select('project_id').eq('timesheet_id', sheet.data.id);
        if (entries.error) cleanupFailures.push(`read timesheet entries: ${entries.error.message}`);
        else if ((entries.data ?? []).every((entry) => entry.project_id === projectId)) {
          await runCleanup('timesheet entries', () => admin!.from('timesheet_entries').delete().eq('timesheet_id', sheet.data!.id));
          await runCleanup('timesheet', () => admin!.from('timesheets').delete().eq('id', sheet.data!.id));
        } else {
          cleanupFailures.push('timesheet slot contains another project and was preserved');
        }
      }
    }

    if (!preserveFixture) {
      await runCleanup('project', () => admin!.from('projects').delete().eq('id', projectId));
      if (companyId) await runCleanup('client', () => admin!.from('companies').delete().eq('id', companyId));
    }
  }
  if (cleanupFailures.length > 0) throw new Error(`AC-TM-018 cleanup failed: ${cleanupFailures.join('; ')}`);
});


test('AC-TM-018 Finance saves a labour rate, sales item and person assignment', async ({ page }) => {
  const serviceClient = admin!;
  const billingUrl = `/projects/${projectId}/billing`;
  // The item catalog is an external read, so supply a local catalog row while the actual rate and mapping writes use the app.
  const ownershipUrl = '**/rest/v1/external_domain_ownership?*';
  const ownershipStub = async (route: Route) => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'content-range': '0-0/1' },
      body: JSON.stringify([{ id: randomUUID(), org_id: orgId, external_tier: 'erpnext', domain: 'revenue' }]),
    });
  };
  await page.route(ownershipUrl, ownershipStub);
  // The Overview reads ownership through the one overview read; swap only that section for the same row.
  const overviewUrl = '**/rest/v1/rpc/get_project_overview_read';
  const overviewStub = async (route: Route) => {
    const res = await route.fetch();
    const rows = await res.json();
    const ownership = [{ id: randomUUID(), org_id: orgId, external_tier: 'erpnext', domain: 'revenue' }];
    await route.fulfill({ response: res, json: Array.isArray(rows) ? rows.map((r: object) => ({ ...r, external_domain_ownership: ownership })) : { ...rows, external_domain_ownership: ownership } });
  };
  await page.route(overviewUrl, overviewStub);
  await page.route('**/functions/v1/external-items', async (route) => {
    const request = route.request().postDataJSON() as { purpose?: string } | null;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: request?.purpose === 'sales' ? [{ code: itemCode, name: ITEM_NAME }] : [] }),
    });
  });
  await pinEnglishLocale(page);
  // The shell start-up read carries the ownership rows the app now seeds from. Registered after the language pin, so it runs
  // first and keeps the English profile the pin would have given (a handler that fetches does not pass the request on).
  await page.route('**/rest/v1/rpc/shell_bootstrap*', async (route) => {
    const res = await route.fetch();
    const boot = await res.json();
    await route.fulfill({ response: res, json: { ...boot, profile: { ...boot.profile, ...localePatch('en') }, ownership: [{ id: randomUUID(), org_id: orgId, external_tier: 'erpnext', domain: 'revenue' }] } });
  });

  await login(page, FINANCE_EMAIL);
  await page.goto(billingUrl);
  await expect(page.getByRole('heading', { name: 'Time and materials' })).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Add rate' }).click();
  const rateDialog = page.getByRole('dialog', { name: 'Add labour rate' });
  await expect(rateDialog).toBeVisible();
  await rateDialog.getByLabel('Role or work description').fill(LINE_LABEL);
  await rateDialog.getByLabel('Rate per hour').fill(String(RATE));
  await rateDialog.getByLabel('Effective from').fill(weekStart);
  await rateDialog.getByRole('button', { name: 'Save rate' }).click();
  await expect(rateDialog).not.toBeVisible({ timeout: 15_000 });

  await pickComboboxOption(page, page, new RegExp(`^Sales item for ${LINE_LABEL}$`, 'i'), new RegExp(itemCode));
  await expect.poll(async () => {
    const result = await serviceClient.from('contract_rate_lines').select('sales_item_code').eq('project_id', projectId).single();
    if (result.error) throw result.error;
    return result.data.sales_item_code;
  }).toBe(itemCode);

  await page.getByRole('button', { name: 'Assign person' }).click();
  const assignmentDialog = page.getByRole('dialog', { name: 'Assign a person to a rate' });
  await expect(assignmentDialog).toBeVisible();
  await pickComboboxOption(assignmentDialog, page, /^Rate line/, exactly(LINE_LABEL));
  await pickComboboxOption(assignmentDialog, page, /^Person$/i, new RegExp(ENGINEER_NAME));
  await assignmentDialog.getByLabel('Effective from').fill(weekStart);
  await assignmentDialog.getByRole('button', { name: 'Assign person' }).click();
  await expect(assignmentDialog).not.toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(ENGINEER_NAME, { exact: true })).toBeVisible();
});

test('AC-TM-018 the engineer submits the rated hours for the week', async ({ page }) => {
  const serviceClient = admin!;
  await prepareTmJourney('rated', { projectId, engineerId, weekStart, documentId, itemCode });
  await login(page, ENGINEER_EMAIL);
  await page.goto(`/timesheets?week=${weekStart}`);
  await expect(page.getByTestId('timesheets-loading')).not.toBeVisible({ timeout: 15_000 });
  await page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' }).click();
  await expect(page.getByLabel('Add a project')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('combobox', { name: 'Add a project' }).click();
  await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(projectName);
  await page.getByRole('listbox').getByRole('option', { name: exactly(projectName) }).first().click();
  await expect(page.getByRole('listbox')).toBeHidden({ timeout: 10_000 });
  await page.locator('#timesheets-new-row').getByRole('button', { name: 'Add this row' }).click();
  await expect(page.getByTestId(/^tsgrid-(table|mobile)$/).getByText(projectName, { exact: true })).toBeVisible();
  const hours = page.getByRole('textbox', { name: new RegExp(`${projectName}.*Project level.*${workdayLabel} hours`, 'i') });
  await hours.fill(String(HOURS));
  await expect(page.getByTestId('tsgrid-grand-total')).toContainText(String(HOURS));
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(visibleToast(page, /timesheet saved/i)).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('timesheets-footer').getByRole('button', { name: /^submit (.* hours for )?week/i }).click();
  const submitDialog = page.getByRole('dialog');
  await expect(submitDialog).toBeVisible();
  await submitDialog.getByRole('button', { name: 'Submit week' }).click();
  await expect(submitDialog).not.toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Submitted', { exact: true })).toBeVisible({ timeout: 15_000 });

  const submitted = await serviceClient
    .from('timesheets')
    .select('id, status')
    .eq('user_id', engineerId)
    .eq('week_start_date', weekStart)
    .single();
  if (submitted.error) throw new Error(`AC-TM-018 submitted week: ${submitted.error.message}`);
  expect(submitted.data.status).toBe('Submitted');
});

test('AC-TM-018 the line manager reads and approves the submitted week', async ({ page }) => {
  const serviceClient = admin!;
  await prepareTmJourney('submitted', { projectId, engineerId, weekStart, documentId, itemCode });
  const submitted = await serviceClient
    .from('timesheets')
    .select('id, status')
    .eq('user_id', engineerId)
    .eq('week_start_date', weekStart)
    .single();
  if (submitted.error) throw new Error(`AC-TM-018 submitted week: ${submitted.error.message}`);
  expect(submitted.data.status).toBe('Submitted');

  await login(page, MANAGER_EMAIL);
  await page.goto(`/approvals?scope=timesheets&q=${encodeURIComponent(projectName)}`);
  await expect(page.getByTestId('approvals-loading')).not.toBeVisible({ timeout: 15_000 });
  const approvalQueue = page.getByRole('region', { name: 'Approvals queue' });
  const approvalItem = approvalQueue
    .getByRole('button')
    .filter({ hasText: ENGINEER_NAME });
  // The row names the person and the week; the project is in the preview, checked below.
  await expect(approvalItem).toBeVisible({ timeout: 15_000 });
  await approvalItem.click();
  const approvalPreview = page.getByRole('region', { name: 'Approval preview' });
  await expect(approvalPreview.getByRole('heading', { name: ENGINEER_NAME })).toBeVisible();
  await expect(approvalPreview).toContainText(projectName);
  await page.getByTestId('decision-bar').getByRole('button', { name: /^approve$/i }).click();
  const approvalDialog = page.getByRole('dialog');
  await expect(approvalDialog).toBeVisible();
  await approvalDialog.getByRole('button', { name: /^approve$/i }).click();
  await expect(approvalDialog).not.toBeVisible({ timeout: 15_000 });
  await expect(decisionOutcome(page, 'Timesheet approved')).toBeVisible({ timeout: 15_000 });
  await expect(approvalItem).toHaveCount(0, { timeout: 15_000 });

  const approved = await serviceClient.from('timesheets').select('status, approved_by').eq('id', submitted.data.id).single();
  if (approved.error) throw new Error(`AC-TM-018 approved week: ${approved.error.message}`);
  expect(approved.data).toMatchObject({ status: 'Approved', approved_by: managerId });
});

test('AC-TM-018 the manager assembles approved hours and prepares client sign-off', async ({ page }) => {
  const billingUrl = `/projects/${projectId}/billing`;
  await prepareTmJourney('approved', { projectId, engineerId, weekStart, documentId, itemCode });
  await login(page, MANAGER_EMAIL);
  await page.goto(billingUrl);
  const assembly = page.locator('section[aria-labelledby="tm-assemble-heading"]');
  await expect(assembly).toBeVisible({ timeout: 20_000 });
  await assembly.getByLabel('From').fill(weekStart);
  await assembly.getByLabel('To').fill(today);
  const previewLine = assembly.locator('li').filter({ hasText: LINE_LABEL });
  await expect(previewLine).toContainText(new RegExp(`${HOURS} hours?\\s*×.*50[,\\s]000.*=.*400[,\\s]000`, 'i'));
  await assembly.getByRole('button', { name: 'Assemble claim' }).click();
  await expect(visibleToast(page, /claim assembled/i)).toBeVisible({ timeout: 15_000 });

  const claims = page.locator('section[aria-labelledby="tm-claims-heading"]');
  const claimLink = claims.getByRole('button', { name: /Open claim for/i });
  await expect(claimLink).toBeVisible({ timeout: 15_000 });
  await claimLink.click();
  const claimDrawer = page.getByRole('dialog', { name: 'Time-and-materials claim' });
  await expect(claimDrawer.getByRole('heading', { name: 'Claim lines' })).toBeVisible();
  const claimLines = claimDrawer.getByRole('region', { name: 'Claim lines' });
  const pmClaimLine = claimLines.getByRole('listitem').filter({ hasText: LINE_LABEL });
  await expect(pmClaimLine).toContainText(new RegExp(`${HOURS} hours?\\s*×.*50[,\\s]000`));
  await expect(pmClaimLine).toContainText(/400[,\s]000/);
  const sourceEntries = claimDrawer.getByRole('region', { name: 'Approved source entries' });
  const engineerSources = sourceEntries.getByRole('listitem').filter({ hasText: ENGINEER_NAME });
  // ux/1110 prints a day day-first ("9 Nov", year only when it is not the current one) —
  // src/lib/format.ts formatDay — so the source entry reads "Field engineer · 9 Nov · 8 hours".
  const sourceDate = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', timeZone: 'UTC',
  }).format(new Date(`${today}T00:00:00.000Z`));
  await expect(engineerSources).toContainText(new RegExp(`${LINE_LABEL}.*${sourceDate}.*${HOURS} hours?`, 'i'));
  await claimDrawer.getByRole('button', { name: 'Prepare sign-off' }).click();
  const prepareDialog = page.getByRole('dialog', { name: 'Prepare client sign-off' });
  await expect(prepareDialog).toBeVisible();
  await pickComboboxOption(prepareDialog, page, /^Evidence document/, /^Approved hours TM018-/);
  await prepareDialog.getByRole('button', { name: 'Prepare sign-off' }).click();
  await expect(prepareDialog).not.toBeVisible({ timeout: 15_000 });
  // Issue 1816: the success toast fires while the claim drawer is still open, and the
  // drawer's title AND sign-off actions all live in its header — the toast must tuck
  // below that band, never on top of it. Asserted on desktop and again on a phone width
  // (a wrapped header is taller; placement re-measures on resize).
  const expectToastClearOfDrawerHeader = async () => {
    // The library slides the toast in (transform transition); measure after it settles so the
    // box is the resting placement, not a mid-flight frame above its final offset.
    const toast = visibleToast(page, /client sign-off prepared/i);
    await expect(toast).toBeVisible({ timeout: 15_000 });
    // Settled = no running animation/transition under the toast AND an unchanged box across two frames.
    // No swallowing catch: a toast that never settles fails here with its own message.
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-sonner-toast]');
        if (!el) return false;
        const running = el.getAnimations({ subtree: true }).some((a) => a.playState !== 'finished');
        const w = window as unknown as { __toastBox?: string };
        const r = el.getBoundingClientRect();
        const now = `${r.x},${r.y},${r.width},${r.height}`;
        const same = w.__toastBox === now;
        w.__toastBox = now;
        return !running && same;
      },
      undefined,
      { timeout: 5_000 },
    );
    const toastBox = await toast.boundingBox();
    const headerBox = await claimDrawer.locator('[data-drawer-header]').boundingBox();
    expect(toastBox, 'the success toast rendered').toBeTruthy();
    expect(headerBox, 'the claim drawer header rendered').toBeTruthy();
    const overlaps = toastBox!.x < headerBox!.x + headerBox!.width
      && headerBox!.x < toastBox!.x + toastBox!.width
      && toastBox!.y < headerBox!.y + headerBox!.height
      && headerBox!.y < toastBox!.y + toastBox!.height;
    expect(overlaps, `toast ${JSON.stringify(toastBox)} covers drawer header ${JSON.stringify(headerBox)}`).toBe(false);
  };
  await expect(visibleToast(page, /client sign-off prepared/i)).toBeVisible({ timeout: 15_000 });
  await expectToastClearOfDrawerHeader();
  await page.setViewportSize({ width: 390, height: 800 });
  await waitForFonts(page);
  await expectToastClearOfDrawerHeader();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(claimDrawer.getByText('A different user must confirm this sign-off.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Confirm sign-off' })).toHaveCount(0);
});

test('AC-TM-018 a second user confirms the frozen claim math', async ({ page }) => {
  const serviceClient = admin!;
  const billingUrl = `/projects/${projectId}/billing`;
  await prepareTmJourney('prepared', { projectId, engineerId, weekStart, documentId, itemCode });
  await login(page, FINANCE_EMAIL);
  await page.goto(billingUrl);
  const financeClaims = page.locator('section[aria-labelledby="tm-claims-heading"]');
  await expect(financeClaims.getByText('Awaiting confirmation', { exact: true })).toBeVisible({ timeout: 20_000 });
  await financeClaims.getByRole('button', { name: /Open claim for/i }).click();
  const confirmDrawer = page.getByRole('dialog', { name: 'Time-and-materials claim' });
  await confirmDrawer.getByRole('button', { name: 'Confirm sign-off' }).click();
  const confirmDialog = page.getByRole('dialog', { name: 'Confirm client sign-off?' });
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Confirm sign-off' }).click();
  await expect(confirmDialog).not.toBeVisible({ timeout: 15_000 });

  // The ERP stubs above only supplied the sales-item catalogue for the rate card. The seeded organisation has no ERP, so from here
  // the page reads its real ownership: revenue is PMO's, and the signed-off claim is invoiced in PMO (#1817).
  await page.reload();
  const signedOffClaims = page.locator('section[aria-labelledby="tm-claims-heading"]');
  await expect(signedOffClaims.getByText('Signed off', { exact: true })).toBeVisible({ timeout: 20_000 });
  await signedOffClaims.getByRole('button', { name: /Open claim for/i }).click();
  const signedOffDrawer = page.getByRole('dialog', { name: 'Time-and-materials claim' });
  const signedOffLines = signedOffDrawer.getByRole('region', { name: 'Claim lines' });
  const finalLine = signedOffLines.getByRole('listitem').filter({ hasText: LINE_LABEL });
  await expect(finalLine).toContainText(new RegExp(`${HOURS} hours?\\s*×.*50[,\\s]000`));
  await expect(finalLine).toContainText(/400[,\s]000/);
  await page.keyboard.press('Escape');

  const claimResult = await serviceClient
    .from('tm_claims')
    .select('id, status, prepared_by, signoff_prepared_by, confirmed_by, gross_amount')
    .eq('project_id', projectId)
    .single();
  if (claimResult.error) throw new Error(`AC-TM-018 confirmed claim: ${claimResult.error.message}`);
  expect(claimResult.data).toMatchObject({
    status: 'SignedOff',
    prepared_by: managerId,
    signoff_prepared_by: managerId,
    confirmed_by: financeId,
    gross_amount: HOURS * RATE,
  });
  const lineResult = await serviceClient.from('tm_claim_lines').select('units, rate, amount').eq('claim_id', claimResult.data.id).single();
  if (lineResult.error) throw new Error(`AC-TM-018 frozen claim line: ${lineResult.error.message}`);
  expect(lineResult.data).toMatchObject({ units: HOURS, rate: RATE, amount: HOURS * RATE });
});

test('AC-TM-018 Finance drafts the signed-off claim invoice in PMO', async ({ page }) => {
  const serviceClient = admin!;
  const billingUrl = `/projects/${projectId}/billing`;
  await prepareTmJourney('signedOff', { projectId, engineerId, weekStart, documentId, itemCode });
  await installJobTap(page);
  await login(page, FINANCE_EMAIL);
  await page.goto(billingUrl);
  const signedOffClaims = page.locator('section[aria-labelledby="tm-claims-heading"]');
  const claimResult = await serviceClient.from('tm_claims').select('id').eq('project_id', projectId).single().throwOnError();
  // Finance creates the invoice from the signed-off claim, in PMO.
  const claimRow = signedOffClaims.getByRole('listitem').filter({ hasText: 'Signed off' });
  await claimRow.getByRole('button', { name: 'Create invoice' }).click();
  const invoiceDialog = page.getByRole('dialog', { name: "Create this claim's invoice?" });
  await expect(invoiceDialog).toContainText('A draft invoice is created in PMO from this claim.');
  for (const job of ['AR-1', 'CF-FIN-3']) await expectJobEvents(page, job, ['user_job_started']);
  await invoiceDialog.getByRole('button', { name: 'Create invoice' }).click();
  await expect(visibleToast(page, 'Invoice drafted in PMO')).toBeVisible({ timeout: 15_000 });
  await expect(claimRow).toContainText('Invoiced · Draft', { timeout: 15_000 });
  for (const job of ['AR-1', 'CF-FIN-3']) await expectJobEvents(page, job, ['user_job_started', 'user_job_done']);
  // No event of the invoice carries its amount, the client, the project or a person.
  expect(await page.evaluate(() => JSON.stringify((window as unknown as { __pmoAnalyticsTap: unknown[] }).__pmoAnalyticsTap))).not.toMatch(new RegExp(`${HOURS * RATE}|${projectName}|${ENGINEER_NAME}|Priya|finance@`));
  await expect(claimRow.getByRole('button', { name: 'Create invoice' })).toHaveCount(0);

  // Oracle: the invoice shows the approved units and rate, and carries the claim's id and total.
  const draft = await serviceClient
    .from('sales_invoices')
    .select('id, status, pmo_native, amount, billing_kind, native_lines')
    .eq('id', claimResult.data.id)
    .single();
  if (draft.error) throw new Error(`AC-TM-018 native invoice: ${draft.error.message}`);
  expect(draft.data).toMatchObject({ status: 'Draft', pmo_native: true, amount: HOURS * RATE, billing_kind: 'contract' });
  expect(draft.data.native_lines).toEqual([
    expect.objectContaining({ description: `${LINE_LABEL} (hour)`, qty: HOURS, rate: RATE, amount: HOURS * RATE }),
  ]);
});

test('AC-TM-018 a second person approves the claim invoice after reading its lines', async ({ page }) => {
  const billingUrl = `/projects/${projectId}/billing`;
  await prepareTmJourney('invoiced', { projectId, engineerId, weekStart, documentId, itemCode });
  // A second person selects it from the unified Approvals queue and approves it in preview, after reading the lines; the claim row then shows the invoice number.
  const clientName = `${projectName.replace('Time materials ', '')} Client`;
  await login(page, 'admin@acme.test');
  await page.goto(`/approvals?scope=invoice&q=${encodeURIComponent(clientName)}`);
  const queueRow = page.getByTestId('approvals-queue-region').getByRole('button').filter({ hasText: clientName });
  await expect(queueRow).toBeVisible({ timeout: 15_000 });
  await queueRow.click();
  const invoiceQueue = page.getByTestId('approvals-preview-region').getByRole('region', { name: 'Customer invoices awaiting you' });
  const invoiceItem = invoiceQueue.getByRole('listitem').filter({ hasText: clientName });
  await expect(invoiceItem).toBeVisible({ timeout: 15_000 });
  const invoiceLines = invoiceItem.getByRole('list', { name: 'Line items' });
  await expect(invoiceLines).toContainText(`${LINE_LABEL} (hour)`);
  await expect(invoiceLines).toContainText(new RegExp(`${HOURS}.*50[,.]000`));
  await page.getByTestId('decision-bar').getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: 'Approve invoice' }).click();
  await expect(queueRow).toHaveCount(0, { timeout: 15_000 });

  await page.goto(billingUrl);
  await expect(page.locator('section[aria-labelledby="tm-claims-heading"]')).toContainText(/Invoiced · INV-\d{10}/, { timeout: 20_000 });

});

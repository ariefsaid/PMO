/**
 * DIAG-1201 (local-only diagnosis, not part of the acceptance suite — do NOT gate on this file).
 *
 * Reproduces the AC-IMP-CYCLE-001 row-open step with instrumentation: every history
 * replaceState/pushState/popstate, every capture-phase click, drawer-panel insertions and focus
 * changes are recorded into window.__urlLog before the app loads, and polled to the console while
 * the test waits, so a run that hangs shows exactly which write reverted the address.
 */
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { login, requireServiceRoleKey } from './helpers';

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const ORG_ID = '00000000-0000-0000-0000-000000000001';

interface LogEntry { t: number; kind: string; url?: string | null; target?: string; stack?: string }

const instrument = async (page: Page) => {
  await page.addInitScript(() => {
    const log: unknown[] = [];
    (window as unknown as { __urlLog: unknown[] }).__urlLog = log;
    const stamp = () => ({ t: Math.round(performance.now()), href: location.pathname + location.search });
    for (const method of ['replaceState', 'pushState'] as const) {
      const original = history[method].bind(history);
      Object.defineProperty(history, method, {
        value: (state: unknown, title: string, url?: string | URL) => {
          log.push({
            ...stamp(),
            kind: method,
            url: url === undefined ? null : String(url),
            stack: (new Error().stack ?? '').split('\n').slice(2, 14).join(' | ').slice(0, 1500),
          });
          return original(state, title, url);
      },
      });
    }
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      log.push({ ...stamp(), kind: 'click', target: target ? `${target.tagName}[${target.getAttribute('aria-label') ?? target.getAttribute('data-testid') ?? ''}]` : '?' });
    }, true);
    window.addEventListener('popstate', () => log.push({ ...stamp(), kind: 'popstate' }));
    new MutationObserver((mutations) => {
      for (const mutation of mutations) for (const node of mutation.addedNodes) {
        if (node instanceof Element && (node.matches('[data-drawer-panel]') || node.querySelector?.('[data-drawer-panel]'))) {
          log.push({ ...stamp(), kind: 'drawer-panel-added' });
        }
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('focusin', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      log.push({ ...stamp(), kind: 'focusin', target: target ? `${target.tagName}[${target.getAttribute('aria-label') ?? ''}]` : '?' });
    }, true);
  });
};

const drainLog = async (page: Page, seen: number): Promise<number> => {
  try {
    const entries = await page.evaluate(() => {
      const log = (window as unknown as { __urlLog?: LogEntry[] }).__urlLog ?? [];
      return JSON.stringify(log);
    });
    const parsed = JSON.parse(entries) as LogEntry[];
    for (const entry of parsed.slice(seen)) {
      console.log(`[diag] ${JSON.stringify(entry)}`);
    }
    return parsed.length;
  } catch {
    return seen;
  }
};

test('DIAG-1201: import one cycle case, click its row, record every address write', async ({ page }) => {
  const tag = randomUUID().slice(0, 8);
  const title = `DIAG 1201 ${tag}`;
  const serviceRoleKey = requireServiceRoleKey();
  if (!serviceRoleKey) throw new Error('service key required');
  const admin: SupabaseClient = createClient(SUPABASE_URL, serviceRoleKey, { auth: { persistSession: false } });
  test.info().setTimeout(260_000);

  await instrument(page);
  await login(page, 'admin@acme.test');
  await page.goto('/procurement?view=table');
  await expect(page.getByTestId('liststate-loading')).toHaveCount(0, { timeout: 20_000 });

  // Open the cycle wizard with a one-case sheet (PR + VI, both valid).
  await page.getByTestId('list-page-header').getByRole('button', { name: 'More', exact: true }).click();
  const cycleImportBtn = page.getByRole('button', { name: /import cycle data/i });
  await expect(cycleImportBtn).toBeVisible({ timeout: 10_000 });
  await cycleImportBtn.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 8_000 });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Cycles');
  ws.addRow(['case_ref', 'type', 'project', 'title', 'case_status', 'vendor', 'external_ref', 'status', 'date', 'amount', 'tax_treatment', 'tax_amount']);
  ws.addRow([`diag-${tag}`, 'PR', '', title, 'Draft', '', `diag-pr-${tag}`, 'Draft', '', '', '', '']);
  ws.addRow([`diag-${tag}`, 'VI', '', '', '', '', `diag-vi-${tag}`, 'Received', '2024-03-15', '1000', 'exclusive', '110']);
  const buf = await wb.xlsx.writeBuffer();
  await dialog.getByLabel(/choose an \.xlsx file/i).setInputFiles({
    name: 'diag.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(buf as ArrayBuffer),
  });
  const nextBtn = dialog.getByRole('button', { name: /^next$/i });
  await expect(nextBtn).toBeEnabled({ timeout: 10_000 });
  await nextBtn.click();
  await expect(dialog.getByTestId('cycle-import-summary')).toBeVisible({ timeout: 15_000 });
  const importBtn = dialog.getByRole('button', { name: /import \d+ record/i });
  await expect(importBtn).toBeEnabled({ timeout: 5_000 });
  await importBtn.click();
  await expect(dialog.getByTestId('cycle-result-summary')).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: /^done$/i }).click();
  await expect(dialog).not.toBeVisible({ timeout: 10_000 });

  await expect(page.getByText(title)).toBeVisible({ timeout: 30_000 });
  let seen = await drainLog(page, 0);

  // The step under diagnosis: click the row, then poll the log while the drawer either
  // appears or the address gets reverted.
  await page.getByRole('button', { name: `Open ${title}` }).click();
  const deadline = Date.now() + 190_000;
  while (Date.now() < deadline) {
    seen = await drainLog(page, seen);
    const dialogVisible = await page.getByRole('dialog').count();
    if (dialogVisible > 0) {
      console.log('[diag] DRAWER OPENED');
      break;
    }
    await page.waitForTimeout(400);
  }
  seen = await drainLog(page, seen);
  const finalUrl = await page.evaluate(() => location.pathname + location.search);
  console.log(`[diag] final=${finalUrl}`);

  // Cleanup (diagnostic-only, best effort).
  await admin.from('purchase_requests').delete().eq('org_id', ORG_ID).eq('import_key', `diag-pr-${tag}`);
  await admin.from('procurement_invoices').delete().eq('org_id', ORG_ID).eq('import_key', `diag-vi-${tag}`);
  await admin.from('procurements').delete().eq('org_id', ORG_ID).eq('import_key', `diag-${tag}`);
});

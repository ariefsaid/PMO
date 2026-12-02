// @e2e-isolation: self-isolated — per-attempt UUID keys, exact-org preflight, durable owner ledger, and scoped cleanup for the real import writes.
/**
 * AC-IMP-CYCLE-001 — Procurement-cycle bulk import: curated cross-stack journey (ADR-0035 M5).
 *
 * An admin uploads a one-sheet .xlsx with TWO cases:
 *   (a) case-001: a partial PR→VI→Payment case (no PO/Quotation — partial but valid under Model-C)
 *   (b) case-002: a PR-less VI→Payment case (no PR/PO required under Model-C)
 *
 * Goal oracle (binding — the app conforms to this, not the reverse):
 *   BOTH cases appear in the /procurement list after the import completes.
 *   case-001's title "E2E Full Case <runId>" is visible.
 *   case-002's title "E2E Invoice-only <runId>" is visible.
 *   Neither case is present BEFORE the import (created in this run only).
 *   The import wizard closes and the list is refreshed automatically.
 *
 * Journey: /procurement → "Import cycle" button → upload xlsx → mapping auto-maps
 * → preview shows 2 cases → "Import N records" → result summary → Done → list refetched.
 *
 * Isolation strategy: runId = Date.now() makes titles unique per attempt;
 * no seed rows needed (all data created in-test via the real import RPC chain).
 *
 * BDD authoring principle: test encodes the user's intuitive goal, not app internals.
 * On failure: fix the APP; only update the journey if a deliberate UX change was made.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import ExcelJS from 'exceljs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { login, requireServiceRoleKey } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

test.setTimeout(180_000);

const SEED_ORG_ID = '00000000-0000-0000-0000-000000000001';
if (process.env.E2E_ORG_ID && process.env.E2E_ORG_ID !== SEED_ORG_ID) {
  throw new Error('AC-IMP-CYCLE-001 requires the fixed local seed admin organization');
}
const ORG_ID = SEED_ORG_ID;
const SUPABASE_URL = requireMatchingLocalSupabaseUrls(
  process.env.SUPABASE_URL,
  process.env.VITE_SUPABASE_URL,
);

type ImportRecordTable = 'purchase_requests' | 'procurement_invoices' | 'payments';
type ImportReferenceColumn = 'reference_number';

interface ExpectedImportRecord {
  table: ImportRecordTable;
  importKey: string;
  parentCaseRef: string;
  referenceColumn: ImportReferenceColumn;
  referenceValue: string;
}

interface CycleFixture {
  runTag: string;
  fullCaseRef: string;
  invoiceCaseRef: string;
  draftCaseRef: string;
  draftTitle: string;
  draftPrRef: string;
  fullTitle: string;
  invoiceTitle: string;
  fullPrRef: string;
  fullInvoiceRef: string;
  fullPaymentRef: string;
  invoiceOnlyInvoiceRef: string;
  invoiceOnlyPaymentRef: string;
  expectedRecords: ExpectedImportRecord[];
  ledgerPath: string;
}

interface OwnedParentRow {
  id: string;
  import_key: string | null;
  title: string;
  import_batch_id: string | null;
}

interface OwnedChildRow {
  id: string;
  import_key: string | null;
  procurement_id: string;
  import_batch_id: string | null;
  import_identity_version: number | null;
  external_ref?: string | null;
  reference_number?: string | null;
}

let admin: SupabaseClient | undefined;
let fixture: CycleFixture | undefined;
let importStarted = false;

// ── Helpers ───────────────────────────────────────────────────────────────────

async function waitIndexReady(page: Page) {
  await expect(page.getByTestId('liststate-loading')).toHaveCount(0, { timeout: 20_000 });
}

test.beforeEach(async ({ browserName }, testInfo) => {
  void browserName;
  admin = undefined;
  fixture = undefined;
  importStarted = false;

  const serviceRoleKey = requireServiceRoleKey();
  if (!serviceRoleKey) throw new Error('AC-IMP-CYCLE-001 requires the local e2e wrapper for exact preflight and cleanup');

  const client = createClient(SUPABASE_URL, serviceRoleKey, { auth: { persistSession: false } });
  const nextFixture = buildFixture(randomUUID(), testInfo.outputPath('fixture-owner.ndjson'));
  await assertFixtureKeysUnused(client, nextFixture);

  // This fsync-backed ledger is written only after all exact org/key preflights are clear and
  // before the test can reach the import button. A preflight collision never arms cleanup.
  await appendOwnerLedger(nextFixture.ledgerPath, {
    phase: 'armed-before-import',
    testId: testInfo.testId,
    retry: testInfo.retry,
    runTag: nextFixture.runTag,
    cases: [
      { importKey: nextFixture.fullCaseRef, title: nextFixture.fullTitle },
      { importKey: nextFixture.invoiceCaseRef, title: nextFixture.invoiceTitle },
      { importKey: nextFixture.draftCaseRef, title: nextFixture.draftTitle },
    ],
    records: nextFixture.expectedRecords,
  }, true);

  admin = client;
  fixture = nextFixture;
});

test.afterEach(async ({ browserName }, testInfo) => {
  void browserName;
  const client = admin;
  const ownedFixture = fixture;
  const didStartImport = importStarted;
  admin = undefined;
  fixture = undefined;
  importStarted = false;
  if (!client || !ownedFixture) return;

  await appendOwnerLedger(ownedFixture.ledgerPath, {
    phase: didStartImport ? 'cleanup-after-import' : 'cleanup-without-import',
    testStatus: testInfo.status,
  });
  await cleanupFixture(client, ownedFixture, testInfo);
});

function buildFixture(runTag: string, ledgerPath: string): CycleFixture {
  const fullCaseRef = `e2e-full-${runTag}`;
  const invoiceCaseRef = `e2e-invoice-only-${runTag}`;
  const draftCaseRef = `e2e-draft-${runTag}`;
  const draftPrRef = `E2E-${runTag}-DRAFT-PR`;
  const fullPrRef = `E2E-${runTag}-PR`;
  const fullInvoiceRef = `E2E-${runTag}-FULL-VI`;
  const fullPaymentRef = `E2E-${runTag}-FULL-PAY`;
  const invoiceOnlyInvoiceRef = `E2E-${runTag}-INVOICE-VI`;
  const invoiceOnlyPaymentRef = `E2E-${runTag}-INVOICE-PAY`;

  return {
    runTag,
    fullCaseRef,
    invoiceCaseRef,
    draftCaseRef,
    draftTitle: `E2E Draft ${runTag}`,
    draftPrRef,
    fullTitle: `E2E Full Case ${runTag}`,
    invoiceTitle: `E2E Invoice-only ${runTag}`,
    fullPrRef,
    fullInvoiceRef,
    fullPaymentRef,
    invoiceOnlyInvoiceRef,
    invoiceOnlyPaymentRef,
    expectedRecords: [
      { table: 'purchase_requests', importKey: `pcy2:${JSON.stringify(['r', draftPrRef])}`, parentCaseRef: draftCaseRef, referenceColumn: 'reference_number', referenceValue: draftPrRef },
      { table: 'purchase_requests', importKey: `pcy2:${JSON.stringify(['r', fullPrRef])}`, parentCaseRef: fullCaseRef, referenceColumn: 'reference_number', referenceValue: fullPrRef },
      { table: 'procurement_invoices', importKey: `pcy2:${JSON.stringify(['r', fullInvoiceRef])}`, parentCaseRef: fullCaseRef, referenceColumn: 'reference_number', referenceValue: fullInvoiceRef },
      { table: 'payments', importKey: `pcy2:${JSON.stringify(['r', fullPaymentRef])}`, parentCaseRef: fullCaseRef, referenceColumn: 'reference_number', referenceValue: fullPaymentRef },
      { table: 'procurement_invoices', importKey: `pcy2:${JSON.stringify(['r', invoiceOnlyInvoiceRef])}`, parentCaseRef: invoiceCaseRef, referenceColumn: 'reference_number', referenceValue: invoiceOnlyInvoiceRef },
      { table: 'payments', importKey: `pcy2:${JSON.stringify(['r', invoiceOnlyPaymentRef])}`, parentCaseRef: invoiceCaseRef, referenceColumn: 'reference_number', referenceValue: invoiceOnlyPaymentRef },
    ],
    ledgerPath,
  };
}

async function appendOwnerLedger(
  ledgerPath: string,
  event: Record<string, unknown>,
  create = false,
): Promise<void> {
  await mkdir(dirname(ledgerPath), { recursive: true, mode: 0o700 });
  const handle = await open(ledgerPath, create ? 'wx' : 'a', 0o600);
  try {
    await handle.writeFile(`${JSON.stringify(event)}\n`);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function recordKeysFor(fixture: CycleFixture, table: ImportRecordTable): string[] {
  return fixture.expectedRecords.filter((record) => record.table === table).map((record) => record.importKey);
}

async function assertFixtureKeysUnused(client: SupabaseClient, fixture: CycleFixture): Promise<void> {
  const parentKeys = [fixture.fullCaseRef, fixture.invoiceCaseRef, fixture.draftCaseRef];
  const titles = [fixture.fullTitle, fixture.invoiceTitle, fixture.draftTitle];
  const prKeys = recordKeysFor(fixture, 'purchase_requests');
  const invoiceKeys = recordKeysFor(fixture, 'procurement_invoices');
  const paymentKeys = recordKeysFor(fixture, 'payments');
  const refsFor = (table: ImportRecordTable) => fixture.expectedRecords.filter(record => record.table === table).map(record => record.referenceValue);
  const keyFilter = (keys: string[]) => `(${keys.map(key => `"${key.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')})`;
  const probes = [
    ['procurements.import_key', () => client.from('procurements').select('id').eq('org_id', ORG_ID).in('import_key', parentKeys)],
    ['procurements.title', () => client.from('procurements').select('id').eq('org_id', ORG_ID).in('title', titles)],
    ['purchase_requests.import_key', () => client.from('purchase_requests').select('id').eq('org_id', ORG_ID).filter('import_key', 'in', keyFilter(prKeys))],
    ['purchase_requests.legacy_key', () => client.from('purchase_requests').select('id').eq('org_id', ORG_ID).in('import_key', refsFor('purchase_requests'))],
    ['purchase_requests.reference_number', () => client.from('purchase_requests').select('id').eq('org_id', ORG_ID).in('reference_number', refsFor('purchase_requests'))],
    ['purchase_requests.external_ref', () => client.from('purchase_requests').select('id').eq('org_id', ORG_ID).in('external_ref', refsFor('purchase_requests'))],
    ['procurement_invoices.import_key', () => client.from('procurement_invoices').select('id').eq('org_id', ORG_ID).filter('import_key', 'in', keyFilter(invoiceKeys))],
    ['procurement_invoices.legacy_key', () => client.from('procurement_invoices').select('id').eq('org_id', ORG_ID).in('import_key', refsFor('procurement_invoices'))],
    ['procurement_invoices.reference_number', () => client.from('procurement_invoices').select('id').eq('org_id', ORG_ID).in('reference_number', refsFor('procurement_invoices'))],
    ['procurement_invoices.external_ref', () => client.from('procurement_invoices').select('id').eq('org_id', ORG_ID).in('external_ref', refsFor('procurement_invoices'))],
    ['payments.import_key', () => client.from('payments').select('id').eq('org_id', ORG_ID).filter('import_key', 'in', keyFilter(paymentKeys))],
    ['payments.legacy_key', () => client.from('payments').select('id').eq('org_id', ORG_ID).in('import_key', refsFor('payments'))],
    ['payments.reference_number', () => client.from('payments').select('id').eq('org_id', ORG_ID).in('reference_number', refsFor('payments'))],
  ] as const;

  const collisions: string[] = [];
  for (const [label, run] of probes) {
    const { data, error } = await run();
    if (error) throw new Error(`AC-IMP-CYCLE-001 preflight query failed (${label}): ${error.message}`);
    if (data?.length) collisions.push(label);
  }
  if (collisions.length) {
    throw new Error(
      `AC-IMP-CYCLE-001 fixture collision in ${collisions.join(', ')}; refusing import and cleanup for unowned rows`,
    );
  }
}

async function readOwnedRows(client: SupabaseClient, fixture: CycleFixture) {
  const parentKeys = [fixture.fullCaseRef, fixture.invoiceCaseRef, fixture.draftCaseRef];
  const parentsResult = await client
    .from('procurements')
    .select('id, import_key, title, import_batch_id')
    .eq('org_id', ORG_ID)
    .in('import_key', parentKeys);
  if (parentsResult.error) throw new Error(`AC-IMP-CYCLE-001 cleanup readback (procurements): ${parentsResult.error.message}`);

  const parents = (parentsResult.data ?? []) as OwnedParentRow[];
  const parentByRef = new Map<string, OwnedParentRow>();
  for (const parent of parents) {
    if (parentByRef.has(parent.import_key ?? '')) throw new Error('AC-IMP-CYCLE-001 cleanup found duplicate owned case keys; preserving rows');
    const expectedTitle = parent.import_key === fixture.fullCaseRef
      ? fixture.fullTitle
      : parent.import_key === fixture.invoiceCaseRef
        ? fixture.invoiceTitle
        : parent.import_key === fixture.draftCaseRef
          ? fixture.draftTitle
          : undefined;
    if (!expectedTitle || parent.title !== expectedTitle) {
      throw new Error('AC-IMP-CYCLE-001 cleanup found a case whose key/title identity does not match this run; preserving rows');
    }
    parentByRef.set(parent.import_key!, parent);
  }

  const children: OwnedChildRow[] = [];
  for (const table of ['payments', 'procurement_invoices', 'purchase_requests'] as const) {
    const keys = recordKeysFor(fixture, table);
    if (keys.length === 0) continue;
    const query = table === 'payments'
      ? client.from('payments').select('id, import_key, procurement_id, import_batch_id, import_identity_version, reference_number')
      : table === 'purchase_requests'
      ? client.from('purchase_requests').select('id, import_key, procurement_id, import_batch_id, import_identity_version, reference_number, external_ref')
        : client.from('procurement_invoices').select('id, import_key, procurement_id, import_batch_id, import_identity_version, reference_number, external_ref');
    const keyFilter = `(${keys.map(key => `"${key.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')})`;
    const { data, error } = await query.eq('org_id', ORG_ID).filter('import_key', 'in', keyFilter);
    if (error) throw new Error(`AC-IMP-CYCLE-001 cleanup readback (${table}): ${error.message}`);

    const tableRows = (data ?? []) as OwnedChildRow[];
    const seenKeys = new Set<string>();
    for (const row of tableRows) {
      const key = row.import_key ?? '';
      const expected = fixture.expectedRecords.find((record) => record.table === table && record.importKey === key);
      const parent = expected ? parentByRef.get(expected.parentCaseRef) : undefined;
      const actualReference = row.reference_number;
      const unexpectedExternalRef = table !== 'payments' && row.external_ref !== null;
      if (!expected || !parent || row.procurement_id !== parent.id || actualReference !== expected.referenceValue
        || row.import_identity_version !== 2 || unexpectedExternalRef || seenKeys.has(key)) {
        throw new Error(`AC-IMP-CYCLE-001 cleanup found an unowned or ambiguous ${table} row; preserving fixture rows`);
      }
      seenKeys.add(key);
      children.push(row);
    }
  }

  const expectedByTable = new Map<ImportRecordTable, Set<string>>();
  for (const record of fixture.expectedRecords) {
    const keys = expectedByTable.get(record.table) ?? new Set<string>();
    keys.add(record.importKey);
    expectedByTable.set(record.table, keys);
  }

  for (const table of ['payments', 'procurement_invoices', 'purchase_requests'] as const) {
    const ownedParents = [...parentByRef.values()].map((parent) => parent.id);
    if (!ownedParents.length) continue;
    const { data, error } = await client
      .from(table)
      .select('id, import_key, procurement_id, import_batch_id')
      .eq('org_id', ORG_ID)
      .in('procurement_id', ownedParents);
    if (error) throw new Error(`AC-IMP-CYCLE-001 cleanup parent check (${table}): ${error.message}`);
    const knownKeys = expectedByTable.get(table) ?? new Set<string>();
    const ownedIds = new Set(children.filter((row) => knownKeys.has(row.import_key ?? '')).map((row) => row.id));
    if ((data ?? []).some((row) => !ownedIds.has(row.id))) {
      throw new Error(`AC-IMP-CYCLE-001 cleanup found an unexpected ${table} child under an owned case; preserving fixture rows`);
    }
  }

  if ([...parents, ...children].some((row) => !row.import_batch_id)) {
    throw new Error('AC-IMP-CYCLE-001 cleanup found a row without its import-batch owner; preserving fixture rows');
  }
  const batchIds = new Set([...parents, ...children].map((row) => row.import_batch_id!));
  if (batchIds.size > 1) throw new Error('AC-IMP-CYCLE-001 cleanup found mixed import batches; preserving fixture rows');

  return { parents, children, parentByRef, importBatchId: [...batchIds][0] ?? null };
}

async function deleteOwnedChild(
  client: SupabaseClient,
  record: ExpectedImportRecord,
  row: OwnedChildRow,
): Promise<void> {
  const expectedReferenceColumn = 'reference_number';
  if (
    !row.import_batch_id
    || row.import_key !== record.importKey
    || record.referenceColumn !== expectedReferenceColumn
  ) {
    throw new Error(`AC-IMP-CYCLE-001 cleanup delete (${record.table}) lost its exact batch/key/reference owner; preserving rows`);
  }

  const { data, error } = record.table === 'payments'
    ? await client
      .from('payments')
      .delete()
      .eq('id', row.id)
      .eq('org_id', ORG_ID)
      .eq('procurement_id', row.procurement_id)
      .eq('import_key', record.importKey)
      .eq('import_batch_id', row.import_batch_id)
      .eq('reference_number', record.referenceValue)
      .select('id')
    : record.table === 'purchase_requests'
      ? await client
        .from('purchase_requests')
        .delete()
        .eq('id', row.id)
        .eq('org_id', ORG_ID)
        .eq('procurement_id', row.procurement_id)
        .eq('import_key', record.importKey)
        .eq('import_batch_id', row.import_batch_id)
        .eq('reference_number', record.referenceValue)
        .is('external_ref', null)
        .select('id')
      : await client
        .from('procurement_invoices')
        .delete()
        .eq('id', row.id)
        .eq('org_id', ORG_ID)
        .eq('procurement_id', row.procurement_id)
        .eq('import_key', record.importKey)
        .eq('import_batch_id', row.import_batch_id)
        .eq('reference_number', record.referenceValue)
        .is('external_ref', null)
        .select('id');
  if (error) throw new Error(`AC-IMP-CYCLE-001 cleanup delete (${record.table}): ${error.message}`);
  if (data?.length !== 1 || data[0].id !== row.id) {
    throw new Error(`AC-IMP-CYCLE-001 cleanup delete (${record.table}) did not remove its exact owner-ledger row`);
  }
}

async function cleanupFixture(client: SupabaseClient, fixture: CycleFixture, testInfo: TestInfo): Promise<void> {
  const owned = await readOwnedRows(client, fixture);
  const incompleteSuccessfulImport = testInfo.status === 'passed'
    && (owned.parents.length !== 3 || owned.children.length !== fixture.expectedRecords.length);
  await appendOwnerLedger(fixture.ledgerPath, {
    phase: 'readback-before-cleanup',
    parentIds: owned.parents.map((row) => row.id),
    childIds: owned.children.map((row) => row.id),
    importBatchId: owned.importBatchId,
    completeExpectedImport: !incompleteSuccessfulImport,
    testStatus: testInfo.status,
  });

  for (const table of ['payments', 'procurement_invoices', 'purchase_requests'] as const) {
    for (const row of owned.children.filter((child) => fixture.expectedRecords.some((record) => record.table === table && record.importKey === child.import_key))) {
      const expected = fixture.expectedRecords.find((record) => record.table === table && record.importKey === row.import_key);
      if (!expected) throw new Error(`AC-IMP-CYCLE-001 cleanup lost the expected ${table} reference; preserving rows`);
      await deleteOwnedChild(client, expected, row);
    }
  }

  for (const parent of owned.parents) {
    if (!parent.import_batch_id) {
      throw new Error('AC-IMP-CYCLE-001 cleanup lost the procurement import-batch owner; preserving rows');
    }
    const { data, error } = await client
      .from('procurements')
      .delete()
      .eq('id', parent.id)
      .eq('org_id', ORG_ID)
      .eq('import_key', parent.import_key)
      .eq('title', parent.title)
      .eq('import_batch_id', parent.import_batch_id)
      .select('id');
    if (error) throw new Error(`AC-IMP-CYCLE-001 cleanup delete (procurements): ${error.message}`);
    if (data?.length !== 1 || data[0].id !== parent.id) {
      throw new Error('AC-IMP-CYCLE-001 cleanup did not remove its exact owned procurement row');
    }
  }

  await assertFixtureKeysUnused(client, fixture);
  await appendOwnerLedger(fixture.ledgerPath, { phase: 'postflight-clean', testStatus: testInfo.status });
  if (incompleteSuccessfulImport) {
    throw new Error('AC-IMP-CYCLE-001 passed its UI journey without all 3 owned cases and 6 imported records present');
  }
}

/**
 * Build a real .xlsx buffer that matches the 10-column cycle sheet contract:
 * case_ref | type | project | title | case_status | vendor | external_ref | status | date | amount
 */
async function buildCycleXlsx(fixture: CycleFixture): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Cycles');

  // Header row (matches the fixed 10-column contract)
  ws.addRow([
    'case_ref',
    'type',
    'project',
    'title',
    'case_status',
    'vendor',
    'external_ref',
    'status',
    'date',
    'amount',
    // #505 / OD-TAX-1: a VI row must state its tax basis. `tax_treatment` has no default and
    // `tax_amount` requires an explicit 0 for "no tax" — a stored money figure whose
    // inclusive/exclusive status is unrecorded cannot be disambiguated afterwards. Non-VI rows
    // leave both blank; validate.ts only demands them on VI.
    'tax_treatment',
    'tax_amount',
  ]);

  // ── case-001: partial PR→VI→Payment (no PO/Quotation — still legal under Model-C) ──
  // PR row
  ws.addRow([fixture.fullCaseRef, 'PR', '', fixture.fullTitle, 'Draft', '', fixture.fullPrRef, '', '', '', '', '']);
  // VI row (required: status ∈ {Received,Scheduled}, date YYYY-MM-DD, plus the #505 tax basis)
  ws.addRow([fixture.fullCaseRef, 'VI', '', '', '', '', fixture.fullInvoiceRef, 'Received', '2024-03-15', '10000', 'exclusive', '1100']);
  // Payment row
  ws.addRow([fixture.fullCaseRef, 'Payment', '', '', '', '', fixture.fullPaymentRef, '', '2024-03-20', '10000', '', '']);

  // ── case-002: PR-less VI→Payment (Model-C: no PR or PO required) ────────────
  // VI row
  // The second VI states a DIFFERENT basis from the first on purpose: a fixture where every row
  // shares one treatment cannot tell a per-row read from a hardcoded constant.
  ws.addRow([fixture.invoiceCaseRef, 'VI', '', fixture.invoiceTitle, '', '', fixture.invoiceOnlyInvoiceRef, 'Received', '2024-04-01', '5000', 'inclusive', '0']);
  // Payment row
  ws.addRow([fixture.invoiceCaseRef, 'Payment', '', '', '', '', fixture.invoiceOnlyPaymentRef, '', '2024-04-05', '5000', '', '']);

  // Draft is a supported origination value for a PR-only case.
  ws.addRow([fixture.draftCaseRef, 'PR', '', fixture.draftTitle, 'Draft', '', fixture.draftPrRef, 'Draft', '', '', '', '']);

  // A fourth case contains an unsupported case status and must stay unwritten.
  ws.addRow([`e2e-invalid-${fixture.runTag}`, 'PR', '', `E2E Invalid ${fixture.runTag}`, 'Draft', '', '', 'Draft', '', '', '', '']);
  ws.addRow([`e2e-invalid-${fixture.runTag}`, 'Payment', '', '', 'Ordered', '', '', 'Scheduled', '', '', '', '']);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}

// ── Test ──────────────────────────────────────────────────────────────────────

// Known app bug #3311 (on production since v0.48.1): the row click after the import often opens no panel.
// Owner shipped v0.49.0 with this journey parked (2026-12-02); restore it in the #3311 fix.
test(
  'AC-IMP-CYCLE-001: admin imports a cycle xlsx with a full case and a PR-less case — both cases land in the procurement list',
  async ({ page }) => {
    const currentFixture = fixture;
    if (!currentFixture) throw new Error('AC-IMP-CYCLE-001 fixture was not safely preflighted');
    const { fullTitle, invoiceTitle } = currentFixture;

    const xlsx = await buildCycleXlsx(currentFixture);

    // ── Step 1: navigate to /procurement as admin ──────────────────────────────
    await login(page, 'admin@acme.test');
    // TEMP DIAG-1201 (revert after diagnosis): record every history write, click and drawer
    // insertion from before the app loads, drained to the console during the row-open wait.
    await page.addInitScript(() => {
      const log: unknown[] = [];
      (window as unknown as { __urlLog1201: unknown[] }).__urlLog1201 = log;
      const stamp = () => ({ t: Math.round(performance.now()), href: location.pathname + location.search });
      for (const method of ['replaceState', 'pushState'] as const) {
        const original = history[method].bind(history);
        Object.defineProperty(history, method, {
          value: (state: unknown, title: string, url?: string | URL) => {
            log.push({
              ...stamp(),
              kind: method,
              url: url === undefined ? null : String(url),
              stack: (new Error().stack ?? '').split('\n').slice(2, 14).join(' | ').slice(0, 1200),
            });
            return original(state, title, url);
          },
        });
      }
      document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const mine = [...document.querySelectorAll('button[aria-label^="Open E2E Full Case"]')].map((b) => { const r = b.getBoundingClientRect(); return `${b.getAttribute('aria-label')?.slice(-8)}@${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}x${Math.round(r.height)}`; });
        const me = event as MouseEvent;
        log.push({ ...stamp(), kind: 'click', target: target ? `${target.tagName}[${target.getAttribute('aria-label') ?? target.getAttribute('data-testid') ?? ''}]` : '?', x: me.clientX, y: me.clientY, cls: (target?.className?.toString() ?? '').slice(0, 120), role: target?.getAttribute('role'), text: (target?.textContent ?? '').slice(0, 80), rows: document.querySelectorAll('tbody tr, [role=row]').length, mine, path: event.composedPath().slice(0, 6).map((n) => (n as Element).tagName).join('>') });
      }, true);
      const st = () => (new Error().stack ?? '').split('\n').slice(2, 8).map((l) => l.replace(/https?:\/\/[^/]+\/assets\//, '')).join(' | ').slice(0, 700);
      document.addEventListener('scroll', (event) => {
        const n = event.target as Element | Document;
        const el = n instanceof Document ? document.scrollingElement : (n as Element);
        log.push({ ...stamp(), kind: 'scroll', who: n instanceof Document ? 'document' : `${(n as Element).tagName}.${((n as Element).className?.toString() ?? '').slice(0, 30)}`, top: el?.scrollTop, sh: el?.scrollHeight, ch: el?.clientHeight });
      }, true);
      for (const [obj, name] of [[Element.prototype, 'scrollIntoView'], [Element.prototype, 'scrollTo'], [HTMLElement.prototype, 'focus'], [window, 'scrollTo']] as const) {
        const orig = (obj as unknown as Record<string, (...a: unknown[]) => unknown>)[name];
        Object.defineProperty(obj, name, { configurable: true, value(this: unknown, ...a: unknown[]) {
          const t = this instanceof Element ? `${this.tagName}[${(this.getAttribute('aria-label') ?? this.textContent ?? '').slice(0, 30)}]@${Math.round(this.getBoundingClientRect().y)}` : 'window';
          log.push({ ...stamp(), kind: `call-${name}`, on: t, args: JSON.stringify(a).slice(0, 80), stack: st() });
          return orig.apply(this, a);
        } });
      }
      const topDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
      if (topDesc?.set) Object.defineProperty(Element.prototype, 'scrollTop', { configurable: true, get: topDesc.get, set(this: Element, v: number) { log.push({ ...stamp(), kind: 'set-scrollTop', on: this.tagName, v, stack: st() }); topDesc.set!.call(this, v); } });
      const watch = () => {
        const main = document.querySelector('.main-scroll');
        if (!main) return false;
        let last = main.scrollHeight;
        new ResizeObserver(() => { const h = main.scrollHeight; if (h !== last) { log.push({ ...stamp(), kind: 'main-height', from: last, to: h, top: main.scrollTop, rows: document.querySelectorAll('tbody tr').length, tables: document.querySelectorAll('table').length, busy: document.querySelectorAll('[aria-busy=true]').length }); last = h; } }).observe(main.firstElementChild ?? main);
        return true;
      };
      const iv = setInterval(() => { if (watch()) clearInterval(iv); }, 50);
      const ids = new WeakMap<Element, number>(); let nextId = 1;
      const idOf = (e: Element | null) => (e ? (ids.get(e) ?? (ids.set(e, nextId++), nextId - 1)) : 0);
      let lastMain = 0; let lastTop = -1; let lastBtn = '';
      const frame = () => {
        const main = document.querySelector('.main-scroll');
        const id = idOf(main); const top = main ? main.scrollTop : -1;
        if (id !== lastMain || top !== lastTop) { log.push({ ...stamp(), kind: 'frame', main: id, top }); lastMain = id; lastTop = top; }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      new MutationObserver((mutations) => {
        for (const m of mutations) {
          const t = m.target as Element;
          const st2 = t.getAttribute?.('style') ?? '';
          if (/display:\s*none/.test(st2) || t.hasAttribute?.('hidden') || t.getAttribute?.('inert') !== null && m.attributeName === 'inert') {
            log.push({ ...stamp(), kind: 'hide', attr: m.attributeName, el: `${t.tagName}.${(t.className?.toString() ?? '').slice(0, 40)}`, aria: t.getAttribute('aria-label'), style: st2.slice(0, 80), tr: t.querySelectorAll('tr').length });
          }
        }
      }).observe(document, { attributes: true, subtree: true, attributeFilter: ['style', 'hidden', 'inert'] });
      new MutationObserver((mutations) => {
        for (const m of mutations) for (const n of m.removedNodes) {
          if (n instanceof Element && n.querySelector('table, tr')) log.push({ ...stamp(), kind: 'removed-table', el: `${n.tagName}.${(n.className?.toString() ?? '').slice(0, 40)}`, parent: `${(m.target as Element).tagName}.${((m.target as Element).className?.toString() ?? '').slice(0, 40)}` });
        }
        for (const m of mutations) for (const n of m.addedNodes) {
          if (n instanceof Element && n.querySelector('table')) log.push({ ...stamp(), kind: 'added-table', el: `${n.tagName}.${(n.className?.toString() ?? '').slice(0, 40)}` });
        }
      }).observe(document, { childList: true, subtree: true });
      new MutationObserver((mutations) => {
        const main = document.querySelector('.main-scroll');
        if (!main) return;
        for (const m of mutations) {
          const t = m.target as Element;
          if (t === main || t.contains(main)) {
            const cs = getComputedStyle(main);
            log.push({ ...stamp(), kind: 'anc-attr', el: `${t.tagName}${t === main ? '(MAIN)' : ''}.${(t.className?.toString() ?? '').slice(0, 30)}`, attr: m.attributeName, old: (m.oldValue ?? '').slice(0, 100), now: (t.getAttribute(m.attributeName ?? '') ?? '').slice(0, 100), top: main.scrollTop, ovY: cs.overflowY, disp: cs.display });
          }
        }
      }).observe(document, { attributes: true, subtree: true, attributeOldValue: true, attributeFilter: ['style', 'class', 'data-scroll-locked', 'data-base-ui-scroll-locked'] });
      let downEl: Element | null = null;
      const desc = (n: Element | null) => (n ? `${n.tagName}[${(n.getAttribute('aria-label') ?? '').slice(-12)}]@${Math.round(n.getBoundingClientRect().y)}` : 'null');
      for (const type of ['mousedown', 'mouseup'] as const) {
        document.addEventListener(type, (event) => {
          const t = event.target instanceof Element ? event.target : null;
          if (type === 'mousedown') downEl = t;
          log.push({ ...stamp(), kind: type, y: (event as MouseEvent).clientY, target: desc(t), downConnected: downEl?.isConnected, sameAsDown: downEl === t });
        }, true);
      }
      const origFetch = window.fetch.bind(window);
      window.fetch = (...args: Parameters<typeof fetch>) => {
        const u = String(args[0] instanceof Request ? args[0].url : args[0]);
        if (/\/procurements|procurement_/.test(u)) {
          log.push({ ...stamp(), kind: 'fetch-start', url: u.slice(-110) });
          return origFetch(...args).then((r) => { log.push({ ...stamp(), kind: 'fetch-end', url: u.slice(-60), status: r.status }); return r; });
        }
        return origFetch(...args);
      };
      new MutationObserver((mutations) => {
        let added = 0; let removed = 0;
        for (const m of mutations) {
          for (const n of m.addedNodes) if (n instanceof Element && (n.matches('tr') || n.querySelector?.('tr'))) added += 1;
          for (const n of m.removedNodes) if (n instanceof Element && (n.matches('tr') || n.querySelector?.('tr'))) removed += 1;
        }
        if (added || removed) log.push({ ...stamp(), kind: 'rows-mutated', added, removed, rows: document.querySelectorAll('tbody tr').length });
      }).observe(document, { childList: true, subtree: true });
      window.addEventListener('popstate', () => log.push({ ...stamp(), kind: 'popstate' }));
      window.addEventListener('keydown', (event) => log.push({ ...stamp(), kind: 'keydown', url: event.key }), true);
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
    await page.goto('/procurement?view=table');
    await waitIndexReady(page);

    // Confirm neither case exists yet
    await expect(page.getByText(fullTitle)).not.toBeVisible({ timeout: 5_000 });
    await expect(page.getByText(invoiceTitle)).not.toBeVisible({ timeout: 5_000 });

    // ── Step 2: open the cycle import wizard ──────────────────────────────────
    // S19: reveal the existing import tools before opening the wizard.
    // Scoped to the page's own header: the rail renders a second button named "More" (its
    // collapsed nav group), and the route suspends before the header paints — an unscoped
    // locator clicks the rail group while the page is still loading and finds no import tools.
    await page
      .getByTestId('list-page-header')
      .getByRole('button', { name: 'More', exact: true })
      .click();
    // E15: button label is "Import cycle data" (not bare "Import cycle")
    const cycleImportBtn = page.getByRole('button', { name: /import cycle data/i });
    await expect(cycleImportBtn).toBeVisible({ timeout: 10_000 });
    await cycleImportBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 8_000 });

    // Title confirms it's the cycle wizard
    await expect(dialog.getByRole('heading', { name: /import procurement cycle/i })).toBeVisible();

    // ── Step 3: upload the xlsx ───────────────────────────────────────────────
    await dialog.getByLabel(/choose an \.xlsx file/i).setInputFiles({
      name: 'cycles.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: xlsx,
    });

    // ── Step 4: mapping step — auto-mapped (exact header names match contract) ─
    const nextBtn = dialog.getByRole('button', { name: /^next$/i });
    await expect(nextBtn).toBeEnabled({ timeout: 10_000 });
    await nextBtn.click();

    // ── Step 5: preview — four cases shown; zero writes yet ─────────────────────
    const summary = dialog.getByTestId('cycle-import-summary');
    await expect(summary).toBeVisible({ timeout: 10_000 });
    await expect(summary).toContainText('4 cases');
    await expect(summary).toContainText('6 records valid');

    // Both case refs visible in the preview tree
    await expect(dialog.getByText(currentFixture.fullCaseRef)).toBeVisible();
    await expect(dialog.getByText(currentFixture.invoiceCaseRef)).toBeVisible();

    // ── Step 6: confirm the import (the single explicit write) ────────────────
    const importBtn = dialog.getByRole('button', { name: /import \d+ record/i });
    await expect(importBtn).toBeEnabled({ timeout: 5_000 });
    await appendOwnerLedger(currentFixture.ledgerPath, { phase: 'import-started' });
    importStarted = true;
    await importBtn.click();

    // ── Step 7: result step shows created count ──────────────────────────────
    const resultSummary = dialog.getByTestId('cycle-result-summary');
    await expect(resultSummary).toBeVisible({ timeout: 30_000 });
    // Six records total across the three valid cases.
    await expect(resultSummary).toContainText('created');

    const { data: draftCase, error: draftError } = await admin!.from('procurements')
      .select('id,status').eq('org_id', ORG_ID).eq('import_key', currentFixture.draftCaseRef).single();
    expect(draftError).toBeNull();
    expect(draftCase?.status).toBe('Draft');
    const { data: draftPr, error: draftPrError } = await admin!.from('purchase_requests')
      .select('id,status').eq('procurement_id', draftCase!.id).eq('reference_number', currentFixture.draftPrRef);
    expect(draftPrError).toBeNull();
    expect(draftPr).toHaveLength(1);
    expect(draftPr![0].status).toBe('Draft');

    const { data: invalidCases, error: invalidError } = await admin!.from('procurements')
      .select('id').eq('org_id', ORG_ID).eq('title', `E2E Invalid ${currentFixture.runTag}`);
    expect(invalidError).toBeNull();
    expect(invalidCases).toEqual([]);

    // ── Step 8: Done — closes wizard and refetches list ───────────────────────
    await dialog.getByRole('button', { name: /^done$/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 10_000 });

    // ── GOAL ORACLE 1: BOTH cases appear in the procurement list ─────────────
    // The list auto-refetches on wizard close (didImport=true → onClose(true) → refetch).
    await expect(page.getByText(fullTitle)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(invoiceTitle)).toBeVisible({ timeout: 30_000 });

    // ── GOAL ORACLE 2 (F18): records actually landed — verify via detail page ─
    // Open this run's full case by clicking its row in the list.
    await page.getByRole('button', { name: `Open ${fullTitle}` }).click();
    // TEMP DIAG-1201 (revert after diagnosis): drain the address-write log while waiting.
    let diagSeen = 0;
    const diagDrain = async () => {
      const entries = JSON.parse(await page.evaluate(() => JSON.stringify((window as unknown as { __urlLog1201?: unknown[] }).__urlLog1201 ?? []))) as unknown[];
      for (const entry of entries.slice(diagSeen)) console.log('[diag1201]', JSON.stringify(entry));
      diagSeen = entries.length;
    };
    await diagDrain();
    const diagDeadline = Date.now() + 190_000;
    while (!(await page.getByRole('dialog').count()) && Date.now() < diagDeadline) {
      await page.waitForTimeout(400);
      await diagDrain();
    }
    await diagDrain();
    console.log('[diag1201] final', await page.evaluate(() => location.pathname + location.search));
    await page.getByRole('dialog').getByRole('link', { name: 'Open full page' }).click();

    // Wait for the detail page to load
    await page.waitForURL(/\/procurement\//, { timeout: 20_000 });

    // Navigate to the Files tab where the case ledger lives
    await page.getByRole('tab', { name: 'Files', exact: true }).click();

    // The PR and VI references from this run must appear in the ledger.
    await expect(page.getByText(currentFixture.fullPrRef)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(currentFixture.fullInvoiceRef)).toBeVisible({ timeout: 10_000 });

    // ── GOAL ORACLE 3 (F18): PR-less case also committed — verify via its detail ─
    await page.goBack();
    // goBack from documents tab goes back to overview, not index — navigate to index directly
    await page.goto('/procurement?view=table');
    await waitIndexReady(page);
    await page.getByRole('button', { name: `Open ${invoiceTitle}` }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'Open full page' }).click();
    await page.waitForURL(/\/procurement\//, { timeout: 20_000 });

    // Navigate to the Files tab
    await page.getByRole('tab', { name: 'Files', exact: true }).click();

    // The PR-less case's VI + Payment references from this run must land.
    await expect(page.getByText(currentFixture.invoiceOnlyInvoiceRef)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(currentFixture.invoiceOnlyPaymentRef)).toBeVisible({ timeout: 10_000 });
  },
);

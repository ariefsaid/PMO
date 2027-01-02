import { describe, it, expect } from 'vitest';
import {
  DECISION_QUEUE_PAGE_SIZE,
  buildDecisionQueueItems,
  compareDecisionQueueItems,
  formatWeekLabel,
  groupDecisionQueuePage,
  paginateDecisionQueueItems,
  type DecisionQueueItem,
} from './decisionQueueItems';
import type { MaterialRequestHeaderRow } from '@/src/lib/repositories/materialRequests';
import type { ApprovalPopulationEntry, ApprovalScope } from '@/src/lib/selectors/approvals';
import { formatCurrency } from '@/src/lib/format';
import { WAITING_KINDS, WAITING_KIND_META } from '@/src/lib/approvals/waitingKinds';

const t = (_key: string, fallback: string, options?: Record<string, unknown>) =>
  fallback.replace(/{{(\w+)}}/g, (_m, name) => String(options?.[name] ?? ''));

const scopeLabels: Record<ApprovalScope, string> = {
  all: 'All pending',
  ...Object.fromEntries(WAITING_KINDS.map((kind) => [kind, WAITING_KIND_META[kind].scopeLabel])),
} as Record<ApprovalScope, string>;

const allAllowed = WAITING_KINDS.filter((kind) => kind !== 'medical_release');
const NOW = new Date('2026-11-25T12:00:00Z');

describe('decisionQueueItems — unified mapping, ordering, search, and pagination', () => {
  it('maps every waiting decision kind except medical_release with title, requester, code, kind, amount, and age', () => {
    const entries: ApprovalPopulationEntry[] = [
      {
        key: 'procurement:p1',
        kind: 'procurement',
        createdAt: '2026-11-20T08:00:00Z',
        row: {
          id: 'p1', title: 'Steel supply', code: 'PR-101', status: 'Requested',
          requested_by_id: 'u1', requested_by: { full_name: 'Rina' },
          project: { name: 'Apollo' }, total_value: 25000, currency: 'USD', created_at: '2026-11-20T08:00:00Z',
        },
      },
      {
        key: 'timesheets:t1',
        kind: 'timesheets',
        createdAt: '2026-11-22',
        row: {
          id: 't1', user_id: 'u2', week_start_date: '2026-11-22', status: 'Submitted',
          owner: { full_name: 'Budi' },
          entries: [{ id: 'e1', hours: 16, project: { name: 'Apollo' }, work_order: { wo_number: 'WO-7', title: 'Roof' } }],
        },
      },
      {
        key: 'expense:ex1',
        kind: 'expense',
        createdAt: '2026-11-21T09:00:00Z',
        row: {
          claim: {
            id: 'ex1', claim_number: 'EXP-12', title: 'Site travel', amount: 450, currency: 'USD',
            created_at: '2026-11-21T09:00:00Z', claimant: { full_name: 'Citra' }, project: { name: 'Apollo' },
          },
          route: null,
        },
      },
      {
        key: 'invoice:inv1',
        kind: 'invoice',
        createdAt: '2026-11-23T08:00:00Z',
        row: {
          id: 'inv1', pmo_number: 'INV-009', customer_name: 'PT Maju', amount: 12000,
          tax_amount: 1200, tax_treatment: 'exclusive', currency: 'USD', created_at: '2026-11-23T08:00:00Z',
        },
      },
      {
        key: 'material:mr1',
        kind: 'material',
        createdAt: '2026-11-24T08:00:00Z',
        row: { requestId: 'mr1', stepPosition: 1, role: 'PM', label: 'Site check', actingFor: null, submittedAt: '2026-11-24T08:00:00Z' },
      },
      {
        key: 'leave:l1',
        kind: 'leave',
        createdAt: '2026-11-24',
        row: { id: 'l1', person_name: 'Dewi', type_name: 'Annual Leave', start_date: '2026-11-24', end_date: '2026-11-26', days: 3, reason: 'Family', status: 'Pending', can_decide: true, waiting_for_names: [] },
      },
      {
        key: 'imprest:rep:r1',
        kind: 'imprest',
        createdAt: '2026-11-21T08:00:00Z',
        row: { id: 'r1', float_id: 'f1', number: 'REP-4', status: 'Requested', amount: 3000, requested_at: '2026-11-21T08:00:00Z', float: { currency: 'USD', project: { name: 'North' } } },
      },
      {
        key: 'work_order_acceptance:acc1',
        kind: 'work_order_acceptance',
        createdAt: '2026-11-24T06:00:00Z',
        row: { id: 'acc1', project_id: 'p1', work_order_id: 'wo-9', acceptance_date: '2026-11-24', is_final: false, prepared_by: 'u1', prepared_at: '2026-11-24T06:00:00Z' },
      },
      {
        key: 'daily_report:d1',
        kind: 'daily_report',
        createdAt: '2026-11-23T07:00:00Z',
        row: { kind: 'daily_report', recordId: 'd1', projectId: null, title: 'WO-7 · Slab', createdAt: '2026-11-23T07:00:00Z' },
      },
      {
        key: 'medical_release:med1',
        kind: 'medical_release',
        createdAt: '2026-11-19T08:00:00Z',
        row: { id: 'med1', person_name: 'Ana', release_date: '2026-11-19', status: 'Pending', can_decide: true },
      },
    ];

    const headers = new Map<string, MaterialRequestHeaderRow>([['mr1', {
      id: 'mr1', number: 'MR-044', workOrderId: 'wo1', projectId: 'p1', neededBy: '2026-12-01',
      workOrder: null, sectionId: null, toWarehouseId: null, note: null, status: 'pending',
      round: 1, createdBy: 'u1', createdAt: '2026-11-23T08:00:00Z', submittedAt: '2026-11-24T08:00:00Z',
      transferDocumentId: null, transferCancelled: false, manifestNumber: null,
    }]]);
    const items = buildDecisionQueueItems({
      entries,
      scope: 'all',
      allowedKinds: allAllowed,
      search: '',
      scopeLabels,
      t,
      now: NOW,
      materialHeadersById: headers,
    });

    expect(items.map((item) => item.kind)).not.toContain('medical_release');
    expect(items).toHaveLength(9);

    const proc = items.find((i) => i.key === 'procurement:p1')!;
    expect(proc).toMatchObject({ title: 'Steel supply', requester: 'Rina', code: 'PR-101', kindLabel: 'Procurement cases', amount: 25000, ageDays: 5 });
    expect(proc.amountLabel).toBeTruthy();

    const mr = items.find((i) => i.key === 'material:mr1')!;
    expect(mr.code).toBe('MR-044');
    expect(mr.amount).toBeNull();
    expect(mr.amountLabel).toBeNull();

    const inv = items.find((i) => i.key === 'invoice:inv1')!;
    expect(inv.amount).toBe(13200);
    expect(inv.code).toBe('INV-009');

    const bast = items.find((i) => i.key === 'work_order_acceptance:acc1')!;
    expect(bast.href).toBe('/work-orders/wo-9');
  });

  it('orders oldest waiting (days) first, then largest numeric amount, non-money after money, then earlier createdAt, then key, with undated last (E06-REQ-03)', () => {
    const entries: ApprovalPopulationEntry[] = [
      // Undated item with huge amount — MUST sort after all dated items
      {
        key: 'procurement:undated',
        kind: 'procurement',
        createdAt: '',
        row: { id: 'undated', title: 'Undated', total_value: 999999, currency: 'USD', created_at: '' },
      },
      // Invalid date — MUST sort after dated items
      {
        key: 'procurement:bad-date',
        kind: 'procurement',
        createdAt: 'not-a-date',
        row: { id: 'bad-date', title: 'Bad date', total_value: 500000, currency: 'USD', created_at: 'not-a-date' },
      },
      // 2 days old, large amount
      {
        key: 'procurement:day2-large',
        kind: 'procurement',
        createdAt: '2026-11-23T08:00:00Z',
        row: { id: 'day2-large', title: 'Day 2 large', total_value: 90000, currency: 'USD', created_at: '2026-11-23T08:00:00Z' },
      },
      // 4 days old, non-money
      {
        key: 'daily_report:day4-nomoney',
        kind: 'daily_report',
        createdAt: '2026-11-21T01:00:00Z',
        row: { kind: 'daily_report', recordId: 'day4-nomoney', projectId: null, title: 'Day 4 report', createdAt: '2026-11-21T01:00:00Z' },
      },
      // 4 days old, smaller amount, earlier timestamp
      {
        key: 'procurement:day4-small',
        kind: 'procurement',
        createdAt: '2026-11-21T02:00:00Z',
        row: { id: 'day4-small', title: 'Day 4 small', total_value: 1000, currency: 'USD', created_at: '2026-11-21T02:00:00Z' },
      },
      // 4 days old, larger amount, later timestamp
      {
        key: 'procurement:day4-large-b',
        kind: 'procurement',
        createdAt: '2026-11-21T10:00:00Z',
        row: { id: 'day4-large-b', title: 'Day 4 large B', total_value: 5000, currency: 'USD', created_at: '2026-11-21T10:00:00Z' },
      },
      // 4 days old, same larger amount, earlier timestamp
      {
        key: 'procurement:day4-large-a',
        kind: 'procurement',
        createdAt: '2026-11-21T05:00:00Z',
        row: { id: 'day4-large-a', title: 'Day 4 large A', total_value: 5000, currency: 'USD', created_at: '2026-11-21T05:00:00Z' },
      },
      // 4 days old, same larger amount, exact same timestamp as large-a, key tie-break
      {
        key: 'expense:day4-large-a0',
        kind: 'expense',
        createdAt: '2026-11-21T05:00:00Z',
        row: { claim: { id: 'day4-large-a0', title: 'Expense tie', amount: 5000, currency: 'USD', created_at: '2026-11-21T05:00:00Z' }, route: null },
      },
    ];

    const items = buildDecisionQueueItems({
      entries,
      scope: 'all',
      allowedKinds: allAllowed,
      search: '',
      scopeLabels,
      t,
      now: NOW,
    });

    expect(items.map((item) => item.key)).toEqual([
      'expense:day4-large-a0', // 4d, $5000, 05:00, key 'expense:...' < 'procurement:...'
      'procurement:day4-large-a', // 4d, $5000, 05:00
      'procurement:day4-large-b', // 4d, $5000, 10:00
      'procurement:day4-small', // 4d, $1000
      'daily_report:day4-nomoney', // 4d, non-money after money
      'procurement:day2-large', // 2d, $90000 (younger than 4d)
      'procurement:undated', // undated, $999999
      'procurement:bad-date', // invalid date, $500000
    ]);
  });

  it('handles missing optional fields without throwing or producing NaN (E06-REQ-05)', () => {
    const entries: ApprovalPopulationEntry[] = [
      {
        key: 'invoice:partial',
        kind: 'invoice',
        createdAt: '',
        row: { id: 'partial' },
      },
      {
        key: 'expense:nan-amount',
        kind: 'expense',
        createdAt: '2026-11-20T00:00:00Z',
        row: { claim: { id: 'nan-amount', title: 'Broken claim', amount: Number.NaN, currency: '' }, route: null },
      },
      {
        key: 'timesheets:empty-entries',
        kind: 'timesheets',
        createdAt: '2026-11-20',
        row: { id: 'empty-entries', week_start_date: '2026-11-20', owner: null, entries: undefined },
      },
    ];

    const items = buildDecisionQueueItems({
      entries,
      scope: 'all',
      allowedKinds: allAllowed,
      search: '',
      scopeLabels,
      t,
      now: NOW,
    });

    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(Number.isNaN(item.amount ?? 0)).toBe(false);
      expect(Number.isNaN(item.ageDays ?? 0)).toBe(false);
      expect(item.title).toBeTruthy();
      expect(item.amountLabel ?? '').not.toContain('NaN');
    }
  });

  it.each([
    ['a fractional amount', 1234.56, 'USD', '$1,234.56'],
    ['a whole amount', 450, 'USD', '$450.00'],
    ['a true zero', 0, 'USD', '$0.00'],
    ['a missing amount', null, 'USD', null],
    ['an unusable currency', 450, '', null],
  ])('#3568 an expense claim row shows %s as the claim record does', (_case, amount, currency, label) => {
    const [item] = buildDecisionQueueItems({
      entries: [{
        key: 'expense:e1', kind: 'expense', createdAt: '2026-11-20T08:00:00Z',
        row: { claim: { id: 'e1', title: 'Taxi', amount, currency }, route: null },
      }] as unknown as ApprovalPopulationEntry[],
      scope: 'all', allowedKinds: allAllowed, search: '', scopeLabels, t, now: NOW,
    });
    expect(item.amountLabel).toBe(label);
    if (label) expect(item.amountLabel).toBe(formatCurrency(Number(amount), currency, { precision: 'minor' }));
  });

  it('filters by scope, allowedKinds, excludeKinds, and search query', () => {
    const entries: ApprovalPopulationEntry[] = [
      {
        key: 'procurement:p1',
        kind: 'procurement',
        createdAt: '2026-11-20T08:00:00Z',
        row: { id: 'p1', title: 'Steel beams', code: 'PR-001', total_value: 1000, currency: 'USD', created_at: '2026-11-20T08:00:00Z' },
      },
      {
        key: 'expense:e1',
        kind: 'expense',
        createdAt: '2026-11-20T08:00:00Z',
        row: { claim: { id: 'e1', claim_number: 'EXP-9', title: 'Steel boots', amount: 200, currency: 'USD', created_at: '2026-11-20T08:00:00Z' }, route: null },
      },
      {
        key: 'invoice:i1',
        kind: 'invoice',
        createdAt: '2026-11-20T08:00:00Z',
        row: { id: 'i1', customer_name: 'Steel Corp', amount: 5000, tax_amount: 0, tax_treatment: 'exclusive', currency: 'USD', created_at: '2026-11-20T08:00:00Z' },
      },
    ];

    // Invoice excluded via allowedKinds (e.g. PM role)
    const pmItems = buildDecisionQueueItems({
      entries,
      scope: 'all',
      allowedKinds: ['procurement', 'expense'],
      search: 'steel',
      scopeLabels,
      t,
      now: NOW,
    });
    expect(pmItems.map((i) => i.key)).toEqual(['procurement:p1', 'expense:e1']);

    // Scope narrowed to expense
    const expenseOnly = buildDecisionQueueItems({
      entries,
      scope: 'expense',
      allowedKinds: ['procurement', 'expense'],
      search: 'EXP-9',
      scopeLabels,
      t,
      now: NOW,
    });
    expect(expenseOnly.map((i) => i.key)).toEqual(['expense:e1']);

    // excludeKinds drops failed read cache
    const withoutProc = buildDecisionQueueItems({
      entries,
      scope: 'all',
      allowedKinds: ['procurement', 'expense'],
      excludeKinds: ['procurement'],
      search: '',
      scopeLabels,
      t,
      now: NOW,
    });
    expect(withoutProc.map((i) => i.key)).toEqual(['expense:e1']);
  });

  it('pages by the given size (25 by default) and clamps out-of-range page numbers cleanly (E06-REQ-04)', () => {
    expect(DECISION_QUEUE_PAGE_SIZE).toBe(25);
    expect(paginateDecisionQueueItems(Array.from({ length: 30 }, (_, i) => ({ key: `k${i}` })) as DecisionQueueItem[], 1).items).toHaveLength(25);
    const items = Array.from({ length: 12 }, (_, idx) => ({
      key: `procurement:p-${idx + 1}`,
    })) as DecisionQueueItem[];

    const page1 = paginateDecisionQueueItems(items, 1, 5);
    expect(page1).toMatchObject({ page: 1, pageCount: 3, total: 12, from: 1, to: 5 });
    expect(page1.items).toHaveLength(5);

    const page2 = paginateDecisionQueueItems(items, 2, 5);
    expect(page2).toMatchObject({ page: 2, pageCount: 3, total: 12, from: 6, to: 10 });
    expect(page2.items.map((i) => i.key)).toEqual(['procurement:p-6', 'procurement:p-7', 'procurement:p-8', 'procurement:p-9', 'procurement:p-10']);

    const page3 = paginateDecisionQueueItems(items, 3, 5);
    expect(page3).toMatchObject({ page: 3, pageCount: 3, total: 12, from: 11, to: 12 });
    expect(page3.items).toHaveLength(2);

    const stale = paginateDecisionQueueItems(items, 99, 5);
    expect(stale).toMatchObject({ page: 3, pageCount: 3, total: 12, from: 11, to: 12 });

    const invalid = paginateDecisionQueueItems(items, 0, 5);
    expect(invalid.page).toBe(1);

    const empty = paginateDecisionQueueItems([], 2);
    expect(empty).toMatchObject({ page: 1, pageCount: 1, total: 0, from: 0, to: 0, items: [] });

    // Direct comparator sanity check
    expect(compareDecisionQueueItems(
      { key: 'a', createdAtMs: 100, ageDays: 5, amount: 10 } as DecisionQueueItem,
      { key: 'b', createdAtMs: 100, ageDays: 5, amount: 20 } as DecisionQueueItem,
    )).toBeGreaterThan(0);
  });

  it('handles string invoice amounts, invoiceNumber priority, whitespace amounts, malformed week dates, non-duplicated imprest titles, and invoiceProjectNames', () => {
    const entries: ApprovalPopulationEntry[] = [
      {
        key: 'invoice:inv-str',
        kind: 'invoice',
        createdAt: '2026-11-23T08:00:00Z',
        row: {
          id: 'inv-str', si_number: 'SI-042', pmo_number: 'PMO-042', reference_number: 'PO-9',
          project_id: 'proj-alpha', customer_name: 'PT Maju', amount: '10000', tax_amount: 1000,
          tax_treatment: 'exclusive', currency: 'USD', created_at: '2026-11-23T08:00:00Z',
        },
      },
      {
        key: 'expense:ws',
        kind: 'expense',
        createdAt: '2026-11-23T08:00:00Z',
        row: { claim: { id: 'ws', title: 'Whitespace amount', amount: '   ', currency: 'USD', created_at: '2026-11-23T08:00:00Z' }, route: null },
      },
      {
        key: 'imprest:rep:r9',
        kind: 'imprest',
        createdAt: '2026-11-23T08:00:00Z',
        row: { id: 'r9', float_id: 'f9', number: 'REP-99', status: 'Requested', amount: 2500, requested_at: '2026-11-23T08:00:00Z', float: { currency: 'USD', project: { name: 'South' } } },
      },
    ];

    const invoiceProjectNames = new Map([['proj-alpha', 'Contractual Alpha Programme']]);
    const items = buildDecisionQueueItems({
      entries,
      scope: 'all',
      allowedKinds: allAllowed,
      search: '',
      scopeLabels,
      t,
      now: NOW,
      invoiceProjectNames,
    });

    const inv = items.find((i) => i.key === 'invoice:inv-str')!;
    expect(inv.amount).toBe(11000);
    expect(inv.code).toBe('SI-042');
    expect(inv.requester).toBe('Contractual Alpha Programme');
    expect(inv.projectName).toBe('Contractual Alpha Programme');

    const ws = items.find((i) => i.key === 'expense:ws')!;
    expect(ws.amount).toBeNull();
    expect(ws.amountLabel).toBeNull();

    const rep = items.find((i) => i.key === 'imprest:rep:r9')!;
    expect(rep.code).toBe('REP-99');
    expect(rep.title).toBe('Top-up to approve');
    expect(rep.title).not.toContain('REP-99');

    // Invoice matches contractual project-name search
    const byProject = buildDecisionQueueItems({
      entries,
      scope: 'all',
      allowedKinds: allAllowed,
      search: 'Contractual Alpha',
      scopeLabels,
      t,
      now: NOW,
      invoiceProjectNames,
    });
    expect(byProject.map((i) => i.key)).toEqual(['invoice:inv-str']);

    // Malformed hyphen segments and invalid calendar rollovers never coerce to a valid date
    expect(formatWeekLabel('2026--', t)).toBe('Week of —');
    expect(formatWeekLabel('2026-02-31', t)).toBe('Week of —');
    expect(formatWeekLabel('2026-11-22', t)).not.toContain('—');
  });

  it('rejects non-number/non-string amounts, blank si_number, non-ISO createdAt, and formats cross-year leave ranges and formatted timesheet hours', () => {
    const entries: ApprovalPopulationEntry[] = [
      {
        key: 'invoice:blank-si',
        kind: 'invoice',
        createdAt: '2026-11-20T08:00:00Z',
        row: {
          id: 'blank-si', si_number: '   ', pmo_number: 'PMO-77', reference_number: 'REF-1',
          customer_name: 'PT Blank', amount: false, tax_amount: 0, tax_treatment: 'exclusive',
          currency: 'USD', created_at: '2026-11-20T08:00:00Z',
        },
      },
      {
        key: 'expense:arr-amt',
        kind: 'expense',
        createdAt: '12345',
        row: { claim: { id: 'arr-amt', title: 'Array amount', amount: [], currency: 'USD', created_at: '12345' }, route: null },
      },
      {
        key: 'leave:cross-year',
        kind: 'leave',
        createdAt: '2026-11-21',
        row: {
          id: 'cross-year', person_name: 'Dewi', type_name: 'Annual Leave',
          start_date: '2026-12-30', end_date: '2027-01-02', days: 4, reason: 'Holiday',
          status: 'Pending', can_decide: true, waiting_for_names: [],
        },
      },
      {
        key: 'timesheets:ts-fmt',
        kind: 'timesheets',
        createdAt: '2026-11-22',
        row: {
          id: 'ts-fmt', user_id: 'u2', week_start_date: '2026-11-22', status: 'Submitted',
          // These add up to 4.029999999999999 in floating point (#3375).
          owner: null, entries: [4.01, 0.01, 0.01].map((hours, i) => ({ id: `e${i}`, hours, project: { name: 'Apollo' } })),
        },
      },
    ];

    const items = buildDecisionQueueItems({
      entries,
      scope: 'all',
      allowedKinds: allAllowed,
      search: '',
      scopeLabels,
      t,
      now: NOW,
    });

    const inv = items.find((i) => i.key === 'invoice:blank-si')!;
    expect(inv.code).toBe('PMO-77');
    expect(inv.amount).toBeNull();

    const arr = items.find((i) => i.key === 'expense:arr-amt')!;
    expect(arr.amount).toBeNull();
    expect(arr.createdAtMs).toBeNull();
    // Non-ISO numeric string sorts last as undated
    expect(items[items.length - 1].key).toBe('expense:arr-amt');

    const leave = items.find((i) => i.key === 'leave:cross-year')!;
    expect(leave.title).toContain('2026');
    expect(leave.title).toContain('2027');

    const ts = items.find((i) => i.key === 'timesheets:ts-fmt')!;
    expect(ts.amountLabel).toBe('4.03 hours');
  });

  it('writes an ISO day inside a database-listed title as a plain date', () => {
    const items = buildDecisionQueueItems({
      entries: [{ key: 'daily_report:d9', kind: 'daily_report', createdAt: '2026-12-20T07:00:00Z', row: { kind: 'daily_report', recordId: 'd9', projectId: null, title: 'WO-1 · Piling · 2026-12-20', createdAt: '2026-12-20T07:00:00Z' } }] as unknown as ApprovalPopulationEntry[],
      scope: 'all', allowedKinds: allAllowed, search: '', scopeLabels, t, now: NOW, materialHeadersById: new Map(),
    });
    expect(items[0].title).toBe('WO-1 · Piling · 20 Dec 2026');
  });

  it('a payment request carries its requester, project and amount, and is found by them', () => {
    const row = { kind: 'payment_request', recordId: 'r1', projectId: 'p1', title: 'PP-0001 · Rental', createdAt: '2026-11-20T07:00:00Z', requesterName: 'Ada', projectName: 'Tower A', amount: 1110000, currency: 'IDR', purchaseId: null };
    const build = (over: object, search = '') => buildDecisionQueueItems({
      entries: [{ key: 'payment_request:r1', kind: 'payment_request', createdAt: row.createdAt, row: { ...row, ...over } }] as unknown as ApprovalPopulationEntry[],
      scope: 'all', allowedKinds: ['payment_request'], search, scopeLabels, t, now: NOW, materialHeadersById: new Map(),
    });
    expect(build({})[0]).toMatchObject({ requester: 'Ada', projectName: 'Tower A', amount: 1110000, currency: 'IDR', amountLabel: expect.stringContaining('1,110,000') });
    expect(build({}, 'tower')).toHaveLength(1);
    expect(build({}, 'warehouse')).toHaveLength(0);
    expect(build({ amount: null })[0]).toMatchObject({ requester: 'Ada', amount: null, amountLabel: null });
  });
});

describe('#3863 — the invoice row names its work order and its author', () => {
  const entry = (extra: Record<string, unknown> = {}): ApprovalPopulationEntry => ({
    key: 'invoice:i9', kind: 'invoice', createdAt: '2026-11-20T08:00:00Z',
    row: {
      id: 'i9', customer_name: 'Client One', project_id: 'proj-b', reference_number: '4500012345', amount: 100, currency: 'USD',
      author_user_id: 'u2', author_user_ids: ['u1', 'u2'], work_order_id: 'wo-1', created_at: '2026-11-20T08:00:00Z', ...extra,
    },
  });
  const build = (row: ApprovalPopulationEntry, extra: Record<string, unknown> = {}, search = '') => buildDecisionQueueItems({
    entries: [row], scope: 'all', allowedKinds: allAllowed, search, scopeLabels, t, now: NOW,
    invoiceProjectNames: new Map([['proj-b', 'Warehouse B']]), ...extra,
  });
  const names = new Map<string, string | null>([['u1', 'Sinta Wibowo'], ['u2', 'Agus Pratama']]);
  const orders = new Map([['wo-1', 'WO-0042']]);
  const both = { invoiceAuthorNames: names, invoiceWorkOrderNumbers: orders };

  it('takes the work order number as code and the author names as requester, with the project as its own fact', () => {
    const [item] = build(entry(), both);
    expect(item).toMatchObject({ title: 'Client One', code: 'WO-0042', requester: 'Sinta Wibowo, Agus Pratama', projectName: 'Warehouse B' });
  });

  it('is found by the work order number, an author and still by the customer PO', () => {
    for (const query of ['WO-0042', 'Agus', '4500012345']) expect(build(entry(), both, query)).toHaveLength(1);
    expect(build(entry(), both, 'WO-9999')).toHaveLength(0);
  });

  it('keeps today’s code for an invoice with no work order, or one whose order the reader cannot see', () => {
    expect(build(entry({ work_order_id: null }), both)[0].code).toBe('4500012345');
    expect(build(entry({ work_order_id: 'wo-hidden' }), both)[0].code).toBe('4500012345');
    expect(build(entry({ work_order_id: null, pmo_number: 'INV-7' }), both)[0].code).toBe('INV-7');
  });

  it('keeps the project name until the author names arrive, and marks an author that was not found as empty', () => {
    expect(build(entry(), { invoiceAuthorNames: new Map() })[0].requester).toBe('Warehouse B');
    expect(build(entry(), { invoiceAuthorNames: new Map([['u1', null], ['u2', null]]) })[0]).toMatchObject({ requester: '—', projectName: 'Warehouse B' });
    expect(build(entry({ author_user_id: null, author_user_ids: [] }), both)[0].requester).toBe('—');
    expect(build(entry(), { invoiceAuthorNames: new Map([['u1', null], ['u2', 'Agus Pratama']]) })[0].requester).toBe('Agus Pratama');
  });
});

describe('groupDecisionQueuePage', () => {
  const make = (id: string, urgency: DecisionQueueItem['urgency'], own = false) => ({ key: id, urgency, own }) as DecisionQueueItem;
  const all = [make('a', 'overdue'), make('b', 'overdue'), make('c', 'overdue'), make('d', 'today'), make('e', 'later'), make('mine', 'later', true)];
  const shape = (from: number, to: number) => groupDecisionQueuePage(all.slice(from, to), all).map((g) => [g.urgency, g.items.map((i) => i.key).join(''), g.total, g.continued]);

  it('cuts the list at each change of urgency, keeps the order and counts the whole list', () => {
    expect(shape(0, 5)).toEqual([['overdue', 'abc', 3, false], ['today', 'd', 1, false], ['later', 'e', 1, false]]);
  });
  it('says when a page starts inside a group', () => {
    expect(shape(2, 4)).toEqual([['overdue', 'c', 3, true], ['today', 'd', 1, false]]);
    expect(shape(3, 5)[0]).toEqual(['today', 'd', 1, false]);
  });
  it('puts the person’s own claims after the groups, under no line and in no count', () => {
    expect(shape(4, 6)).toEqual([['later', 'e', 1, false], [null, 'mine', 0, false]]);
  });
});

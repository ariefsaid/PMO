/**
 * AC-BUD-050/053 — src/lib/repositories/budgetProjection.ts: the read seam for PMO's forward view
 * (`get_budget_projection`) + the CRUD seam for the category↔account map + the ETC upsert.
 *
 * Mirrors src/lib/db/budgets.test.ts's vi.hoisted builder pattern (mockRpc for the projection RPC,
 * mockFrom chain for the map CRUD + the ETC upsert).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockRpc, mockFrom, mockSelect, mockEq, mockIn, mockOrder, mockGt, mockLimit, mockUpdate, mockDelete, mockInsert, mockUpsert, mockSingle, mockInvoke } =
  vi.hoisted(() => {
    const mockRpc = vi.fn();
    const mockFrom = vi.fn();
    const mockSelect = vi.fn();
    const mockEq = vi.fn();
    const mockIn = vi.fn();
    const mockOrder = vi.fn();
    const mockGt = vi.fn();
    const mockLimit = vi.fn();
    const mockUpdate = vi.fn();
    const mockDelete = vi.fn();
    const mockInsert = vi.fn();
    const mockUpsert = vi.fn();
    const mockSingle = vi.fn();
    const mockInvoke = vi.fn();
    return { mockRpc, mockFrom, mockSelect, mockEq, mockIn, mockOrder, mockGt, mockLimit, mockUpdate, mockDelete, mockInsert, mockUpsert, mockSingle, mockInvoke };
  });

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { from: mockFrom, rpc: mockRpc, functions: { invoke: mockInvoke } },
}));

// HIGH-D: the retry seam delegates to the ONE budget push in the DAL — mocked here so this file proves
// the SEAM's own job (resolve the project's Active version from DB truth, refuse when there is none).
const { retryBudgetPushMock } = vi.hoisted(() => ({ retryBudgetPushMock: vi.fn() }));
vi.mock('@/src/lib/db/budgets', () => ({ retryBudgetPush: retryBudgetPushMock }));

import {
  writeBudgetAccountMapIfUnchanged,
  fetchBudgetComparison,
  fetchBudgetProjection,
  fetchBudgetPushStatus,
  fetchActiveBudgetCategoryPhasing,
  listBudgetFiscalYears,
  fetchProjectFiscalCalendar,
  fetchPmoFiscalCalendar,
  retryActiveBudgetPush,
  releaseActiveBudgetPushHold,
  listBudgetPostingAccountCatalogue,
  listBudgetCategoryAccountMap,
  createBudgetCategoryAccountMapRow,
  updateBudgetCategoryAccountMapRow,
  deleteBudgetCategoryAccountMapRow,
  setBudgetPushAccount,
  upsertBudgetProjectionEtc,
} from './budgetProjection';
import { AppError } from '@/src/lib/appError';
import { Constants } from '@/src/lib/supabase/database.types';

describe('PMO fiscal calendar (#2329)', () => {
  beforeEach(() => { mockRpc.mockReset(); });

  it('AC-FCAL-010 reads the PMO calendar of an organization with no accounting system, in the accounting-system shape', async () => {
    const calendar = {
      status: 'resolved',
      project: { start: '2026-06-01', end: '2027-08-31' },
      years: [
        { name: '2026-2027', start: '2026-04-01', end: '2027-03-31' },
        { name: '2027-2028', start: '2027-04-01', end: '2028-03-31' },
      ],
    };
    mockRpc.mockResolvedValueOnce({ data: calendar, error: null });
    await expect(fetchPmoFiscalCalendar('project-1')).resolves.toEqual(calendar);
    expect(mockRpc).toHaveBeenCalledWith('get_pmo_fiscal_calendar', { p_project_id: 'project-1' });
  });

  it('AC-FCAL-010 keeps a not-set calendar explicit and rejects a project the caller cannot see', async () => {
    mockRpc.mockResolvedValueOnce({ data: { status: 'unresolved', project: { start: '2026-06-01', end: null } }, error: null });
    await expect(fetchPmoFiscalCalendar('project-1')).resolves.toEqual({ status: 'unresolved', project: { start: '2026-06-01', end: null } });

    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(fetchPmoFiscalCalendar('project-1')).rejects.toBeInstanceOf(AppError);

    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'boom', code: '42501' } });
    await expect(fetchPmoFiscalCalendar('project-1')).rejects.toBeInstanceOf(AppError);
  });
});

describe('current project fiscal calendar read', () => {
  it('sends only the exact project calendar request and preserves opaque returned dates and names', async () => {
    mockInvoke.mockResolvedValueOnce({
      data: {
        status: 'resolved',
        project: { start: '2025-06-15', end: '2027-02-15' },
        years: [
          { name: 'FY opaque A', start: '2025-04-01', end: '2026-03-31' },
          { name: 'FY opaque B', start: '2026-04-01', end: '2027-03-31' },
        ],
      },
      error: null,
    });
    await expect(fetchProjectFiscalCalendar('project-1')).resolves.toEqual({
      status: 'resolved',
      project: { start: '2025-06-15', end: '2027-02-15' },
      years: [
        { name: 'FY opaque A', start: '2025-04-01', end: '2026-03-31' },
        { name: 'FY opaque B', start: '2026-04-01', end: '2027-03-31' },
      ],
    });
    expect(mockInvoke).toHaveBeenCalledWith('external-items', {
      body: { purpose: 'budget-project-calendar', projectId: 'project-1' },
    });
  });

  it('keeps unresolved statuses explicit and rejects malformed DTOs or transport errors', async () => {
    mockInvoke.mockResolvedValueOnce({
      data: { status: 'unresolved', project: { start: '2025-06-15', end: '2027-02-15' } },
      error: null,
    });
    await expect(fetchProjectFiscalCalendar('project-1')).resolves.toEqual({
      status: 'unresolved', project: { start: '2025-06-15', end: '2027-02-15' },
    });

    mockInvoke.mockResolvedValueOnce({ data: { status: 'resolved', years: [] }, error: null });
    await expect(fetchProjectFiscalCalendar('project-1')).rejects.toBeInstanceOf(AppError);

    mockInvoke.mockResolvedValueOnce({ data: null, error: { message: 'offline', code: 'FETCH_ERROR' } });
    await expect(fetchProjectFiscalCalendar('project-1')).rejects.toBeInstanceOf(AppError);
  });

  it('rejects impossible civil dates and duplicate current fiscal-year names', async () => {
    mockInvoke.mockResolvedValueOnce({
      data: {
        status: 'resolved', project: { start: '2025-02-31', end: '2026-03-31' },
        years: [{ name: 'FY-one', start: '2025-04-01', end: '2026-03-31' }],
      }, error: null,
    });
    await expect(fetchProjectFiscalCalendar('project-1')).rejects.toBeInstanceOf(AppError);

    mockInvoke.mockResolvedValueOnce({
      data: {
        status: 'resolved', project: { start: '2025-04-01', end: '2027-03-31' },
        years: [
          { name: 'FY-duplicate', start: '2025-04-01', end: '2026-03-31' },
          { name: 'FY-duplicate', start: '2026-04-01', end: '2027-03-31' },
        ],
      }, error: null,
    });
    await expect(fetchProjectFiscalCalendar('project-1')).rejects.toBeInstanceOf(AppError);
  });
});

function makeRpcBuilder(resolved: { data: unknown; error: unknown }) {
  const builder = {
    then: (resolve: (v: typeof resolved) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(resolved).then(resolve, reject),
  };
  mockRpc.mockReturnValue(builder);
  return builder;
}

function makeFromBuilder(resolved: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  builder.select = mockSelect.mockReturnValue(builder);
  builder.eq = mockEq.mockReturnValue(builder);
  builder.in = mockIn.mockReturnValue(builder);
  builder.order = mockOrder.mockReturnValue(builder);
  builder.update = mockUpdate.mockReturnValue(builder);
  builder.delete = mockDelete.mockReturnValue(builder);
  builder.insert = mockInsert.mockReturnValue(builder);
  builder.upsert = mockUpsert.mockReturnValue(builder);
  builder.single = mockSingle.mockReturnValue(builder);
  builder.then = (resolve: (v: typeof resolved) => void, reject?: (e: unknown) => void) =>
    Promise.resolve(resolved).then(resolve, reject);
  mockFrom.mockReturnValue(builder);
  return builder;
}

/**
 * ⚑ FU-2 round 4, FINDING 2 — A POSTGREST-FAITHFUL FAKE FOR A PAGED READ.
 *
 * `makeFromBuilder` above resolves whatever it is handed, which is precisely what a truncation test
 * cannot use: the real server refuses to return more than `max_rows` (`supabase/config.toml`) and
 * signals NOTHING when it does — HTTP 200, a SHORT body, `error === null`. So this builder applies that
 * cap ITSELF, and answers `.gt('id', cursor).limit(n)` the way keyset paging expects. An UNPAGED read
 * against it gets exactly one capped page (the shipped defect); a paged one walks the whole set.
 */
const SERVER_MAX_ROWS = 1000; // supabase/config.toml `max_rows` — pinned by src/lib/pagedRead.config.test.ts
type PhasingDbRow = { id: string; category: string; fiscal_year: string | null };

function makeKeysetFromBuilder(
  allRows: PhasingDbRow[],
  error: { message: string; code?: string } | null = null,
) {
  /** One request per page actually issued — what proves the loop ran, and where it resumed. */
  const requests: Array<{ afterId: string | null; limit: number }> = [];
  mockFrom.mockImplementation(() => {
    let afterId: string | null = null;
    let requested = Number.POSITIVE_INFINITY; // an unpaged read asks for "everything" and is capped
    const builder: Record<string, unknown> = {};
    builder.select = mockSelect.mockReturnValue(builder);
    builder.eq = mockEq.mockReturnValue(builder);
    builder.order = mockOrder.mockReturnValue(builder);
    builder.gt = mockGt.mockImplementation((_column: string, value: string) => {
      afterId = value;
      return builder;
    });
    builder.limit = mockLimit.mockImplementation((n: number) => {
      requested = n;
      return builder;
    });
    builder.then = (resolve: (v: { data: unknown; error: unknown }) => void, reject?: (e: unknown) => void) => {
      requests.push({ afterId, limit: requested });
      if (error) return Promise.resolve({ data: null, error }).then(resolve, reject);
      const start = afterId === null ? 0 : allRows.findIndex((r) => r.id === afterId) + 1;
      const data = allRows.slice(start, start + Math.min(requested, SERVER_MAX_ROWS));
      return Promise.resolve({ data, error: null }).then(resolve, reject);
    };
    return builder;
  });
  return requests;
}

beforeEach(() => {
  mockRpc.mockReset();
  mockInvoke.mockReset();
  mockFrom.mockReset();
  mockSelect.mockReset();
  mockEq.mockReset();
  mockIn.mockReset();
  mockOrder.mockReset();
  mockGt.mockReset();
  mockLimit.mockReset();
  mockUpdate.mockReset();
  mockDelete.mockReset();
  mockInsert.mockReset();
  mockUpsert.mockReset();
  mockSingle.mockReset();
});

describe('fetchBudgetProjection (AC-BUD-050/053)', () => {
  it('calls the RPC with the project + fiscal year and maps snake_case → camelCase, numeric strings → numbers', async () => {
    makeRpcBuilder({
      data: [
        {
          category: 'Labor',
          pmo_budget_amount: 100000,
          actuals_to_date: 40000,
          actuals_as_of: '2026-03-04T09:00:00+00:00',
          pmo_etc: 35000,
          projected_final_cost: 75000,
          projected_variance: 25000,
          projected_utilization: 0.75,
          attribution_known: true,
        },
      ],
      error: null,
    });

    const rows = await fetchBudgetProjection('proj-1', '2026');

    expect(mockRpc).toHaveBeenCalledWith('get_budget_projection', {
      p_project_id: 'proj-1',
      p_fiscal_year: '2026',
    });
    expect(rows).toEqual([
      {
        category: 'Labor',
        pmoBudgetAmount: 100000,
        actualsToDate: 40000,
        actualsAsOf: '2026-03-04T09:00:00+00:00',
        pmoEtc: 35000,
        projectedFinalCost: 75000,
        projectedVariance: 25000,
        projectedUtilization: 0.75,
        attributionKnown: true,
      },
    ]);
  });

  it('a null pmo_budget_amount (no budget line for the category) stays null — never coerced to 0', async () => {
    makeRpcBuilder({
      data: [
        {
          category: 'Materials',
          pmo_budget_amount: null,
          actuals_to_date: 500,
          pmo_etc: 0,
          projected_final_cost: 500,
          projected_variance: -500,
          projected_utilization: null,
          push_state: null,
          push_error: null,
        },
      ],
      error: null,
    });

    const rows = await fetchBudgetProjection('proj-1', '2026');
    expect(rows[0].pmoBudgetAmount).toBeNull();
    expect(rows[0].projectedUtilization).toBeNull();
  });

  /**
   * ⚑ BLOCK 2 (FU-2 round 2) — F-D reaches the surface, because the surface must be able to tell "this
   * category has NO line" (`-EAC` is honest) from "this category has lines PMO cannot place in this
   * year" (it holds real money and nothing about it may be stated). Both arrive as a NULL amount.
   */
  it('F-D: a suppressed attribution is carried to the surface, so a NULL amount can explain itself', async () => {
    makeRpcBuilder({
      data: [
        {
          category: 'Labor',
          pmo_budget_amount: null,
          actuals_to_date: 30000,
          pmo_etc: 0,
          projected_final_cost: 30000,
          projected_variance: null,
          projected_utilization: null,
          attribution_known: false,
        },
      ],
      error: null,
    });
    expect((await fetchBudgetProjection('proj-1', '2026'))[0].attributionKnown).toBe(false);
  });

  it('F-D fails OPEN on an older RPC shape — an absent column never invents a suppression', async () => {
    makeRpcBuilder({
      data: [
        {
          category: 'Labor',
          pmo_budget_amount: 100000,
          actuals_to_date: 30000,
          pmo_etc: 0,
          projected_final_cost: 30000,
          projected_variance: 70000,
          projected_utilization: 0.3,
        },
      ],
      error: null,
    });
    expect((await fetchBudgetProjection('proj-1', '2026'))[0].attributionKnown).toBe(true);
  });

  // ⚑ C-1/C-2 (rendered Discover pass, 2026-07-22) — NULL is LOAD-BEARING on every money column: it is
  // the difference between "zero" and "not knowable". The old mapper coerced with `?? 0`, which
  // re-invents the exact defect the RPC change removed, one layer up.
  it('C-1 preserves a NULL actuals figure — it means UNOBTAINABLE, never 0', async () => {
    makeRpcBuilder({
      data: [
        {
          category: 'Equipment',
          pmo_budget_amount: 20000,
          actuals_to_date: null,
          pmo_etc: 0,
          projected_final_cost: null,
          projected_variance: null,
          projected_utilization: null,
        },
      ],
      error: null,
    });

    const rows = await fetchBudgetProjection('proj-1', '2026');
    expect(rows[0].actualsToDate).toBeNull();
    expect(rows[0].projectedFinalCost).toBeNull();
    expect(rows[0].projectedVariance).toBeNull();
    expect(rows[0].projectedUtilization).toBeNull();
    // the PMO-owned halves are still stated — they never depended on the ERP map
    expect(rows[0].pmoBudgetAmount).toBe(20000);
  });

  it('C-1 a real, computed zero survives as 0 — the distinction is the whole point', async () => {
    makeRpcBuilder({
      data: [
        {
          category: 'Labor',
          pmo_budget_amount: 10000,
          actuals_to_date: 0,
          pmo_etc: 0,
          projected_final_cost: 0,
          projected_variance: 10000,
          projected_utilization: 0,
        },
      ],
      error: null,
    });

    const rows = await fetchBudgetProjection('proj-1', '2026');
    expect(rows[0].actualsToDate).toBe(0);
    expect(rows[0].projectedUtilization).toBe(0);
  });

  // ⚑ NEW-4 (rendered re-verification, 2026-07-22) — the ledger's READING is itself an input, and the
  // seam must carry it. Without `actualsAsOf` the surface cannot tell "no ERP account is mapped" from
  // "nobody has ever read this project-year's ledger", and it cannot date a figure it does show.
  it('NEW-4 carries actualsAsOf — a never-read ledger is null, and it is never invented', async () => {
    makeRpcBuilder({
      data: [
        {
          category: 'Labor',
          pmo_budget_amount: 10000,
          actuals_to_date: null,
          actuals_as_of: null,
          pmo_etc: 0,
          projected_final_cost: null,
          projected_variance: null,
          projected_utilization: null,
        },
      ],
      error: null,
    });
    const rows = await fetchBudgetProjection('proj-1', '2026');
    expect(rows[0].actualsAsOf).toBeNull();
    expect(rows[0].actualsToDate).toBeNull();
  });

  it('NEW-4 a project-year that HAS been read carries the reading timestamp through unchanged', async () => {
    makeRpcBuilder({
      data: [
        {
          category: 'Labor',
          pmo_budget_amount: 10000,
          actuals_to_date: 0,
          actuals_as_of: '2026-03-04T09:00:00+00:00',
          pmo_etc: 0,
          projected_final_cost: 0,
          projected_variance: 10000,
          projected_utilization: 0,
        },
      ],
      error: null,
    });
    const rows = await fetchBudgetProjection('proj-1', '2026');
    expect(rows[0].actualsAsOf).toBe('2026-03-04T09:00:00+00:00');
  });

  it('an empty result (no versions/actuals/ETC yet) resolves to an empty array, not a throw', async () => {
    makeRpcBuilder({ data: [], error: null });
    expect(await fetchBudgetProjection('proj-1', '2026')).toEqual([]);
  });

  it('throws an AppError (code preserved) on an RPC error — e.g. cross-org / RLS 42501', async () => {
    makeRpcBuilder({ data: null, error: { message: 'not authorized', code: '42501' } });
    await expect(fetchBudgetProjection('proj-1', '2026')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('fetchBudgetComparison (budget-whole-project AC-013/015)', () => {
  it('passes the tagged year argument and preserves unknown money, known zero, and ledger provenance', async () => {
    makeRpcBuilder({
      data: [
        {
          category: 'Labor',
          budget_total: 100,
          recorded: 0,
          recorded_as_of: '2026-11-01T10:00:00+00:00',
          mapped: true,
          has_ledger: true,
          remaining: 100,
          percent_used: 0,
        },
        {
          category: 'Equipment',
          budget_total: null,
          recorded: null,
          recorded_as_of: null,
          mapped: false,
          has_ledger: false,
          remaining: null,
          percent_used: null,
        },
        {
          category: 'Materials',
          budget_total: 0,
          recorded: 25,
          recorded_as_of: '2026-11-02T10:00:00+00:00',
          mapped: true,
          has_ledger: true,
          remaining: -25,
          percent_used: null,
        },
      ],
      error: null,
    });

    const rows = await fetchBudgetComparison('proj-1', 'FY-opaque');

    expect(mockRpc).toHaveBeenCalledWith('get_budget_comparison', {
      p_project_id: 'proj-1',
      p_fiscal_year: 'FY-opaque',
    });
    expect(rows).toEqual([
      {
        category: 'Labor',
        budgetTotal: 100,
        recorded: 0,
        recordedAsOf: '2026-11-01T10:00:00+00:00',
        mapped: true,
        hasLedger: true,
        remaining: 100,
        percentUsed: 0,
      },
      {
        category: 'Equipment',
        budgetTotal: null,
        recorded: null,
        recordedAsOf: null,
        mapped: false,
        hasLedger: false,
        remaining: null,
        percentUsed: null,
      },
      {
        category: 'Materials',
        budgetTotal: 0,
        recorded: 25,
        recordedAsOf: '2026-11-02T10:00:00+00:00',
        mapped: true,
        hasLedger: true,
        remaining: -25,
        percentUsed: null,
      },
    ]);
  });

  it('passes null explicitly for all-years comparison, including when there are no rows', async () => {
    makeRpcBuilder({ data: [], error: null });

    await expect(fetchBudgetComparison('proj-1', null)).resolves.toEqual([]);
    expect(mockRpc).toHaveBeenCalledWith('get_budget_comparison', {
      p_project_id: 'proj-1',
      p_fiscal_year: null,
    });
  });

  it('propagates comparison RPC failures instead of showing an empty or zeroed result', async () => {
    makeRpcBuilder({ data: null, error: { message: 'not authorized', code: '42501' } });

    await expect(fetchBudgetComparison('proj-1', null)).rejects.toMatchObject({ code: '42501' });
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════
// C-5 — the push status moved to its own PROJECT-grained read. It used to ride on every projection
// cell and be read off `rows[0]`, which made a project-wide money alarm hostage to the grid having
// rows at all (C-3 makes the empty grid reachable) and left no room for `erp_budget_name`.
// ════════════════════════════════════════════════════════════════════════════════════════════════
describe('fetchBudgetPushStatus (C-5)', () => {
  it('C-5 reads the status at PROJECT grain — no fiscal year is passed, so no year can hide it', async () => {
    makeRpcBuilder({ data: [{ push_state: 'pushed', push_error: null, unmapped_categories: null,
                              erp_budget_name: 'BUDGET-0007', fiscal_year: '2025-2026', pushed_at: '2026-07-01T00:00:00Z' }],
                     error: null });
    const status = await fetchBudgetPushStatus('proj-1');
    expect(mockRpc).toHaveBeenCalledWith('get_budget_push_status', { p_project_id: 'proj-1' });
    expect(status).toHaveLength(1);
    expect(status[0].pushState).toBe('pushed');
    expect(status[0].erpBudgetName).toBe('BUDGET-0007');
    expect(status[0].fiscalYear).toBe('2025-2026');
  });

  // ⚑ AC-BFY-025 / finding 6 — a fan-out is reported PER YEAR. Taking `data[0]` here hid the failed
  // year behind the pushed one (the RPC orders by `pushed_at`, so the pushed row commonly came first):
  // the screen said "healthy" while ERPNext enforced NO overspend control for the other year.
  it('AC-BFY-025 returns EVERY expected year — a failed year is never hidden behind a pushed one', async () => {
    makeRpcBuilder({
      data: [
        { push_state: 'pushed', push_error: null, unmapped_categories: null, erp_budget_name: 'BUDGET-0007',
          fiscal_year: '2026', pushed_at: '2026-07-01T00:00:00Z', hold_releasable: false, stale_attribution: false },
        { push_state: 'never-pushed', push_error: null, unmapped_categories: null, erp_budget_name: null,
          fiscal_year: '2027', pushed_at: null, hold_releasable: false, stale_attribution: false },
      ],
      error: null,
    });
    const status = await fetchBudgetPushStatus('proj-1');
    expect(status.map((r) => [r.fiscalYear, r.pushState])).toEqual([['2026', 'pushed'], ['2027', 'never-pushed']]);
  });

  // ⚑ FR-BFY-056 — the drift flag rides on the row so the surface can say WHY the budget column went
  // blank ("phase these lines"), instead of leaving a bare dash on a money screen.
  it('AC-BFY-025 carries stale_attribution per year, failing CLOSED on an older RPC shape', async () => {
    makeRpcBuilder({
      data: [
        { push_state: 'pushed', fiscal_year: '2026', stale_attribution: true },
        { push_state: 'pushed', fiscal_year: '2027' },
      ],
      error: null,
    });
    const status = await fetchBudgetPushStatus('proj-1');
    expect(status[0].staleAttribution).toBe(true);
    expect(status[1].staleAttribution).toBe(false);
  });

  // ⚑ NEW-6 (audit round 4) — `unmapped_categories` was WRITE-ONLY. The dispatch gate persists the NAMES
  // of the categories that blocked the push (FR-BUD-113 collected them precisely so the operator gets a
  // to-do list), but the read seam dropped them on the floor, so the screen could only ever show the bare
  // code `budget-category-unmapped`. The code stays in `pushError`; the names ride alongside.
  it('NEW-6 surfaces the recorded unmapped_categories alongside the push_error CODE', async () => {
    makeRpcBuilder({ data: [{ push_state: 'failed', push_error: 'budget-category-unmapped',
                              unmapped_categories: ['Materials', 'Subcontract'],
                              erp_budget_name: null, fiscal_year: '2026', pushed_at: null }], error: null });
    const status = await fetchBudgetPushStatus('proj-1');
    expect(status[0].unmappedCategories).toEqual(['Materials', 'Subcontract']);
    expect(status[0].pushError).toBe('budget-category-unmapped'); // the CODE is never replaced by the names
  });

  it('NEW-6 a failure unrelated to the map reports null categories, never a fabricated empty list', async () => {
    makeRpcBuilder({ data: [{ push_state: 'failed', push_error: 'external-unreachable', unmapped_categories: null,
                              erp_budget_name: null, fiscal_year: '2026', pushed_at: null }], error: null });
    expect((await fetchBudgetPushStatus('proj-1'))[0].unmappedCategories).toBeNull();
  });

  it('C-5 an org with no ERP tier resolves to an EMPTY list, never a throw and never a fabricated row', async () => {
    makeRpcBuilder({ data: [], error: null });
    expect(await fetchBudgetPushStatus('proj-1')).toEqual([]);
  });

  it('throws an AppError (code preserved) on an RPC error', async () => {
    makeRpcBuilder({ data: null, error: { message: 'not authorized', code: '42501' } });
    await expect(fetchBudgetPushStatus('proj-1')).rejects.toMatchObject({ code: '42501' });
  });
});

// ── H-4 (audit r3) — the fiscal year is the CLIENT'S, read from data that exists ──────────────────
/**
 * DIRECTOR'S RULING (spec §6.2) — "we cannot attribute this" and "this category is budgeted in a
 * DIFFERENT fiscal year" both arrive as `attribution_known = false`, but the second is a KNOWN fact and
 * must be STATED, not rendered as unavailable. This seam is where the surface learns it: PMO's OWN
 * phased line items on the Active version (F-C) — never an inference from the mirror or from a push.
 */
describe('fetchActiveBudgetCategoryPhasing (which fiscal year IS this category budgeted in — and is ANY line un-placeable?)', () => {
  it("groups the ACTIVE version's phased line items by category", async () => {
    makeKeysetFromBuilder([
      { id: 'line-1', category: 'Labor', fiscal_year: '2027' },
      { id: 'line-2', category: 'Labor', fiscal_year: '2027' },
      { id: 'line-3', category: 'Materials', fiscal_year: '2026' },
    ]);
    const phasing = await fetchActiveBudgetCategoryPhasing('proj-1');
    expect(phasing).toEqual({ years: { Labor: ['2027'], Materials: ['2026'] }, unphased: {} });
    expect(mockFrom).toHaveBeenCalledWith('budget_line_items');
    expect(mockEq).toHaveBeenCalledWith('budget_versions.status', 'Active');
    expect(mockEq).toHaveBeenCalledWith('budget_versions.project_id', 'proj-1');
  });

  it('never invents a year for an UN-PHASED line — but RECORDS that the category has one', async () => {
    makeKeysetFromBuilder([{ id: 'line-1', category: 'Labor', fiscal_year: null }]);
    expect(await fetchActiveBudgetCategoryPhasing('proj-1')).toEqual({ years: {}, unphased: { Labor: true } });
  });

  /**
   * ⚑ SHOULD-FIX 1 (FU-2 round 3) — the datum the reason-string ladder cannot decide without. Dropping
   * the un-phased row (the shipped `continue`) leaves the surface reading "Labor is budgeted in 2027"
   * off a category holding $50,000 it cannot place in ANY year — and stating that FY2026 spend on it is
   * "a timing difference, not an overspend", a claim PMO does not hold.
   */
  it('carries BOTH facts for a category phased elsewhere WITH an un-phased sibling (the (F,F) cell)', async () => {
    makeKeysetFromBuilder([
      { id: 'line-1', category: 'Labor', fiscal_year: '2027' },
      { id: 'line-2', category: 'Labor', fiscal_year: null },
      { id: 'line-3', category: 'Materials', fiscal_year: '2026' },
    ]);
    expect(await fetchActiveBudgetCategoryPhasing('proj-1')).toEqual({
      years: { Labor: ['2027'], Materials: ['2026'] },
      unphased: { Labor: true },
    });
  });

  it('resolves empty (never throws) when the project has no Active version', async () => {
    makeKeysetFromBuilder([]);
    expect(await fetchActiveBudgetCategoryPhasing('proj-1')).toEqual({ years: {}, unphased: {} });
  });

  it('throws an AppError (code preserved) on a read failure', async () => {
    makeKeysetFromBuilder([], { message: 'not authorized', code: '42501' });
    await expect(fetchActiveBudgetCategoryPhasing('proj-1')).rejects.toMatchObject({ code: '42501' });
  });

  /**
   * ⚑ FU-2 round 4, FINDING 2 — SILENT TRUNCATION RE-OPENS THE CLAIM `c3c029f4` CLOSED.
   *
   * This read is the fail-open guard's own PRECONDITION: `fullyPlacedElsewhere` treats a MISSING
   * `unphased` fact as "every line is placed", so a page the server withheld reads as good news. On a
   * version whose un-phased line sorts past `max_rows`, the surface would state "budgeted in 2027 … a
   * timing difference, not an overspend" about a category holding money PMO can place in NO year —
   * exactly the sentence the round-3 fix removed, resurrected by a 200 with a short body.
   *
   * The oracle is the FACT, not the loop: the un-phased row lives past the cap, so it arrives only if
   * the whole set is walked. (The page count is asserted too, so a fix that merely raised a limit is
   * distinguishable from one that pages.)
   */
  it('PAGES the read — an un-phased line past PostgREST max_rows still reaches the surface', async () => {
    const rows: PhasingDbRow[] = [
      ...Array.from({ length: SERVER_MAX_ROWS }, (_, i) => ({
        id: `line-${String(i).padStart(5, '0')}`,
        category: 'Labor',
        fiscal_year: '2027',
      })),
      // The datum the whole guard turns on, deliberately placed OUTSIDE the first page.
      { id: `line-${String(SERVER_MAX_ROWS).padStart(5, '0')}`, category: 'Labor', fiscal_year: null },
    ];
    const requests = makeKeysetFromBuilder(rows);

    expect(await fetchActiveBudgetCategoryPhasing('proj-1')).toEqual({
      years: { Labor: ['2027'] },
      unphased: { Labor: true },
    });
    // Two pages, the second RESUMING AFTER the last row of the first (keyset, not offset: a concurrent
    // insert must not be able to duplicate or skip a line).
    expect(requests).toHaveLength(2);
    expect(requests[1].afterId).toBe('line-00999');
    expect(mockOrder).toHaveBeenCalledWith('id', { ascending: true });
  });
});

describe('listBudgetFiscalYears (H-4)', () => {
  it('H-4 returns the fiscal years actually on record for the project, marking the Active push year', async () => {
    makeRpcBuilder({
      data: [
        { fiscal_year: '2025-2026', is_active_push: true },
        { fiscal_year: '2024-2025', is_active_push: false },
      ],
      error: null,
    });

    const years = await listBudgetFiscalYears('proj-1');

    expect(mockRpc).toHaveBeenCalledWith('list_budget_fiscal_years', { p_project_id: 'proj-1' });
    expect(years).toEqual([
      { fiscalYear: '2025-2026', hasActiveBudget: true },
      { fiscalYear: '2024-2025', hasActiveBudget: false },
    ]);
  });

  it('H-4 a project with no fiscal year on record resolves to an empty list, never a synthesized year', async () => {
    makeRpcBuilder({ data: [], error: null });
    expect(await listBudgetFiscalYears('proj-1')).toEqual([]);
  });

  it('H-4 throws an AppError (code preserved) on an RPC error — never falls back to a guess', async () => {
    makeRpcBuilder({ data: null, error: { message: 'not authorized', code: '42501' } });
    await expect(listBudgetFiscalYears('proj-1')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('fetchBudgetProjection with no fiscal year selected (H-4)', () => {
  it('H-4 sends the empty fiscal year, which matches no ERP calendar — the FY-scoped figures stay empty', async () => {
    makeRpcBuilder({ data: [], error: null });
    await fetchBudgetProjection('proj-1', null);
    expect(mockRpc).toHaveBeenCalledWith('get_budget_projection', {
      p_project_id: 'proj-1',
      p_fiscal_year: '',
    });
  });
});

describe('listBudgetPostingAccountCatalogue (AC-UX-076)', () => {
  it('reads the typed account catalogue through the external-items repository boundary', async () => {
    mockInvoke.mockResolvedValue({ data: {
      source: 'mirror',
      accounts: [{ account: '5100 - Labor', accountName: 'Labor', accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false }],
    }, error: null });
    await expect(listBudgetPostingAccountCatalogue()).resolves.toEqual({
      source: 'mirror',
      accounts: [{ account: '5100 - Labor', accountName: 'Labor', accountNumber: '5100', parentAccount: 'Cost of Sales', rootType: 'Expense', isGroup: false, disabled: false }],
    });
    expect(mockInvoke).toHaveBeenCalledWith('external-items', { body: { purpose: 'budget-accounts' } });
  });
});

/**
 * ⚑ AC-D32-01 (DATA32) — A POSTGREST-FAITHFUL TABLE FAKE FOR THE CATEGORY MAP.
 *
 * `makeFromBuilder` above resolves whatever it is handed, which cannot prove a COMPLETE read: the real
 * server caps a response at `max_rows` (1,000 here) and signals nothing when it truncates. This fake
 * therefore holds the rows as a table and applies `.select(columns)`, `.order('id')`, the keyset cursor
 * `.gt('id', after)` and `.limit(n)` BEFORE resolving — the same contract `fetchAllRowsByKeyset` expects.
 * A one-shot read gets exactly one capped page; only a genuinely paged read walks the whole set.
 *
 * The map read has no `.eq` filter (RLS scopes the org), so nothing here narrows rows.
 */
const MAP_TABLE = 'budget_category_account_map';
const MAP_MAX_ROWS = 1000; // supabase/config.toml `max_rows` — pinned by src/lib/pagedRead.config.test.ts
type MapDbRow = { id: string; category: string; erp_account: string; is_push_target: boolean };

const compareId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function makeMapTableFake(
  allRows: MapDbRow[],
  opts: { failAtCursor?: string; error?: { message: string; code?: string } } = {},
) {
  /** One entry per request actually issued: what proves the loop ran and where it resumed. */
  const requests: Array<{ table: string; columns: string | null; afterId: string | null; limit: number | null }> = [];
  mockFrom.mockImplementation((table: string) => {
    let columns: string | null = null;
    let afterId: string | null = null;
    let requested: number | null = null; // an unpaged read asks for "everything" and is capped
    const builder: Record<string, unknown> = {};
    builder.select = mockSelect.mockImplementation((cols: string) => { columns = cols; return builder; });
    builder.eq = mockEq.mockReturnValue(builder);
    builder.order = mockOrder.mockReturnValue(builder);
    builder.gt = mockGt.mockImplementation((_column: string, value: string) => { afterId = value; return builder; });
    builder.limit = mockLimit.mockImplementation((n: number) => { requested = n; return builder; });
    builder.then = (resolve: (v: { data: unknown; error: unknown }) => void, reject?: (e: unknown) => void) => {
      requests.push({ table, columns, afterId, limit: requested });
      if (opts.error && afterId !== null && afterId === opts.failAtCursor) {
        return Promise.resolve({ data: null, error: opts.error }).then(resolve, reject);
      }
      // `.order('id', { ascending: true })` — the server's own ordering, applied before the cap.
      const ordered = [...allRows].sort((a, b) => compareId(a.id, b.id));
      const start = afterId === null ? 0 : ordered.findIndex((r) => r.id === afterId) + 1;
      const size = Math.min(requested ?? MAP_MAX_ROWS, MAP_MAX_ROWS);
      return Promise.resolve({ data: ordered.slice(start, start + size), error: null }).then(resolve, reject);
    };
    return builder;
  });
  return requests;
}

const mapUuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/**
 * 1001 rows typed by the map's own key (`erp_account`), built in the EXPECTED presentation order:
 * generated enum order → account ascending → id ascending (one deliberate same-account pair, so the id
 * tie-break is exercised). Ids are then handed out in the OPPOSITE group order, so a read that merely
 * echoes key order cannot pass by accident — and the tie pair keeps its ascending ids either way.
 */
function mapFixture(extraTieRow: boolean) {
  const categories = Constants.public.Enums.budget_category;
  const groups: MapDbRow[][] = [];
  for (const [c, category] of categories.entries()) {
    for (let a = 0; a < 100; a++) {
      groups.push([{
        id: '',
        category,
        erp_account: `${5000 + c * 100 + a} - Acct ${String(a).padStart(3, '0')}`,
        is_push_target: (c * 100 + a) % 11 === 0,
      }]);
    }
  }
  if (extraTieRow) {
    groups[0]!.push({ id: '', category: categories[0]!, erp_account: groups[0]![0]!.erp_account, is_push_target: false });
  }
  const orderedRows: MapDbRow[] = [];
  let next = 0;
  for (let g = groups.length - 1; g >= 0; g--) {
    orderedRows.unshift(...groups[g]!.map((row) => ({ ...row, id: mapUuid(next++) })));
  }
  return orderedRows;
}

const mapExpected = (rows: MapDbRow[]) =>
  rows.map((r) => ({ id: r.id, category: r.category, erpAccount: r.erp_account, isPushTarget: r.is_push_target }));

describe('listBudgetCategoryAccountMap (AC-BUD-011/012 admin surface, #768)', () => {
  it('maps one account row with its id and push flag, selecting exactly the map columns', async () => {
    makeMapTableFake([{ id: 'm1', category: 'Labor', erp_account: '5100 - Direct Costs', is_push_target: true }]);
    const rows = await listBudgetCategoryAccountMap();
    expect(mockFrom).toHaveBeenCalledWith(MAP_TABLE);
    expect(rows).toEqual([{ id: 'm1', category: 'Labor', erpAccount: '5100 - Direct Costs', isPushTarget: true }]);
    expect(mockSelect).toHaveBeenCalledWith('id, category, erp_account, is_push_target');
  });

  it('resolves [] when the org has no mapped account — an empty map, not an error', async () => {
    makeMapTableFake([]);
    await expect(listBudgetCategoryAccountMap()).resolves.toEqual([]);
  });

  /**
   * ⚑ DATA32: the old one-shot `.order('category').order('erp_account')` read is silently capped at
   * `max_rows`, so at 1,001 visible rows the administrator's map was missing an account with no error
   * shown. The oracle is the SET and the ORDER, not the loop: every row arrives once, grouped in the
   * budget enum's own order, then readable account order, then id.
   */
  it('AC-D32-01 reads every visible row exactly once past the 1,000-row cap, in category-enum → account → id order', async () => {
    const rows = mapFixture(true);
    const requests = makeMapTableFake(rows);
    expect(rows).toHaveLength(1001);

    const result = await listBudgetCategoryAccountMap();

    expect(result).toEqual(mapExpected(rows));
    expect(new Set(result.map((r) => r.id)).size).toBe(1001);
    // Keyset, not offset: exactly two pages, the second resuming AFTER the last row of the first.
    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatchObject({ table: MAP_TABLE, columns: 'id, category, erp_account, is_push_target', afterId: null, limit: 1000 });
    expect(requests[1]).toMatchObject({ table: MAP_TABLE, afterId: [...rows].sort((a, b) => compareId(a.id, b.id))[999]!.id, limit: 1000 });
    expect(mockOrder).toHaveBeenCalledWith('id', { ascending: true });
  });

  it('AC-D32-01: exactly 1,000 rows is read in full, then confirmed complete by one extra empty page', async () => {
    const rows = mapFixture(false);
    const requests = makeMapTableFake(rows);
    expect(rows).toHaveLength(1000);

    const result = await listBudgetCategoryAccountMap();

    expect(result).toEqual(mapExpected(rows));
    expect(requests).toHaveLength(2);
    expect(requests[1]!.afterId).toBe([...rows].sort((a, b) => compareId(a.id, b.id))[999]!.id);
  });

  it('AC-D32-01: a later page failing rejects with the server code — never a partial map', async () => {
    const rows = mapFixture(true);
    const cursorAfterFirstPage = [...rows].sort((a, b) => compareId(a.id, b.id))[999]!.id;
    makeMapTableFake(rows, { failAtCursor: cursorAfterFirstPage, error: { message: 'canceling statement due to statement timeout', code: '57014' } });

    await expect(listBudgetCategoryAccountMap()).rejects.toMatchObject({
      message: 'canceling statement due to statement timeout',
      code: '57014',
    });
    await expect(listBudgetCategoryAccountMap()).rejects.toBeInstanceOf(AppError);
  });
});

describe('account map writes (#768: id-keyed, explicit push flag)', () => {
  it('creates an account row with its push flag stated explicitly', async () => {
    makeFromBuilder({ data: { id: 'm2', category: 'Labor', erp_account: '5110 - Allowances', is_push_target: false }, error: null });
    const row = await createBudgetCategoryAccountMapRow('Labor', '5110 - Allowances', false);
    expect(mockInsert).toHaveBeenCalledWith({ category: 'Labor', erp_account: '5110 - Allowances', is_push_target: false });
    expect(row).toEqual({ id: 'm2', category: 'Labor', erpAccount: '5110 - Allowances', isPushTarget: false });
  });

  it('an account already under another category (23505) surfaces as an AppError with the code preserved', async () => {
    makeFromBuilder({
      data: null,
      error: { message: 'duplicate key value violates unique constraint "budget_category_account_map_org_id_erp_account_key"', code: '23505' },
    });
    await expect(createBudgetCategoryAccountMapRow('Overheads', '5100 - Direct Costs', true)).rejects.toMatchObject({ code: '23505' });
    await expect(createBudgetCategoryAccountMapRow('Overheads', '5100 - Direct Costs', true)).rejects.toBeInstanceOf(AppError);
  });

  it('renames one account row by id', async () => {
    makeFromBuilder({ data: { id: 'm1', category: 'Labor', erp_account: '5100 - New Account', is_push_target: true }, error: null });
    const row = await updateBudgetCategoryAccountMapRow('m1', '5100 - New Account');
    expect(mockUpdate).toHaveBeenCalledWith({ erp_account: '5100 - New Account' });
    expect(mockEq).toHaveBeenCalledWith('id', 'm1');
    expect(row).toEqual({ id: 'm1', category: 'Labor', erpAccount: '5100 - New Account', isPushTarget: true });
  });

  it('removes one account row by id', async () => {
    makeFromBuilder({ data: [{ id: 'm9' }], error: null });
    await deleteBudgetCategoryAccountMapRow('m9');
    expect(mockDelete).toHaveBeenCalled();
    expect(mockEq).toHaveBeenCalledWith('id', 'm9');
  });

  it('moves the push flag through set_budget_push_account', async () => {
    makeRpcBuilder({ data: null, error: null });
    await setBudgetPushAccount('m2');
    expect(mockRpc).toHaveBeenCalledWith('set_budget_push_account', { p_map_id: 'm2' });
  });

  it('a refused push-flag move (42501) rejects, never resolves silently', async () => {
    makeRpcBuilder({ data: null, error: { message: 'not authorized to set the budget push account', code: '42501' } });
    await expect(setBudgetPushAccount('m2')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('upsertBudgetProjectionEtc (Finance-authored ETC, OD-BUDGET-3)', () => {
  it('upserts pmo_etc for (project, fiscal_year, category)', async () => {
    makeFromBuilder({ data: [{ project_id: 'proj-1' }], error: null });
    await upsertBudgetProjectionEtc('proj-1', '2026', 'Labor', 35000);
    expect(mockFrom).toHaveBeenCalledWith('budget_projections');
    expect(mockUpsert).toHaveBeenCalledWith(
      { project_id: 'proj-1', fiscal_year: '2026', category: 'Labor', pmo_etc: 35000 },
      { onConflict: 'org_id,project_id,fiscal_year,category' },
    );
  });

  it('throws an AppError on a write failure (e.g. Engineer denied, 42501)', async () => {
    makeFromBuilder({ data: null, error: { message: 'not authorized', code: '42501' } });
    await expect(upsertBudgetProjectionEtc('proj-1', '2026', 'Materials', 100)).rejects.toMatchObject({
      code: '42501',
    });
  });
});

describe('retryActiveBudgetPush (HIGH-D — the operator-invokable recovery)', () => {
  it('resolves the project\'s ACTIVE version from DB truth and re-drives its push', async () => {
    const builder = makeFromBuilder({ data: { id: 'ver-active' }, error: null });
    (builder as Record<string, unknown>).maybeSingle = () => Promise.resolve({ data: { id: 'ver-active' }, error: null });
    retryBudgetPushMock.mockResolvedValue({ pushState: 'pushed' });

    await expect(retryActiveBudgetPush('proj-1', '2027')).resolves.toEqual({ pushState: 'pushed' });
    expect(mockFrom).toHaveBeenCalledWith('budget_versions');
    expect(mockEq).toHaveBeenCalledWith('status', 'Active');
    // ⚑ FR-BFY-056: the year travels with the retry, so the operator acts on the row they clicked.
    expect(retryBudgetPushMock).toHaveBeenCalledWith('ver-active', '2027');
  });

  it('refuses (never invents a push) when the project has no Active version at all', async () => {
    const builder = makeFromBuilder({ data: null, error: null });
    (builder as Record<string, unknown>).maybeSingle = () => Promise.resolve({ data: null, error: null });
    await expect(retryActiveBudgetPush('proj-1', '2027')).rejects.toThrow(/no Active budget version/i);
    expect(retryBudgetPushMock).not.toHaveBeenCalled();
  });
});

/**
 * ⚑ MED-2 (money-safety audit round 6) — `release_outbox_hold` shipped in mig 0137 with ZERO CALLERS,
 * so the wedge its own header describes in the present tense ("that week's payroll costing can never
 * reach the client's ERP, by ANY in-app action whatsoever") stayed literally true after the fix: the
 * operator's route out was `psql`. This seam is that caller.
 *
 * It never touches ERPNext and never fabricates an outcome — the RPC moves `held` → `failed`, which
 * puts the command back inside the ordinary bounded recovery with every gate re-run.
 */
describe('releaseActiveBudgetPushHold (MED-2 — the operator route out of a held budget push)', () => {
  const heldOutboxBuilder = (row: unknown) => {
    const builder = makeFromBuilder({ data: row, error: null });
    (builder as Record<string, unknown>).limit = () => builder;
    (builder as Record<string, unknown>).maybeSingle = () =>
      Promise.resolve({ data: mockFrom.mock.calls.at(-1)?.[0] === 'budget_versions' ? { id: 'ver-active' } : row, error: null });
    return builder;
  };

  it("MED-2 resolves the project's ACTIVE version, finds its HELD outbox command and releases THAT one", async () => {
    heldOutboxBuilder({ id: 'outbox-held' });
    makeRpcBuilder({ data: null, error: null });

    await expect(releaseActiveBudgetPushHold('proj-1', '2026')).resolves.toBeUndefined();

    expect(mockFrom).toHaveBeenCalledWith('external_command_outbox');
    expect(mockEq).toHaveBeenCalledWith('state', 'held');
    // ⚑ FU-2 MEDIUM 6: the read is scoped to the budget domain so a colliding held row from another
    // domain is never surfaced as "this project's held command"...
    expect(mockEq).toHaveBeenCalledWith('domain', 'budget');
    // ⚑ FR-BFY-032: the held row is keyed on the YEAR-QUALIFIED identity. The bare `<vid>` is still
    // accepted because a PRE-fan-out row was written under it — and by construction that row IS this
    // year's (the old dispatcher was single-FY). Releasing "whatever is held for this project" would
    // clear another year's command.
    expect(mockIn).toHaveBeenCalledWith('pmo_record_id', ['ver-active:32303236', 'ver-active']);
    // ...and the RPC re-verifies that domain server-side (defence in depth over RLS/DEFINER).
    expect(mockRpc).toHaveBeenCalledWith('release_outbox_hold', expect.objectContaining({ p_outbox_id: 'outbox-held', p_expected_domain: 'budget' }));
  });

  it('MED-2 records a REASON with the release — clearing a money hold is a human decision with a name on it', async () => {
    heldOutboxBuilder({ id: 'outbox-held' });
    makeRpcBuilder({ data: null, error: null });
    await releaseActiveBudgetPushHold('proj-1', '2026');
    const reason = (mockRpc.mock.calls[0][1] as { p_reason: string }).p_reason;
    expect(reason.length).toBeGreaterThan(0);
  });

  it('MED-2 refuses when there is no held command — never releases something it did not find', async () => {
    heldOutboxBuilder(null);
    await expect(releaseActiveBudgetPushHold('proj-1', '2026')).rejects.toThrow(/no held/i);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('MED-2 surfaces the RPC\'s own refusal (42501 — the Admin gate is server-side)', async () => {
    heldOutboxBuilder({ id: 'outbox-held' });
    makeRpcBuilder({ data: null, error: { message: 'not authorized', code: '42501' } });
    await expect(releaseActiveBudgetPushHold('proj-1', '2026')).rejects.toMatchObject({ code: '42501' });
  });
});

// ---------------------------------------------------------------------------
// #541 — the same silent-no-op class on the two money-adjacent writes this module owns. Not in the
// issue's table (that list was drawn against an older tree) but the identical shape: an RLS `using`
// denial hides the row, the statement affects 0 rows and reports `error === null`.
// ---------------------------------------------------------------------------

describe('#541 budgetProjection writes reject a using-denied 0-row no-op', () => {
  it('#541: deleteBudgetCategoryAccountMapRow resolves when the row comes back (positive control)', async () => {
    makeFromBuilder({ data: [{ id: 'm1' }], error: null });
    await expect(deleteBudgetCategoryAccountMapRow('m1')).resolves.toBeUndefined();
  });

  it('#541: deleteBudgetCategoryAccountMapRow rejects 42501 when 0 rows matched and no error was reported', async () => {
    // ⚑ Left silent this INVERTS the fail-closed contract: the Admin believes the category is
    // unmapped (and will fail closed at the next push) while the stale mapping is still pushing.
    makeFromBuilder({ data: [], error: null });
    const err = await deleteBudgetCategoryAccountMapRow('m1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('42501');
    expect(mockDelete).toHaveBeenCalled();
  });

  it('#541: upsertBudgetProjectionEtc resolves when the row comes back (positive control)', async () => {
    makeFromBuilder({ data: [{ project_id: 'proj-1' }], error: null });
    await expect(upsertBudgetProjectionEtc('proj-1', '2026', 'Labor', 35000)).resolves.toBeUndefined();
  });

  it('#541: upsertBudgetProjectionEtc rejects 42501 when 0 rows landed and no error was reported', async () => {
    makeFromBuilder({ data: [], error: null });
    const err = await upsertBudgetProjectionEtc('proj-1', '2026', 'Labor', 35000).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('42501');
    expect(mockUpsert).toHaveBeenCalled();
  });
});


describe('conditional budget map write', () => {
  it.each([
    ['create', null, '5200', true],
    ['rename', 'm1', '5200', null],
    ['remove', 'm1', null, null],
    ['push', 'm1', null, null],
  ] as const)('sends the %s operation and observed empty category', async (action, id, account, push) => {
    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    await writeBudgetAccountMapIfUnchanged('Labor', '[]', action, id, account, push);
    expect(mockRpc).toHaveBeenLastCalledWith('write_budget_account_map_if_unchanged', {
      p_category: 'Labor', p_expected: [], p_action: action, p_id: id, p_account: account, p_push: push,
    });
  });

  it('sends the observed category as json and preserves conflict codes', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: '40001', message: 'changed' } });
    await expect(writeBudgetAccountMapIfUnchanged('Labor', '[["m1","5100",true]]', 'rename', 'm1', '5200', null)).rejects.toMatchObject({ code: '40001' });
    expect(mockRpc).toHaveBeenCalledWith('write_budget_account_map_if_unchanged', {
      p_category: 'Labor', p_expected: [['m1', '5100', true]], p_action: 'rename', p_id: 'm1', p_account: '5200', p_push: null,
    });
  });
});

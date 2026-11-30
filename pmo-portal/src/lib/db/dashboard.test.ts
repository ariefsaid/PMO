import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { rpc: vi.fn(), from: vi.fn() },
}));

import { getExecutiveDashboard, getFinanceBudgetReview, getPMDashboardProjects, getWinRate, getLossBreakdown, getSalesPipeline, listDealProjects } from './dashboard';
import { supabase } from '@/src/lib/supabase/client';

const rpc = supabase.rpc as ReturnType<typeof vi.fn>;

beforeEach(() => { rpc.mockReset(); });

// ---- Extended dashboard payload ----
const extendedPayload = {
  active_projects: 2,
  total_contract_value: 8000000,
  on_hand_margin: 0.949375,
  on_hand_value: 8000000,
  pipeline_weighted_value: 800000,
  pipeline_projected_margin: 0.200,
  pipeline_total_value: 2000000,
  projects_at_risk: 1,
  projects_by_status: [{ status: 'Ongoing Project', count: 2 }],
  procurements_by_status: [{ status: 'Paid', count: 1 }],
  top_projects: [{ id: 'p1', name: 'Innovate Corp HQ Fit-Out', client_name: 'Innovate Corp',
    contract_value: 5000000, budget: 4700000, spent: 2100000, status: 'Ongoing Project' }],
};

describe('getPMDashboardProjects', () => {
  it('AC-UX-014: reads PM-scoped rows without accepting an org or user argument', async () => {
    const rows = [{ id: 'p1', name: 'Assigned project', currency: 'USD', spent: null }];
    rpc.mockResolvedValue({ data: rows, error: null });
    await expect(getPMDashboardProjects()).resolves.toEqual(rows);
    expect(rpc).toHaveBeenCalledWith('get_pm_dashboard_projects');
    expect(rpc.mock.calls[0]).toHaveLength(1);
  });

  it('throws when the PM dashboard RPC fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'pm-dashboard-error' } });
    await expect(getPMDashboardProjects()).rejects.toThrow('pm-dashboard-error');
  });
});

describe('getExecutiveDashboard', () => {
  it('calls rpc("get_executive_dashboard") with no org_id arg, returns the payload (AC-710, FR-DAL-DASH-001)', async () => {
    rpc.mockResolvedValue({ data: extendedPayload, error: null });
    const result = await getExecutiveDashboard();
    expect(rpc).toHaveBeenCalledWith('get_executive_dashboard');
    expect(rpc.mock.calls[0].length).toBe(1); // no args object → no org_id
    expect(result.active_projects).toBe(2);
    expect(result.top_projects[0].client_name).toBe('Innovate Corp');
  });

  it('throws on RPC error (AC-710)', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(getExecutiveDashboard()).rejects.toThrow('boom');
  });

  it('AC-1111: getExecutiveDashboard returns the extended dual-lens payload; throws on error (FR-SPD-009)', async () => {
    rpc.mockResolvedValue({ data: extendedPayload, error: null });
    const result = await getExecutiveDashboard();
    expect(result.on_hand_margin).toBe(0.949375);
    expect(result.on_hand_value).toBe(8000000);
    expect(result.pipeline_weighted_value).toBe(800000);
    expect(result.pipeline_projected_margin).toBe(0.200);
    expect(result.pipeline_total_value).toBe(2000000);
    // no avg_gross_margin
    expect((result as unknown as Record<string, unknown>)['avg_gross_margin']).toBeUndefined();

    // error branch
    rpc.mockResolvedValue({ data: null, error: { message: 'dal-error' } });
    await expect(getExecutiveDashboard()).rejects.toThrow('dal-error');
  });
});

describe('getFinanceBudgetReview', () => {
  it('AC-FAA-004: passes nullable Actual and independent currency metadata through the no-arg RPC', async () => {
    const rows = [{
      id: 'p1', name: 'Budget project', client_name: null, status: 'Ongoing Project', currency: 'USD',
      budget: 100, budget_currency: 'USD', spent: null, variance: null, actual_currency: 'IDR',
      actual_complete: false, actual_coverage_count: 1, actual_coverage_total: 2,
      actual_as_of: '2026-10-17T12:00:00Z',
    }];
    rpc.mockResolvedValue({ data: rows, error: null });

    await expect(getFinanceBudgetReview()).resolves.toEqual(rows);
    expect(rpc).toHaveBeenCalledWith('get_finance_budget_review');
    expect(rpc.mock.calls[0]).toHaveLength(1);
  });

  it('throws when the Finance budget-review RPC fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'finance-review-error' } });
    await expect(getFinanceBudgetReview()).rejects.toThrow('finance-review-error');
  });
});

// ---- Win-rate marshaling ----
describe('getWinRate', () => {
  it('AC-1112: getWinRate marshals a Date range to p_from/p_to and null when omitted (FR-SPD-009)', async () => {
    const winPayload = {
      wins_count: 1, losses_count: 1, wins_value: 3000000, losses_value: 650000,
      win_rate_count: 0.5, win_rate_value: 0.821918,
    };
    rpc.mockResolvedValue({ data: winPayload, error: null });

    // with date range
    const from = new Date('2026-02-01');
    const to = new Date('2026-02-28');
    const result = await getWinRate(from, to);
    expect(rpc).toHaveBeenCalledWith('get_win_rate', { p_from: '2026-02-01', p_to: '2026-02-28' });
    expect(result.win_rate_count).toBe(0.5);

    rpc.mockReset();
    rpc.mockResolvedValue({ data: { wins_count: 2, losses_count: 1, wins_value: 8000000, losses_value: 650000, win_rate_count: 0.666667, win_rate_value: 0.924855 }, error: null });

    // no-arg call — omits p_from/p_to (omit-when-undefined; RPC defaults are null)
    await getWinRate();
    expect(rpc).toHaveBeenCalledWith('get_win_rate', {});

    // error branch
    rpc.mockResolvedValue({ data: null, error: { message: 'wr-error' } });
    await expect(getWinRate()).rejects.toThrow('wr-error');
  });
});

// ---- Loss breakdown ----
describe('getLossBreakdown', () => {
  it('AC-LR-008: getLossBreakdown marshals a Date range like getWinRate, returns the payload, throws on error', async () => {
    const payload = {
      by_reason: [{ reason: 'price', losses_count: 2, declined_count: 1 }],
      by_client: [{ client_id: 'c1', client_name: 'Acme', wins_count: 2, losses_count: 1 }],
    };
    rpc.mockResolvedValue({ data: payload, error: null });
    const result = await getLossBreakdown(new Date('2026-02-01'), new Date('2026-02-28'));
    expect(rpc).toHaveBeenCalledWith('get_loss_breakdown', { p_from: '2026-02-01', p_to: '2026-02-28' });
    expect(result).toEqual(payload);

    rpc.mockReset();
    rpc.mockResolvedValue({ data: payload, error: null });
    await getLossBreakdown();
    expect(rpc).toHaveBeenCalledWith('get_loss_breakdown', {});

    rpc.mockResolvedValue({ data: null, error: { message: 'lb-error' } });
    await expect(getLossBreakdown()).rejects.toThrow('lb-error');
  });
});

// ---- Sales pipeline ----
describe('getSalesPipeline', () => {
  it('AC-1113: getSalesPipeline returns typed stages + projects; throws on error (FR-SPD-009)', async () => {
    const pipelinePayload = {
      stages: [
        { status: 'Tender Submitted', count: 1, total_value: 1200000, win_probability: 0.5, weighted_value: 600000 },
        { status: 'PQ Submitted', count: 1, total_value: 800000, win_probability: 0.25, weighted_value: 200000 },
      ],
      projects: [
        { id: 'p2', name: 'Contractual Northwind Rollout', short_name: 'Northwind Site', client_name: 'Northwind', status: 'Tender Submitted', contract_value: 1200000, win_probability: 0.5 },
      ],
    };
    rpc.mockResolvedValue({ data: pipelinePayload, error: null });
    const result = await getSalesPipeline();
    expect(rpc).toHaveBeenCalledWith('get_sales_pipeline');
    expect(result.stages).toHaveLength(2);
    expect(result.stages[0].status).toBe('Tender Submitted');
    expect(result.projects[0].client_name).toBe('Northwind');
    expect(result.projects[0]).toMatchObject({ name: 'Contractual Northwind Rollout', short_name: 'Northwind Site' });

    // error branch
    rpc.mockResolvedValue({ data: null, error: { message: 'sp-error' } });
    await expect(getSalesPipeline()).rejects.toThrow('sp-error');
  });
});

describe('listDealProjects (the Sales page Won and Lost columns)', () => {
  it('AC-1441 reads unarchived projects in the given statuses, one table, only the columns a deal card shows, in id order', async () => {
    const calls: [string, ...unknown[]][] = [];
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'in', 'is', 'order']) q[m] = (...a: unknown[]) => { calls.push([m, ...a]); return q; };
    q.range = (...a: unknown[]) => { calls.push(['range', ...a]); return Promise.resolve({ data: [{ id: 'p1' }], error: null }); };
    (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(q);
    await expect(listDealProjects(['Loss Tender', 'Declined'])).resolves.toEqual([{ id: 'p1' }]);
    expect(supabase.from).toHaveBeenCalledWith('projects');
    expect(calls).toContainEqual(['in', 'status', ['Loss Tender', 'Declined']]);
    expect(calls).toContainEqual(['is', 'archived_at', null]);
    expect(calls).toContainEqual(['order', 'id', { ascending: true }]);
    const select = String(calls[0][1]);
    expect(select).not.toContain('*');
    for (const col of ['contract_value', 'tax_treatment', 'end_client_id', 'last_update', 'decided_at', 'get_probability', 'pm:profiles!projects_project_manager_id_fkey(full_name)']) expect(select).toContain(col);
  });
});

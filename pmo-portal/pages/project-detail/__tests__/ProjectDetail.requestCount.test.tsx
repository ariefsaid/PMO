/**
 * T0.2 — the route-specific request-count harness for `/projects/:id` (Overview, finance lens).
 *
 * WHY THIS EXISTS (plan: project-detail-read-fanout plan (2026-11-05, in git history)): the project record
 * fired ~22 route-specific reads on mount, most for content that is NOT first paint (VAT
 * editability, stage history behind a closed disclosure, the below-the-fold work-order billing
 * block). Performance is P0 (50-user load); this harness pins the count so every defer step moves
 * it DOWN, measured, never asserted from memory.
 *
 * HOW: mock `@/src/lib/supabase/client` with a RECORDING stub — `from(table)` / `rpc(fn)` return
 * empty-but-valid PostgREST-shaped builders and log one endpoint per awaited request (a request =
 * one builder await, exactly what supabase-js turns into one HTTP call). Mount the real
 * `ProjectDetail` for a Finance user (the worst, most-used lens per the plan), let every query
 * settle, then assert the SET of endpoints and the TOTAL.
 *
 * The assertion is updated per defer step (each step's commit first flips the expectation — red —
 * then removes the read — green), so the file is the running before/after record of the fan-out work.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue, type Role } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { orgSwitchKey } from '@/src/lib/routeQueries/useOrgSwitch';
import { preloadProjectHeader, preloadProjectOverview } from '@/src/lib/routeData';
import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';

const stub = vi.hoisted(() => {
  type Endpoint = { kind: 'table' | 'write' | 'rpc'; label: string };

  /**
   * An IntersectionObserver stub that NEVER reports an intersection — the below-the-fold block's
   * viewport reality in a headless mount (AC-PERF-003: the mount fires none of its reads). A test
   * that needs the "user scrolled near" moment calls trigger(true) on the instance.
   */
  class NeverNearIntersectionObserver {
    static instances: NeverNearIntersectionObserver[] = [];
    readonly options: IntersectionObserverInit | undefined;
    private readonly callback: IntersectionObserverCallback;
    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      this.callback = callback;
      this.options = options;
      NeverNearIntersectionObserver.instances.push(this);
    }
    observe() { /* placeholder stays invisible to the callback */ }
    unobserve() { /* single-target wrapper */ }
    disconnect() { /* no-op in the stub */ }
    takeRecords(): IntersectionObserverEntry[] { return []; }
    trigger(isIntersecting: boolean) {
      this.callback([{ isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
  }

  /** The on-hand project row the stub resolves for the `projects` single read (`getProject`).
   * The id is a REAL UUID because the money parsers (isProjectFinances) demand one and match it
   * against the route's :projectId — the counted case is a genuine record id. */
  const PROJECT_ID = '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f';
  const PROJECT_ROW = {
    id: PROJECT_ID,
    name: 'Perf Probe Project',
    code: 'PP-1',
    short_name: null,
    status: 'Ongoing Project',
    currency: 'USD',
    contract_value: 1_000_000,
    contract_date: '2026-01-15',
    customer_contract_ref: null,
    start_date: '2026-01-02',
    end_date: '2026-12-18',
    last_update: '2026-11-01T08:00:00Z',
    tax_rate: null,
    tax_treatment: null,
    tax_amount: null,
    tax_base_numerator: 1,
    tax_base_denominator: 1,
    subject_to_vat: true,
    client_id: null,
    end_client_id: null,
    project_manager_id: null,
    contract_value_set_by: null,
    org_id: 'org-1',
    client: null,
    end_client: null,
    pm: null,
  };

  /** Single-row tables the mount path resolves: the page needs these to leave their loading states. */
  const SINGLE_ROWS: Record<string, unknown> = {
    projects: PROJECT_ROW,
    organizations: { default_currency: 'USD', default_timezone: 'Asia/Jakarta' },
  };

  /**
   * One visible budget version, so `listBudgetVersions` runs its full fan-out (#10–#13 of the
   * plan's inventory: versions + lines + editors + read-totals). An empty versions list would
   * short-circuit (the DAL returns [] before the other three reads) and under-count the baseline.
   */
  const TABLE_ROWS: Record<string, unknown[]> = {
    budget_versions: [
      { id: 'bv-1', project_id: PROJECT_ID, version: 1, status: 'Active', currency: 'USD' },
    ],
  };

  /**
   * RPC results. Default is the empty list; the entries here are the payloads the page's parsers
   * DEMAND before the query settles successfully — an errored query refetches when a later
   * observer mounts (an error is never "fresh"), which would double-count endpoints the real
   * system fires once. With these, every mount-path query resolves the way it does against the
   * real database on an empty/quiet project.
   */
  const RPC_RESULTS: Record<string, unknown> = {
    get_project_vat_editability: { eligible: true, reason: null, hasInvoices: false },
    get_project_finances: {
      project_id: PROJECT_ID,
      contract_invoiced: '0.00',
      remaining_to_invoice: '1000000.00',
      invoices: [],
      budget: null,
      actuals: { currency: null, as_of: null, total: '0.00', excludes_restricted_rows: true, categories: [] },
    },
    // get_project_billing: null is a VALID summary ("invisible project" / nothing billable) and
    // every consumer renders it without an error, so the default-[] entry is not needed here.
    get_project_billing: null,
    get_work_order_performance: {
      enabled: true, as_of: '2026-11-30', bands: { low: '0.90', high: '1.10' }, truncated: false, omitted: 0,
      rows: [{
        work_order_id: 'wo-1', wo_number: 'WO-1', title: 'Installed work', status: 'Issued', currency: 'USD',
        as_of: '2026-11-30', start_date: '2026-01-01', end_date: '2026-12-31',
        bac: '1000.00', ev: '600.00', pv: '750.00', ac: '500.00', ac_status: 'complete',
        unrated_lines: 0, undated_cost_lines: 0,
      }],
    },
    org_reads_erp_ledger: false,
    budget_version_read_totals: [{ version_id: 'bv-1', total: 1000 }],
    // Step 3: the one read that carries every Overview summary (AC-PERF-009). Same empty-but-valid
    // values the per-endpoint stubs above return, in the RPC's own row shape.
    get_project_overview_read: [{
      project_id: PROJECT_ID,
      finances: {
        project_id: PROJECT_ID,
        contract_invoiced: '0.00',
        remaining_to_invoice: '1000000.00',
        invoices: [],
        budget: null,
        actuals: { currency: null, as_of: null, total: '0.00', excludes_restricted_rows: true, categories: [] },
      },
      billing: null,
      survey_figures: [],
      budget_positions: [],
      boq_items: [],
      budget_versions: [],
      committed_spend: [],
      external_domain_ownership: [],
      reads_erp_ledger: false,
      milestones: [],
      comment_count: 0,
      org_default_currency: 'USD',
      org_default_timezone: 'Asia/Jakarta',
    }],
  };

  const setProjectManager = (id: string | null) => { Object.assign(PROJECT_ROW, { project_manager_id: id }); };
  const originalOverview = RPC_RESULTS.get_project_overview_read;
  const originalBilling = RPC_RESULTS.get_project_billing;
  const originalPositions = RPC_RESULTS.project_budget_positions;
  const configureFigures = (rollback = false) => {
    const allocation = { work_order_id: 'w1', boq_item_id: 'b1', quantity: 10, claimed_quantity: 0, accepted_quantity: 0, final: false };
    const billing = { currency: 'USD', contract_net: 100, work_billed: 0, dp_billed: 0, dp_recovered: 0, not_submitted: 0, assessment: null, earned_value: 0,
      boq: [{ boq_item_id: 'b1', claimed_quantity: 0, assessed_quantity: null, earning_basis: 'unit_rate', ordered_quantity: 10, accepted_quantity: 0, closed_final: 0, earned_quantity: 0, contract_balance: 10, allocations: [allocation] }] };
    const positions = [{ project_id: PROJECT_ID, ledger_basis: 'pmo', currency: 'USD', budget_currency: 'USD', active_budget_amount: '100', spent: '50', open_commitment: '40', consumption: '90', complete: true, used_ratio: '0.9', used_percent: '90', risk_eligible: true, at_risk: false }];
    const survey = [{ work_order_id: 'w1', boq_item_id: 'b1', certified_quantity: 4, quality_ready_quantity: 3 }];
    RPC_RESULTS.get_project_billing = billing;
    RPC_RESULTS.project_budget_positions = positions;
    TABLE_ROWS.survey_certified_lines = survey;
    const row: Record<string, unknown> = { ...(originalOverview as Record<string, unknown>[])[0], billing, survey_figures: survey, budget_positions: positions };
    // One active budget of 100 with a line, so the Overview's Budget block has a budget to compare with.
    const budgetRows = [{
      version_id: 'bv-1', version_no: 1,
      version_row: { id: 'bv-1', project_id: PROJECT_ID, version: 1, name: 'Version 1', status: 'Active', budget_mode: 'per_year', currency: 'USD', created_at: '2026-01-01T00:00:00Z' },
      line_items: [{ id: 'line-1', budget_version_id: 'bv-1', category: 'Labor', description: 'Project team', budgeted_amount: 100 }],
      editor_ids: [], total: 100,
    }];
    row.budget_versions = budgetRows;
    RPC_RESULTS.budget_version_read = budgetRows;
    if (rollback) { delete row.survey_figures; delete row.budget_positions; }
    RPC_RESULTS.get_project_overview_read = [row];
  };
  const resetFigures = () => { RPC_RESULTS.get_project_overview_read = originalOverview; RPC_RESULTS.get_project_billing = originalBilling; RPC_RESULTS.project_budget_positions = originalPositions; TABLE_ROWS.survey_certified_lines = []; };

  const endpoints: Endpoint[] = [];
  const rpcArgs: Array<{ fn: string; args: unknown }> = [];
  let readGate: Promise<void> | null = null;
  let releaseGate: (() => void) | null = null;
  let holdProject = true;
  const blockFirstReads = (includeProject = true) => {
    holdProject = includeProject;
    readGate = new Promise<void>((resolve) => { releaseGate = resolve; });
  };
  const releaseFirstReads = () => { releaseGate?.(); readGate = null; releaseGate = null; };

  /**
   * A PostgREST-shaped chainable+thenable builder. Every method returns the same builder
   * (PostgrestBuilder is immutable-ish but the stub only needs call-shape fidelity); awaiting it
   * records ONE endpoint and resolves an empty-but-valid payload. Writes are recorded under a
   * distinct kind so a mount that writes fails the expected-set assertion loudly.
   */
  function tableBuilder(table: string, op: 'read' | 'insert' | 'update' | 'upsert' | 'delete') {
    const state = { single: false, settled: false };
    const payload = () => {
      if (op !== 'read') return { data: null, error: null };
      if (state.single) return { data: SINGLE_ROWS[table] ?? null, error: null };
      return { data: (TABLE_ROWS[table] ?? []) as unknown[], error: null };
    };
    const builder: Record<string, unknown> = {
      // filter / shape chainables — shape-only fidelity is enough for request counting
      select: () => builder,
      eq: () => builder,
      neq: () => builder,
      gt: () => builder,
      gte: () => builder,
      lt: () => builder,
      lte: () => builder,
      like: () => builder,
      ilike: () => builder,
      is: () => builder,
      in: () => builder,
      contains: () => builder,
      containedBy: () => builder,
      or: () => builder,
      not: () => builder,
      filter: () => builder,
      textSearch: () => builder,
      returns: () => builder,
      order: () => builder,
      range: () => builder,
      limit: () => builder,
      abortSignal: () => builder,
      throwOnError: () => builder,
      csv: () => builder,
      single: () => { state.single = true; return builder; },
      maybeSingle: () => { state.single = true; return builder; },
      // write terminators (chain off the same builder)
      insert: () => builder,
      update: () => builder,
      upsert: () => builder,
      delete: () => builder,
      then: (
        onFulfilled?: ((value: { data: unknown; error: unknown }) => unknown) | null,
        onRejected?: ((reason: unknown) => unknown) | null,
      ) => {
        if (!state.settled) {
          state.settled = true;
          endpoints.push({ kind: op === 'read' ? 'table' : 'write', label: `${op}:${table}` });
        }
        const gate = table === 'projects' && holdProject ? readGate : null;
        return (gate ? gate.then(payload) : Promise.resolve(payload())).then(onFulfilled, onRejected);
      },
      catch: (onRejected?: ((reason: unknown) => unknown) | null) =>
        Promise.resolve(payload()).catch(onRejected),
      finally: (onFinally?: (() => void) | null) => Promise.resolve(payload()).finally(onFinally),
    };
    return builder;
  }

  function rpcBuilder(fn: string) {
    const state = { settled: false };
    const builder: Record<string, unknown> = {
      // paged rpc reads (fetchAllPages) chain .select/.order/.range onto the rpc builder
      select: () => builder,
      eq: () => builder,
      order: () => builder,
      range: () => builder,
      limit: () => builder,
      abortSignal: () => builder,
      throwOnError: () => builder,
      then: (
        onFulfilled?: ((value: { data: unknown; error: unknown }) => unknown) | null,
        onRejected?: ((reason: unknown) => unknown) | null,
      ) => {
        if (!state.settled) {
          state.settled = true;
          endpoints.push({ kind: 'rpc', label: `rpc:${fn}` });
        }
        const data = fn in RPC_RESULTS ? RPC_RESULTS[fn] : [];
        const gate = fn === 'get_project_overview_read' ? readGate : null;
        return (gate ? gate.then(() => ({ data, error: null })) : Promise.resolve({ data, error: null })).then(onFulfilled, onRejected);
      },
      catch: (onRejected?: ((reason: unknown) => unknown) | null) => {
        const data = fn in RPC_RESULTS ? RPC_RESULTS[fn] : [];
        return Promise.resolve({ data, error: null }).catch(onRejected);
      },
      finally: (onFinally?: (() => void) | null) => {
        const data = fn in RPC_RESULTS ? RPC_RESULTS[fn] : [];
        return Promise.resolve({ data, error: null }).finally(onFinally);
      },
    };
    return builder;
  }

  const client = {
    from: (table: string) => tableBuilder(table, 'read'),
    rpc: (fn: string, args: unknown) => { rpcArgs.push({ fn, args }); return rpcBuilder(fn); },
    // The mount path never touches auth/functions/channels (auth comes from AuthContext), but the
    // client must not explode if a surface reaches for them.
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
    functions: { invoke: async () => ({ data: null, error: null }) },
    channel: () => ({ on: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }) }),
    removeChannel: () => {},
  };

  return { configureFigures, resetFigures, setProjectManager, endpoints, rpcArgs, client, IO: NeverNearIntersectionObserver, blockFirstReads, releaseFirstReads, setBudgetRows: (rows: unknown[]) => { RPC_RESULTS.budget_version_read = rows; } };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: stub.client }));

import ProjectDetail from '../ProjectDetail';

/** The Overview's Budget block: spending against the active budget. Orders (40) never count as spending. */
const budgetCard = () => screen.queryByRole('region', { name: 'Budget' });

/** The finance-lens user the plan counts (Admin/Exec/Finance/PM all land on the money lens). */
const financeAuth = {
  session: null,
  currentUser: {
    id: 'user-1',
    org_id: 'org-1',
    role: 'Finance',
    email: 'finance@acme.test',
    full_name: 'Finance User',
    manager_id: null,
  },
  role: 'Finance',
  loading: false,
  profileError: null,
  profileErrorKind: null,
  signInWithPassword: async () => ({ error: null }),
  signInWithMagicLink: async () => ({ error: null }),
  signInWithMicrosoft: async () => ({ error: null }),
  requestPasswordReset: async () => ({ error: null }),
  updatePassword: async () => ({ error: null }),
  resendEmailConfirmation: async () => ({ error: null }),
  signOut: async () => undefined,
  refreshCurrentUser: async () => ({ error: null }),
} as unknown as AuthContextValue;

let activeClient: QueryClient;
function renderProjectDetail(tab = "", role: Role = 'Finance', performanceEnabled = false, prefetchedClient?: QueryClient): QueryClient {
  // Mirror the app's shared client (src/lib/queryClient.ts, ADR-0005): staleTime 30s is what
  // dedupes a read shared by several mount points into ONE request. Only `retry` differs: a
  // retried failed read would double-count endpoints in the log, so the harness retries never.
  const client = prefetchedClient ?? new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 300_000, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
      mutations: { retry: false },
    },
  });
  if (performanceEnabled) {
    client.setQueryData(['org-locale-defaults', 'org-1'], { defaultLocale: null, defaultNumberLocale: null, defaultTimezone: 'Asia/Jakarta' });
    // The indices sit behind the site-day module; the stub's organisation row carries no module column, which reads as off.
    client.setQueryData(orgSwitchKey('org-1', 'moduleSiteDay'), true);
    client.setQueryData(['org-performance-settings', 'org-1'], { enabled: true, bands: { low: '0.90', high: '1.10' } });
  }
  activeClient = client;
  render(
    <AuthContext.Provider value={{ ...financeAuth, role, currentUser: { ...financeAuth.currentUser!, role } }}>
      <ImpersonationProvider realRole={role}>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <MemoryRouter initialEntries={[`/projects/6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f${tab}`]}>
              <Routes>
                <Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>
      </ImpersonationProvider>
    </AuthContext.Provider>,
  );
  return client;
}

/** Let the query tree drain: return once the endpoint log has been stable for two consecutive ticks. */
async function settleRequests(): Promise<void> {
  // Repositories load on their first call. Drain those imports before the DOM wait,
  // so compilation time on the shared machine is not mistaken for a missing shell.
  await act(async () => { await vi.dynamicImportSettled(); });
  await screen.findByRole('tablist', { name: /project sections/i });
  await act(async () => { await vi.dynamicImportSettled(); });
  await waitFor(() => expect(activeClient.isFetching()).toBe(0));
  await waitFor(() => expect(screen.queryByTestId('project-detail-panel-loading')).not.toBeInTheDocument());
  await act(async () => { await vi.dynamicImportSettled(); });
  await waitFor(() => expect(activeClient.isFetching()).toBe(0));
  let stable = 0;
  for (let i = 0; i < 100 && stable < 2; i++) {
    const before = stub.endpoints.length;
    await new Promise((resolve) => setTimeout(resolve, 10));
    stable = stub.endpoints.length === before ? stable + 1 : 0;
  }
}

beforeEach(() => {
  stub.endpoints.length = 0;
  stub.rpcArgs.length = 0;
  stub.resetFigures();
  stub.setProjectManager(null);
  stub.setBudgetRows([]);
  // Fresh observer bookkeeping per test: the static instance array would otherwise hand the
  // intersect test a STALE (disconnected) observer from the previous render.
  stub.IO.instances.length = 0;
});

afterEach(() => {
  stub.releaseFirstReads();
  cleanup();
});

const endpointLabels = (): string[] => stub.endpoints.map((e) => e.label);

describe('ProjectDetail mount request count (AC-PERF-009 harness, plan T0.2)', () => {
  it('fires exactly the measured endpoint set on Overview mount, total 9 (including the statement binding read at mount and the tab counts, #2133)', async () => {
    vi.stubGlobal('IntersectionObserver', stub.IO);
    renderProjectDetail();
    await settleRequests();

    // The MEASURED baseline on current dev (this stub, finance lens, empty-but-valid payloads).
    // The plan's static inventory of 22 route-specific reads sat inside the old-dev measurement
    // of 25; on dev since #1891 the budget fan-out is ONE rpc read, and this measurement is 22:
    //   · the plan's 22 items minus the 3 budget-fan-out reads (#10–13) plus the single
    //     budget_version_read (#1891 = the plan's Step 2, already landed), and
    //   · two in-tree consumers the inventory did not itemize: ProjectMatchReview (via
    //     ProjectErpLink in the header/rail) re-reads the project row under its own key and reads
    //     the org's ERP binding; the Overview foot's survey eligibility resolves org features.
    // Step-1 deltas (1a/1b/1c) each remove exactly the deferred reads; totals shift down from here.
    // Step 3 (AC-PERF-009): the finance-lens mount is the plan's five route reads (project, overview read,
    // invoices, procurements) plus one in-tree consumer the plan did not itemize (survey eligibility);
    // #2057 moved ProjectErpLink's two reads behind the Project details popover.
    // Statements already read the Odoo binding after successful money resolution. Their host
    // now mounts alongside the money reads to avoid a waterfall, so that same binding read
    // starts at mount. This fixture has null billing (money unavailable), which previously
    // prevented the statement host from mounting at all; the successful page total is unchanged.
    expect(endpointLabels().sort()).toEqual(
      [
        'read:projects', // useProject
        'read:external_org_bindings', // Statement ledger mode starts with its host, independent of money projections.
        'rpc:get_project_overview_read', // finances, billing, BoQ, budget, committed spend, ownership, ledger, milestones, comment count, fx
        'rpc:get_project_tab_counts', // #2133: the counts on the section tabs
        'read:sales_invoices',
        'read:procurements',
        'read:tasks', // Phase progress and its actions must be available on open.
        // #2057: the ERP match-review context (a second projects read + the org binding check) now loads when
        // the header's Project details popover opens, not on mount.
        'rpc:resolved_org_features', // Overview-foot survey eligibility
        // The org's currency and time zone (FX context), through the one shared organisation read. The signed-in shell asks
        // for the same row, so in the app both take it from one request (#3051). This stub has no auth listener, so the
        // old per-reader share threw before reading and this request went unseen here.
        'read:organizations',
      ].sort(),
    );
    expect(endpointLabels()).toHaveLength(9);
    for (const endpoint of ['read:sales_invoices', 'read:procurements', 'read:tasks', 'read:organizations']) {
      expect(endpointLabels().filter((label) => label === endpoint)).toHaveLength(1);
    }
  });

  it('holds budget actuals, procurement and milestones until the budget lines have painted', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    stub.setBudgetRows([{
      version_id: 'bv-1', version_no: 1,
      version_row: { id: 'bv-1', project_id: '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f', version: 1, name: 'Version 1', status: 'Active', budget_mode: 'per_year', currency: 'USD', created_at: '2026-01-01T00:00:00Z' },
      line_items: [{ id: 'line-1', budget_version_id: 'bv-1', category: 'Labor', description: 'Project team', budgeted_amount: 1000 }],
      editor_ids: [], total: 1000,
    }]);
    renderProjectDetail('/budget');
    await act(async () => { await vi.dynamicImportSettled(); });
    await waitFor(() => expect(endpointLabels()).toContain('rpc:budget_version_read'));
    expect(endpointLabels()).not.toContain('rpc:get_project_finances');
    expect(endpointLabels()).not.toContain('read:procurements');
    expect(endpointLabels()).not.toContain('rpc:get_project_milestones');
    await waitFor(() => expect(screen.queryByTestId('budget-loading')).not.toBeInTheDocument());
    expect(screen.getAllByText('Labor').length).toBeGreaterThan(0);
    expect(screen.queryByText('Spending is not linked')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Finish spending setup' })).not.toBeInTheDocument();
    expect(endpointLabels()).not.toContain('rpc:get_project_finances');
    await act(async () => {
      frames.splice(0).forEach((frame) => frame(0));
      frames.splice(0).forEach((frame) => frame(16));
    });
    await waitFor(() => expect(endpointLabels()).toContain('rpc:get_project_finances'));
    await waitFor(() => expect(endpointLabels()).toContain('read:procurements'));
    await waitFor(() => expect(endpointLabels()).toContain('rpc:get_project_milestones'));
  });

  it('keeps draft return available while deferring activation checks until after the first paint', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    stub.setBudgetRows([{
      version_id: 'bv-1', version_no: 1,
      version_row: { id: 'bv-1', project_id: '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f', version: 1, name: 'Draft', status: 'Draft', budget_mode: 'per_year', created_by: 'another-user', currency: 'USD', created_at: '2026-01-01T00:00:00Z' },
      line_items: [{ id: 'line-1', budget_version_id: 'bv-1', category: 'Labor', description: 'Project team', budgeted_amount: 1000 }], editor_ids: [], total: 1000,
    }]);
    renderProjectDetail('/budget');
    await screen.findByRole('button', { name: 'Return' });
    expect(endpointLabels()).not.toContain('rpc:budget_activation_mode');
    await act(async () => {
      frames.splice(0).forEach((frame) => frame(0));
      frames.splice(0).forEach((frame) => frame(16));
    });
    await waitFor(() => expect(endpointLabels()).toContain('rpc:budget_activation_mode'));
  });

  it('starts no statement catalogue or ledger-mode reads on the Engineer delivery overview', async () => {
    vi.stubGlobal('IntersectionObserver', stub.IO);
    renderProjectDetail('', 'Engineer');
    await settleRequests();
    expect(endpointLabels()).not.toContain('read:external_org_bindings');
    expect(endpointLabels()).not.toContain('rpc:get_financial_statement_catalogue');
    expect(endpointLabels()).toContain('read:tasks');
  });

  it.each([['', 'Finance'], ['', 'Admin'], ['', 'Executive']] as const)('renders the recorded budget figure on %s for %s without extra reads', async (tab, role) => {
    stub.configureFigures();
    renderProjectDetail(tab, role);
    await settleRequests();
    expect(budgetCard()).toHaveTextContent('Spent $50 of $100');
    expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
    expect(endpointLabels()).not.toContain('read:survey_certified_lines');
  });

  it('shows the same budget figure to the assigned project manager', async () => {
    stub.configureFigures();
    stub.setProjectManager('user-1');
    renderProjectDetail('', 'Project Manager');
    await settleRequests();
    expect(budgetCard()).toHaveTextContent('Spent $50 of $100');
    expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
  });

  it('does not render budget figures to the delivery role', async () => {
    stub.configureFigures();
    renderProjectDetail('', 'Engineer');
    await settleRequests();
    expect(budgetCard()).toBeNull();
    expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
  });

  it.each([['hidden prices', true], ['no budget right', false]] as const)(
    'keeps the same header before and after the read for %s', async (_label, hidden) => {
      setHidePricesActive(hidden);
      setPricesHidden(hidden, true);
      stub.configureFigures(true);
      renderProjectDetail('', 'Engineer');
      await settleRequests();
      const before = screen.getByTestId('project-facts-line').textContent;
      expect(budgetCard()).toBeNull();
      expect(before).not.toContain('50%');
      cleanup();
      stub.configureFigures(false);
      renderProjectDetail('', 'Engineer');
      await settleRequests();
      expect(screen.getByTestId('project-facts-line').textContent).toBe(before);
      expect(budgetCard()).toBeNull();
      expect(screen.getByTestId('project-facts-line')).not.toHaveTextContent('50%');
      const overviewCalls = stub.rpcArgs.filter(({ fn }) => fn === 'get_project_overview_read');
      expect(overviewCalls).toHaveLength(2);
      for (const call of overviewCalls) expect(call.args).toMatchObject({ p_include_money: false, p_include_budget: false });
      setHidePricesActive(false);
      setPricesHidden(false, true);
    },
  );

  it('falls back through the real page after a database-only rollback', async () => {
    stub.configureFigures(true);
    renderProjectDetail();
    await settleRequests();
    await waitFor(() => expect(budgetCard()).toHaveTextContent('Spent $50 of $100'));
    expect(endpointLabels()).toContain('rpc:project_budget_positions');
    expect(endpointLabels()).toContain('read:survey_certified_lines');
  });

  it('reuses an already prefetched overview when opening contract', async () => {
    stub.configureFigures();
    setHidePricesActive(false); setPricesHidden(false, true);
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
    preloadProjectOverview(client, 'org-1', '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f', { may: () => true, realRole: 'Finance' });
    renderProjectDetail('/contract', 'Finance', false, client);
    await settleRequests();
    // The header carries the contract value here; budget use is read on Overview.
    expect(screen.getByTestId('contract-value-amount')).toBeInTheDocument();
    expect(endpointLabels().filter((label) => label === 'rpc:get_project_overview_read')).toHaveLength(1);
    expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
  });

  it('reuses a prefetched contract project without prefetching a separate position', async () => {
    stub.configureFigures();
    setHidePricesActive(false); setPricesHidden(false, true);
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
    preloadProjectHeader(client, 'org-1', '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f', { may: () => true, realRole: 'Finance' }, false);
    renderProjectDetail('/contract', 'Finance', false, client);
    await settleRequests();
    // The header carries the contract value here; budget use is read on Overview.
    expect(screen.getByTestId('contract-value-amount')).toBeInTheDocument();
    expect(endpointLabels().filter((label) => label === 'rpc:get_project_overview_read')).toHaveLength(1);
    expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
  });

  it('uses the contract batch for the header without a separate position read', async () => {
    stub.blockFirstReads(false);
    renderProjectDetail('/contract');
    await screen.findByRole('tablist', { name: /project sections/i });
    await waitFor(() => expect(endpointLabels()).toContain('rpc:get_project_overview_read'));
    expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
    stub.releaseFirstReads();
    await settleRequests();
    expect(endpointLabels().filter((label) => label === 'rpc:get_project_overview_read')).toHaveLength(1);
    expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
    expect(stub.rpcArgs.find(({ fn }) => fn === 'get_project_overview_read')?.args).toMatchObject({ p_include_money: true, p_include_commitments: false, p_include_budget: false });
  });

  it('waits for overview facts when the project resolves first', async () => {
    stub.configureFigures();
    stub.blockFirstReads(false);
    const client = renderProjectDetail();
    await screen.findByRole('tablist', { name: /project sections/i });
    expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
    stub.releaseFirstReads();
    await settleRequests();
    expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
    expect(endpointLabels()).not.toContain('read:survey_certified_lines');
    expect(budgetCard()).toHaveTextContent('Spent $50 of $100');
    expect(client.getQueryData(['project-billing', 'org-1', '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f'])).toMatchObject({ contractLines: [{ allocations: [{ surveyedQuantity: 4, qualityReadyQuantity: 3 }] }] });
  });

  it('waits for the overview to supply the shared budget position', async () => {
    stub.blockFirstReads();
    renderProjectDetail();
    await act(async () => { await vi.dynamicImportSettled(); });
    await waitFor(() => {
      expect(endpointLabels()).toContain('read:projects');
      expect(endpointLabels()).toContain('rpc:get_project_overview_read');
      expect(endpointLabels()).not.toContain('rpc:project_budget_positions');
    });
    expect(screen.queryByRole('tablist', { name: /project sections/i })).not.toBeInTheDocument();
    stub.releaseFirstReads();
    await settleRequests();
  });

  it('starts the Tasks tab read while the project record is still loading', async () => {
    stub.blockFirstReads();
    const client = renderProjectDetail('/tasks');
    await waitFor(() => expect(endpointLabels()).toContain('read:projects'));
    await waitFor(() => expect(client.getQueryState(['tasks', 'org-1', '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f', 'tab'])?.fetchStatus).toBe('fetching'));
    expect(screen.queryByRole('tablist', { name: /project sections/i })).not.toBeInTheDocument();
    stub.releaseFirstReads();
    await settleRequests();
    expect(endpointLabels().filter((label) => label === 'read:projects')).toHaveLength(2);
  });

  it('shares one position read when switching from Overview to Budget even after the reading becomes stale', async () => {
    const client = renderProjectDetail();
    await settleRequests();
    const key = ['project-budget-positions', 'org-1', '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f'];
    client.setQueryData(key, client.getQueryData(key), { updatedAt: Date.now() - 60_000 });
    await userEvent.click(screen.getByRole('tab', { name: /^Budget$/u }));
    await screen.findByRole('region', { name: 'Budget figures' }, { timeout: 10_000 });
    await waitFor(() => expect(client.getQueryState(key)?.fetchStatus).toBe('idle'));
    expect(screen.getByRole('tab', { name: /^Budget$/u })).toHaveAttribute('aria-selected', 'true');
    expect(endpointLabels().filter((label) => label === 'rpc:project_budget_positions')).toHaveLength(0);
  });

  it('AC-PERF-003: the work-order reads fire exactly once when the block nears the viewport', async () => {
    vi.stubGlobal('IntersectionObserver', stub.IO);
    renderProjectDetail();
    await settleRequests();
    expect(endpointLabels().filter((label) => label.startsWith('read:work_order') || label === 'read:work_orders')).toEqual([]);

    // The user scrolls: the block enters the 300px approach margin and mounts.
    act(() => stub.IO.instances.at(-1)!.trigger(true));
    await vi.waitFor(() => {
      const labels = endpointLabels().filter((label) => label.startsWith('read:work_order'));
      expect(labels.sort()).toEqual(['read:work_orders']);
    });
    // Exactly once — let everything drain, then re-check.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(endpointLabels().filter((label) => label.startsWith('read:work_order'))).toHaveLength(1);
  });
  it('starts phase tasks on open before any viewport intersection', async () => {
    vi.stubGlobal('IntersectionObserver', stub.IO);
    renderProjectDetail();
    await settleRequests();

    await vi.waitFor(() => expect(endpointLabels().filter((label) => label === 'read:tasks')).toHaveLength(1));
  });

  it('AC-DEL-022: a project manager can plan phases before any viewport intersection', async () => {
    vi.stubGlobal('IntersectionObserver', stub.IO);
    renderProjectDetail('', 'Project Manager');
    await settleRequests();

    await userEvent.click(within(screen.getByTestId('record-header-actions')).getByRole('button', { name: 'Update phases' }));
    await userEvent.click(screen.getByRole('button', { name: 'Plan delivery phases' }));
    expect(await screen.findByRole('dialog', { name: 'New phase' })).toBeInTheDocument();
  });

  it('AC-CSP-016: starts performance before the overview summaries settle, sharing the panel read', async () => {
    vi.stubGlobal('IntersectionObserver', stub.IO);
    stub.blockFirstReads(false);
    renderProjectDetail('', 'Finance', true);
    await act(async () => { await vi.dynamicImportSettled(); });
    await screen.findByRole('tablist', { name: /project sections/i });
    expect(screen.getByTestId('project-detail-panel-loading')).toBeInTheDocument();
    await waitFor(() => expect(endpointLabels().filter((label) => label === 'rpc:get_work_order_performance')).toHaveLength(1));

    stub.releaseFirstReads();
    await settleRequests();
    // The indices are one closed row under Budget: open it to read them.
    await userEvent.click(within(screen.getByTestId('project-performance')).getByRole('button', { name: /^Cost and schedule performance/ }));
    expect(screen.getByTestId('project-performance-cpi-value')).toHaveTextContent('1.20');
    expect(screen.getByTestId('project-performance-spi-value')).toHaveTextContent('0.80');
    expect(endpointLabels().filter((label) => label === 'rpc:get_work_order_performance')).toHaveLength(1);
  });
});

describe("tab reads", () => {
  it("S19 documents skips unused overview summaries and shares header reads", async () => {
    renderProjectDetail("/documents");
    await settleRequests();
    expect(endpointLabels()).not.toContain("rpc:get_project_overview_read");
    expect(endpointLabels().filter(x => x === "rpc:project_budget_positions")).toHaveLength(1);
  });

});

import { describe, it, expect, vi, afterEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jobTap, resetJobTap } from '@/src/test/jobTap';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { expectCreateShell, parentCrumb, renderTopBar } from '@/src/test/createShell';

const h = vi.hoisted(() => ({
  query: { projects: {}, units: {}, plans: {} } as Record<string, Record<string, unknown>>,
  tz: 'Asia/Jakarta',
  minLead: 0,
  existing: null as null | Record<string, unknown>,
  read: null as null | Record<string, unknown>,
  sections: [] as Array<{ id: string; code: string; name: string }>,
  sectionPlans: [] as Array<{ itemId: string; sectionPlanQty: number | null; sectionPriorQty: number | null }>,
  planSource: null as string | null,
  linePlans: null as null | unknown[],
  sectionError: false,
  prior: [] as Array<{ requestId: string; number: string; status: string; quantity: number; neededBy: string }>,
  warehouses: [{ id: 'wh1', code: 'S1', name: 'Site one', kind: 'site', archived_at: null, project_id: 'p1' }] as unknown[],
  warehouseEnabled: vi.fn(),
  warehouseQuery: { isPending: false, isError: false, refetch: vi.fn() },
  saveDraft: { mutateAsync: vi.fn().mockResolvedValue('r1'), isPending: false },
  submit: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
  rereadGate: undefined as Promise<void> | undefined,
}));
vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useMaterialRequest: (id?: string) => h.read ?? ({
    data: id ? (h.existing ?? { projectId: 'p1', workOrderId: 'w1', neededBy: '2026-11-25', note: null, lines: [{ id: 'l1', itemId: 'i1', quantity: 2, overPlanReason: null }], events: [] }) : undefined,
    isPending: false, isError: false, refetch: async () => { await h.rereadGate; return { data: h.existing }; },
  }),
  useMaterialRequestMutations: () => ({ saveDraft: h.saveDraft, submit: h.submit }),
  useMaterialRequestMinLead: () => ({ data: (h as { minLead?: number }).minLead ?? 0 }),
  usePriorRequests: (_wo: string, _item: string, _ex: unknown, enabled: boolean) => ({ data: enabled ? h.prior : undefined, isPending: false, isError: false }),
  useLinePlans: () => ({ data: h.linePlans ?? [{ itemId: 'i1', planQty: 10, priorQty: 4, planSource: h.planSource }], isPending: false, isError: false, ...h.query.plans }),
}));
vi.mock('@/src/hooks/useUsageStandards', () => ({ useConsumablePlan: () => ({ data: undefined, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useWorkOrderSectionMaterials', () => ({
  useLiveSections: () => ({ data: h.sections, isPending: false, isError: false, ...h.query.sections }),
  useSectionLinePlans: () => ({ data: h.sectionError ? undefined : h.sectionPlans, isPending: false, isError: h.sectionError, refetch: vi.fn(), ...h.query.sectionPlans }),
}));
vi.mock('@/src/hooks/useUsageThresholds', () => ({ useUsageThresholds: () => ({ thresholds: { pct1: null, pct2: null }, isPending: false, isError: false, reload: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: [{ id: 'p1', name: 'Site Alpha', short_name: null, code: null }], status: 'ready', onQueryChange: () => undefined, onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined, ...h.query.projects }) }));
vi.mock('@/src/hooks/useProjectIdentities', () => ({
  useProjectIdentityById: (id?: string) => ({ data: id ? { id, name: 'Site Alpha', short_name: null, project_manager_id: 'pm1' } : undefined, isError: false, isFetching: false, refetch: () => undefined }),
  useProjectIdentitiesByIds: () => ({ data: { p1: { id: 'p1', name: 'Site Alpha', short_name: null, project_manager_id: 'pm1' } }, isError: false, isFetching: false, refetch: () => undefined }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [{ id: 'w1', title: 'Slab', wo_number: 'WO-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockItemSearch: (input: { search: string }) => {
    const rows = ([{ id: 'i1', code: 'CEM', name: 'Cement', description: '50 kg bag, type I', unit_id: 'u1', archived_at: null }, { id: 'i2', code: 'BRK', name: 'Brick', description: null, unit_id: 'u2', archived_at: null }]).filter((r) => `${r.code} ${r.name} ${r.description ?? ''}`.toLowerCase().includes(input.search.toLowerCase()));
    return { data: { pages: [{ rows, total: rows.length }] }, isPending: false, isError: false, isFetching: false, isFetchingNextPage: false, hasNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
  },
  useStockItemsByIds: (ids: string[]) => ({ data: ([{ id: 'i1', code: 'CEM', name: 'Cement', description: '50 kg bag, type I', unit_id: 'u1', archived_at: null }, { id: 'i2', code: 'BRK', name: 'Brick', description: null, unit_id: 'u2', archived_at: null }]).filter((r) => ids.includes(r.id)), isError: false, refetch: vi.fn(), ...h.query.items }),
  useStockWarehouses: (_all: boolean, options?: { enabled: boolean }) => { h.warehouseEnabled(options?.enabled ?? true); return { data: h.warehouses, ...h.warehouseQuery, ...h.query.warehouses }; },
  useStockUnits: () => ({ data: [{ id: 'u1', code: 'BAG', whole_only: false }, { id: 'u2', code: 'PCS', whole_only: true }], ...h.query.units }),
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: h.tz }, isPending: false }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));
// #3098: a line with no plan shows where to plan, which asks the role.
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));

import MaterialRequestNewPage from './MaterialRequestNew';

const ITEM_NAME: Record<string, RegExp> = { i1: /^Cement/, i2: /^Brick/ };
const pickItem = async (id: string, nth = 0) => {
  await userEvent.click(screen.getAllByRole('combobox', { name: /^item/i })[nth]);
  await userEvent.click(await screen.findByRole('option', { name: ITEM_NAME[id] }));
};
const pick = async (label: RegExp, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

describe('recover material request lookups', () => {
  const form = () => <MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>;
  afterEach(() => { h.query = { projects: {}, units: {}, plans: {} }; vi.clearAllMocks(); });

  it('starts the location lookup only after project selection and keeps the draft while it retries', async () => {
    const refetch = vi.fn();
    h.query.warehouses = { isError: true, refetch };
    const view = render(form());
    expect(h.warehouseEnabled).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
    await pick(/^project/i, 'Site Alpha');
    expect(h.warehouseEnabled).toHaveBeenLastCalledWith(true);
    await userEvent.type(screen.getByLabelText(/^note/i), 'East gate');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '3');
    const retry = screen.getByRole('button', { name: /retry/i });
    await userEvent.click(retry);
    h.query.warehouses = { data: undefined, isPending: true, isFetched: true, isFetching: true, refetch };
    view.rerender(form());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/no site, yard or staging location yet/)).toBeNull();
    h.query.warehouses = {};
    view.rerender(form());
    expect(screen.getByDisplayValue('East gate')).toBeInTheDocument();
    expect(screen.getByLabelText(/^quantity/i)).toHaveValue('3');
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
  });

  it('keeps a single item retry in focus while the catalogue reloads', async () => {
    const refetch = vi.fn();
    h.query.items = { isError: true, data: undefined, refetch };
    const view = render(form());
    const retry = screen.getByRole('button', { name: /retry/i });
    await userEvent.click(retry);
    h.query.items = { isPending: true, isFetched: true, isFetching: true, data: undefined, refetch };
    view.rerender(form());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    expect(refetch).toHaveBeenCalledTimes(1);
    h.query.items = {};
    view.rerender(form());
    await userEvent.click(screen.getByRole('combobox', { name: /^item/i }));
    expect(await screen.findByRole('option', { name: /^Cement/ })).toBeInTheDocument();
  });

  it('reserves the section control while its choices arrive so the next field stays in place', async () => {
    h.query.sections = { isPending: true, data: undefined };
    const view = render(form());
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    const field = screen.getByLabelText('Section');
    expect(field).toBeDisabled();
    expect(field).toHaveDisplayValue('Loading section…');
    expect(screen.getByText('Loading section…', { selector: '[role="status"]' })).toBeInTheDocument();
    h.query.sections = { data: [{ id: 's1', code: 'A', name: 'North' }] };
    view.rerender(form());
    expect(screen.getByLabelText('Section')).toBe(field);
    expect(field).toBeEnabled();
    expect(field).toHaveDisplayValue('No section');
  });

  it('only requests a section retry after a work order is chosen, keeping the note and focus', async () => {
    const refetch = vi.fn();
    h.query.sections = { isError: true, refetch };
    const view = render(form());
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await userEvent.type(screen.getByLabelText(/^note/i), 'North gate');
    const retry = screen.getByRole('button', { name: /retry/i });
    await userEvent.click(retry);
    h.query.sections = { isPending: true, isFetched: true, isFetching: true, refetch };
    view.rerender(form());
    expect(retry).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(refetch).toHaveBeenCalledTimes(1);
    h.query.sections = { data: [{ id: 's1', code: 'A', name: 'North' }] };
    view.rerender(form());
    expect(screen.getByRole('option', { name: 'A · North' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('North gate')).toBeInTheDocument();
  });

  it('keeps the work order plan and quantity while recovering the selected section allocation', async () => {
    const refetch = vi.fn();
    h.query.sections = { data: [{ id: 's1', code: 'A', name: 'North' }] };
    h.query.sectionPlans = { isPending: true };
    const view = render(form());
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await userEvent.selectOptions(screen.getByLabelText('Section'), 's1');
    expect(screen.queryByText(/loading the section plan/i)).toBeNull();
    await pickItem('i1');
    expect(screen.getByText(/loading the section plan/i)).toBeInTheDocument();
    const qty = screen.getByLabelText(/^quantity/i);
    await userEvent.clear(qty);
    await userEvent.type(qty, '3');
    h.query.sectionPlans = { isError: true, refetch };
    view.rerender(form());
    expect(screen.getByTestId('mrq-plan')).toHaveTextContent('10');
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
    h.query.sectionPlans = { data: [{ itemId: 'i1', sectionPlanQty: 6, sectionPriorQty: 4 }] };
    view.rerender(form());
    expect(screen.getByTestId('mrq-section-plan')).toHaveTextContent('Section plan');
    expect(screen.getByTestId('mrq-section-plan-qty')).toHaveTextContent(/^6\b/);
    expect(qty).toHaveValue('3');
    expect(screen.getByLabelText('Section')).toHaveValue('s1');
    expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
  });

  it('distinguishes a project read failure from zero matches and retries the same search', async () => {
    const refetch = vi.fn();
    h.query.projects = { status: 'error', rows: [], onRetry: refetch };
    const view = render(form());
    await userEvent.click(screen.getByRole('combobox', { name: /^project/i }));
    await userEvent.type(await screen.findByPlaceholderText(/search by title or code/i), 'Alpha');
    await userEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
    h.query.projects = {};
    view.rerender(form());
    expect(await screen.findByRole('option', { name: 'Site Alpha' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Alpha')).toHaveFocus();
  });

  it('keeps quantity and note through a unit retry, with no false plan wait before choosing work', async () => {
    const refetch = vi.fn();
    h.query.plans = { data: undefined, isPending: true };
    const view = render(form());
    await pickItem('i1');
    h.query.units = { data: undefined, isPending: true };
    view.rerender(form());
    expect(screen.queryByText('…')).toBeNull();
    expect(screen.queryByText(/Quantity \(\)/)).toBeNull();
    expect(screen.getByText('Loading units…')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^quantity/i), '3');
    await userEvent.type(screen.getByLabelText(/^note/i), 'North gate');
    h.query.units = { data: undefined, isError: true, refetch };
    view.rerender(form());
    expect(screen.getByLabelText(/^quantity/i)).toHaveAccessibleDescription(/Unit unavailable/);
    const retry = screen.getByRole('button', { name: /retry/i });
    await userEvent.click(retry);
    h.query.units = { data: undefined, isPending: true, isFetching: true, isFetched: true, refetch };
    view.rerender(form());
    expect(retry).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(refetch).toHaveBeenCalledTimes(1);
    h.query.units = {};
    view.rerender(form());
    expect(screen.getByLabelText(/^quantity.*BAG/i)).toHaveValue('3');
    expect(screen.getByDisplayValue('North gate')).toBeInTheDocument();
    expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
  });

  it('#3362 keeps the Quantity field and its focus while the plan arrives and when another line gets an item', async () => {
    h.query.plans = { data: undefined, isPending: true };
    const view = render(form());
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    const qty = screen.getByLabelText(/^quantity/i);
    await userEvent.type(qty, '1');
    h.query.plans = {};
    view.rerender(form());
    const after = screen.getByLabelText(/^quantity/i);
    expect(after).toBe(qty);
    expect(after).toHaveFocus();
    await userEvent.type(after, '2');
    expect(after).toHaveValue('12');
    await userEvent.click(screen.getByRole('button', { name: /add item/i }));
    await pickItem('i2', 1);
    expect(screen.getAllByLabelText(/^quantity/i)[0]).toBe(qty);
    expect(qty).toHaveValue('12');
  });

  it('distinguishes a missing unit from a failed read', async () => {
    h.query.units = { data: [] };
    render(form());
    await pickItem('i1');
    expect(screen.getByText('Unit unavailable for this item.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
  });

  it('offers one plan retry for multiple lines without losing a quantity', async () => {
    const refetch = vi.fn();
    h.query.plans = { isError: true, data: undefined, refetch };
    const view = render(form());
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '2');
    await userEvent.click(screen.getByRole('button', { name: /add item/i }));
    await pickItem('i2', 1);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
    h.query.plans = {};
    view.rerender(form());
    expect(screen.getByLabelText(/^quantity.*BAG/i)).toHaveValue('2');
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
  });
});

describe('raise a material request on a section (#2576)', () => {
  afterEach(() => { h.sections = []; h.sectionPlans = []; h.linePlans = null; h.sectionError = false; vi.clearAllMocks(); });

  it('FR-WOS-009 offers no section picker for a work order with none', async () => {
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    expect(screen.queryByLabelText('Section')).not.toBeInTheDocument();
  });

  it('JOB-MRQ-PRIOR: tapping "already requested" lists the earlier requests and the stock already sent', async () => {
    // A day in the current year shows without its year, so the clock is pinned inside 2026.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-10T05:00:00Z') });
    onTestFinished(() => { vi.useRealTimers(); });
    h.prior = [{ requestId: 'r9', number: 'MR-009', status: 'approved', quantity: 3, neededBy: '2026-11-20' }];
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    expect(screen.queryByTestId('mrq-prior-list')).toBeNull();
    // #3362: the figure carries a chevron (right closed, down open) and stays a keyboard button
    const toggle = screen.getByTestId('mrq-prior-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle.querySelector('svg')).not.toHaveClass('rotate-90');
    toggle.focus();
    await userEvent.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle.querySelector('svg')).toHaveClass('rotate-90');
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByTestId('mrq-prior-list')).toBeNull();
    await userEvent.click(screen.getByTestId('mrq-prior-toggle'));
    const list = screen.getByTestId('mrq-prior-list');
    // #3362: rows on the line grid's columns: number and status, needed-by, quantity
    const row = within(list).getByText('MR-009').closest('li')!;
    expect(row).toHaveTextContent('Approved');
    expect(row).toHaveTextContent('3');
    expect(within(list).getAllByText('20 Nov').length).toBeGreaterThan(0);
    // 4 already requested, 3 on the request, so 1 is stock already sent to the work order
    expect(within(list).getByText('Stock already sent to this work order').closest('li')).toHaveTextContent('1');
    // the last row adds up to the figure in the same column
    expect(within(list).getByText('Requested before').closest('li')).toHaveTextContent('4');
    // #3853: the opened list ends by saying what the figure counts
    expect(within(list).getByText(/^Counted: requests that are pending or approved, and stock already moved to the project\./)).toBeVisible();
  });

  it('FR-WOS-015 a line within the work order\'s plan but over its section\'s allocation asks for a reason, and the header carries the section', async () => {
    h.sections = [{ id: 's1', code: 'A', name: 'North' }];
    h.sectionPlans = [{ itemId: 'i1', sectionPlanQty: 6, sectionPriorQty: 4 }];
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await userEvent.selectOptions(screen.getByLabelText('Section'), 's1');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '3');
    // work order: plan 10, prior 4, new total 7 (within); section: plan 6, prior 4, new total 7 (over)
    expect(screen.getByTestId('mrq-plan-qty')).toHaveTextContent(/^10\b/);
    expect(screen.getByTestId('mrq-prior-qty')).toHaveTextContent(/^4\b/);
    expect(screen.getByTestId('mrq-new-total')).toHaveTextContent(/^7\b/);
    expect(screen.getByTestId('mrq-section-plan')).toHaveTextContent('Section plan');
    expect(screen.getByTestId('mrq-section-plan-qty')).toHaveTextContent(/^6\b/);
    expect(screen.getByTestId('mrq-section-prior-qty')).toHaveTextContent(/^4\b/);
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    expect(await screen.findByText(/Give a reason/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Why do you need more/), 'Extra run');
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    expect(h.saveDraft.mutateAsync.mock.calls[0][0].header.sectionId).toBe('s1');
  });

  it('a section with no allocation for the item is checked against the work order only', async () => {
    h.sections = [{ id: 's1', code: 'A', name: 'North' }];
    h.sectionPlans = [{ itemId: 'i1', sectionPlanQty: null, sectionPriorQty: 0 }];
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await userEvent.selectOptions(screen.getByLabelText('Section'), 's1');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '3');
    expect(screen.queryByTestId('mrq-section-plan')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Why do you need more/)).not.toBeInTheDocument();
  });
});

describe('#3557 the new total is shown against each applicable limit', () => {
  afterEach(() => { h.sections = []; h.sectionPlans = []; h.linePlans = null; h.sectionError = false; vi.clearAllMocks(); });
  const setup = async (sectionPlan: number | null, qty: string) => {
    h.sections = [{ id: 's1', code: 'A', name: 'North' }];
    h.sectionPlans = [{ itemId: 'i1', sectionPlanQty: sectionPlan, sectionPriorQty: 4 }];
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await userEvent.selectOptions(screen.getByLabelText('Section'), 's1');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), qty);
  };
  it('equal to the section plan is within it: no warning, no reason asked', async () => {
    await setup(6, '2');
    expect(screen.getByTestId('mrq-section-new-total')).toHaveTextContent(/^6\b/);
    expect(screen.queryByTestId('mrq-section-over')).toBeNull();
    expect(screen.queryByText('Over plan')).toBeNull();
    expect(screen.queryByLabelText(/Why do you need more/)).toBeNull();
  });
  it('fits the work order but exceeds the section: the warning sits beside the section, not the order', async () => {
    await setup(6, '3');
    expect(screen.getByTestId('mrq-new-total')).toHaveTextContent(/^7\b/);
    expect(screen.getByTestId('mrq-section-new-total')).toHaveTextContent(/^7\b/);
    expect(screen.getByTestId('mrq-section-over')).toHaveTextContent('Over section plan');
    expect(screen.queryByText('Over plan')).toBeNull();
    expect(screen.getByLabelText(/Why do you need more/)).toBeInTheDocument();
  });
  it('exceeds the work order but fits the section: only the order is marked', async () => {
    await setup(20, '7');
    expect(screen.getByText('Over plan')).toBeInTheDocument();
    expect(screen.queryByTestId('mrq-section-over')).toBeNull();
  });
  it('exceeds both: both are marked', async () => {
    await setup(6, '7');
    expect(screen.getByText('Over plan')).toBeInTheDocument();
    expect(screen.getByTestId('mrq-section-over')).toBeInTheDocument();
  });
  it('an ordinary request within both limits saves the picked item and quantity, found by its specification', async () => {
    await setup(null, '1');
    await userEvent.click(screen.getByRole('combobox', { name: /^item/i }));
    await userEvent.type(await screen.findByRole('combobox', { name: /search/i }), 'type I');
    expect(await screen.findByRole('option', { name: /50 kg bag/ })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    const call = h.saveDraft.mutateAsync.mock.calls[0][0];
    expect(call.lines).toEqual([{ itemId: 'i1', quantity: 1, overPlanReason: null }]);
    expect(h.submit.mutateAsync).toHaveBeenCalled();
  });
  it('a plan that cannot be read says so and is not called a missing plan', async () => {
    h.linePlans = [];
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    expect(screen.getByTestId('mrq-plan')).toHaveTextContent('Plan figures unavailable');
    expect(screen.queryByTestId('mrq-no-plan')).toBeNull();
  });
  it('a failed section read keeps the draft, blocks the send and is not shown as an unplanned request', async () => {
    h.sectionError = true;
    await setup(6, '3');
    expect(screen.getByTestId('mrq-section-plan-error')).toHaveTextContent(/Couldn't load|could not be loaded/);
    expect(screen.queryByTestId('mrq-no-plan')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^quantity/i)).toHaveValue('3');
  });
});

describe('raise a material request', () => {
  it('#3551 before a project is chosen Send says why it is unavailable, and a wide screen has no Back button beside the breadcrumb', () => {
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose a project first.');
    expect(screen.getByRole('button', { name: 'Send for approval' })).toHaveAccessibleDescription('Choose a project first.');
    // The one back link shows only where the top bar is narrow (#2447).
    expect(screen.getByRole('button', { name: /^Back/ }).parentElement).toHaveClass('hidden', 'max-[1100px]:flex');
  });
  it.each([
    ['standard', 'From usage standards'], ['adjusted', 'Adjusted by the planner'], ['allowance', 'From material allowance'], ['none', 'No plan'],
  ])('AC-CUS-008 the form names where the plan figure %s comes from', async (source, label) => {
    h.planSource = source;
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pickItem('i1');
    expect(screen.getByTestId('mrq-plan-source')).toHaveTextContent(label);
    h.planSource = null;
  });
  it('FR-CUS-012 a plan with no source names none (nothing is guessed)', async () => {
    h.planSource = null;
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pickItem('i1');
    expect(screen.queryByTestId('mrq-plan-source')).not.toBeInTheDocument();
  });
  it('AC-MRQ-001 an over-plan line asks for a reason and cannot be sent without one', async () => {
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '8');
    expect(screen.getByTestId('mrq-plan-qty')).toHaveTextContent(/^10\b/);
    expect(screen.getByTestId('mrq-prior-qty')).toHaveTextContent(/^4\b/);
    expect(screen.getByTestId('mrq-new-total')).toHaveTextContent(/^12\b/);
    expect(screen.getByTestId('mrq-plan')).toHaveTextContent('Over plan');
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    expect(await screen.findByText(/Give a reason/)).toBeInTheDocument();
    expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/Why do you need more/), 'Extra slab pour');
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    expect(h.saveDraft.mutateAsync).toHaveBeenCalledOnce();
    expect(h.saveDraft.mutateAsync.mock.calls[0][0].lines).toEqual([{ itemId: 'i1', quantity: 8, overPlanReason: 'Extra slab pour' }]);
    expect(h.submit.mutateAsync).toHaveBeenCalledOnce();
  });

  describe('#3589 Save draft with the over-plan reason still empty', () => {
    const overPlan = async () => {
      h.saveDraft.mutateAsync.mockClear(); h.submit.mutateAsync.mockClear();
      render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
      await pick(/^project/i, 'Site Alpha');
      await pick(/^work order/i, 'WO-1 · Slab');
      await pickItem('i1');
      await userEvent.type(screen.getByLabelText(/^quantity/i), '8');
      expect(screen.getByLabelText(/Why do you need more/)).toHaveValue('');
    };
    it('saves the draft without a reason and does not send it', async () => {
      await overPlan();
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      await waitFor(() => expect(h.saveDraft.mutateAsync).toHaveBeenCalledOnce());
      expect(h.saveDraft.mutateAsync.mock.calls[0][0].lines).toEqual([{ itemId: 'i1', quantity: 8, overPlanReason: null }]);
      expect(h.submit.mutateAsync).not.toHaveBeenCalled();
    });
    it('a draft held back by another line does not ask for the reason; sending still does', async () => {
      await overPlan();
      await userEvent.click(screen.getByRole('button', { name: 'Add item' }));
      await pickItem('i2', 1);
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(await screen.findByText('Enter a quantity above zero.')).toBeInTheDocument();
      expect(screen.queryByText(/Give a reason/)).not.toBeInTheDocument();
      expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
      await userEvent.type(screen.getAllByLabelText(/^quantity/i)[1], '1');
      await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
      expect(await screen.findAllByText(/Give a reason/)).not.toHaveLength(0);
      expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
    });
  });

  const sendTyped = async (typed: string, reason?: string) => {
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), typed);
    if (reason) await userEvent.type(await screen.findByLabelText(/Why do you need more/), reason);
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
  };
  it.each([['id-ID', '5,5', 5.5, undefined], ['en-US', '5.5', 5.5, undefined], ['id-ID', '1.000', 1000, 'Big pour'], ['en-US', '1,000.5', 1000.5, 'Big pour']])('%s: a quantity typed "%s" is saved as %s', async (numberLocale, typed, saved, reason) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await sendTyped(typed, reason);
    await waitFor(() => expect(h.saveDraft.mutateAsync).toHaveBeenCalledOnce());
    expect(h.saveDraft.mutateAsync.mock.calls[0][0].lines[0].quantity).toBe(saved);
  });
  it.each([['id-ID', '5.5'], ['en-US', '5,5']])('%s: a quantity typed in the other convention ("%s") is refused at the field and nothing is saved', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await sendTyped(typed);
    expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^quantity/i)).toBeInvalid();
  });
  it('a line within plan shows no reason field', async () => {
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '3');
    expect(screen.queryByLabelText(/Why do you need more/)).not.toBeInTheDocument();
  });

  it('a refused submit leaves the draft saved and still shows why on the edit screen', async () => {
    h.saveDraft.mutateAsync.mockResolvedValueOnce('r9');
    h.submit.mutateAsync.mockRejectedValueOnce(Object.assign(new Error('MRQ_CUTOFF: x'), { details: '{"time":"12:00","date":"2026-11-22"}' }));
    render(<MemoryRouter><ToastProvider><Routes>
      <Route path="/" element={<MaterialRequestNewPage />} />
      <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
    </Routes></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    expect(await screen.findByText(/closed at 12:00.*earliest date/)).toBeInTheDocument();
  });

  it('#2610 in Indonesian a quantity typed with a decimal comma is read as that fraction and sent with a dot', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    h.saveDraft.mutateAsync.mockClear();
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '2,5');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(h.saveDraft.mutateAsync.mock.calls[0][0].lines[0].quantity).toBe(2.5);
  });

  describe('#2613 the form says why before the server has to', () => {
    const fill = async (itemId: string, qty: string) => {
      render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
      await pick(/^project/i, 'Site Alpha');
      await pick(/^work order/i, 'WO-1 · Slab');
      await pickItem(itemId);
      await userEvent.type(screen.getByLabelText(/^quantity/i), qty);
    };
    it('a fraction for an item counted in whole units is refused with a reason', async () => {
      setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
      onTestFinished(() => resetActiveLocale());
      h.saveDraft.mutateAsync.mockClear();
      await fill('i2', '2,5');
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(await screen.findByText(/counted in whole units/)).toBeInTheDocument();
      expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
    });
    it('more than three decimals is refused with a reason', async () => {
      h.saveDraft.mutateAsync.mockClear();
      await fill('i1', '1.2345');
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(await screen.findByText(/at most three decimals/)).toBeInTheDocument();
      expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
    });
    it('the same item on two lines is refused with a reason', async () => {
      h.saveDraft.mutateAsync.mockClear();
      await fill('i1', '1');
      await userEvent.click(screen.getByRole('button', { name: 'Add item' }));
      await pickItem('i1', 1);
      await userEvent.type(screen.getAllByLabelText(/^quantity/i)[1], '1');
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(await screen.findByText(/already on another line/)).toBeInTheDocument();
      expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
    });
  });

  describe('#2608 the delivery location', () => {
    const single = [{ id: 'wh1', code: 'S1', name: 'Site one', kind: 'site', archived_at: null, project_id: 'p1' }];
    afterEach(() => {
      h.warehouses = single;
      h.warehouseQuery = { isPending: false, isError: false, refetch: vi.fn() };
    });
    const open = async () => {
      render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
      await pick(/^project/i, 'Site Alpha');
      await pick(/^work order/i, 'WO-1 · Slab');
      await pickItem('i1');
      await userEvent.type(screen.getByLabelText(/^quantity/i), '2');
    };
    it('one location is left for the server to pick: no question is asked', async () => {
      h.saveDraft.mutateAsync.mockClear();
      await open();
      expect(screen.queryByLabelText(/deliver to/i)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(h.saveDraft.mutateAsync.mock.calls[0][0].header.toWarehouseId).toBeNull();
    });
    it('a yard and a staging area: the requester must choose, and the choice is sent', async () => {
      h.saveDraft.mutateAsync.mockClear();
      h.warehouses = [{ id: 'y1', code: 'Y1', name: 'Yard', kind: 'yard', archived_at: null, project_id: 'p1' }, { id: 'g1', code: 'G1', name: 'Staging', kind: 'staging', archived_at: null, project_id: 'p1' }];
      await open();
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(await screen.findByText(/several locations/)).toBeInTheDocument();
      expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('combobox', { name: /deliver to/i }));
      await userEvent.click(await screen.findByRole('option', { name: /Staging/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(h.saveDraft.mutateAsync.mock.calls[0][0].header.toWarehouseId).toBe('g1');
    });

    it('does not send while warehouse destinations are still loading', async () => {
      h.warehouseQuery = { isPending: true, isError: false, refetch: vi.fn() };
      h.saveDraft.mutateAsync.mockClear();
      h.submit.mutateAsync.mockClear();
      await open();
      expect(screen.getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
      expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Loading the delivery locations…');
      expect(screen.getByRole('button', { name: 'Send for approval' })).toHaveAccessibleDescription('Loading the delivery locations…');
      expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
      expect(h.submit.mutateAsync).not.toHaveBeenCalled();
    });

    it('shows a warehouse load error and does not send without knowing the destinations', async () => {
      h.warehouseQuery = { isPending: false, isError: true, refetch: vi.fn() };
      h.saveDraft.mutateAsync.mockClear();
      h.submit.mutateAsync.mockClear();
      await open();
      expect(screen.getByText('Delivery locations could not be loaded.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
      expect(screen.getByTestId('form-bar-reason')).toHaveTextContent("Delivery locations didn't load. Retry above.");
      expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
      expect(h.submit.mutateAsync).not.toHaveBeenCalled();
    });

    it('does not send when the loaded project has no delivery location', async () => {
      h.warehouses = [];
      h.saveDraft.mutateAsync.mockClear();
      h.submit.mutateAsync.mockClear();
      await open();
      expect(screen.getByText(/no site, yard or staging location yet/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
      expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('This project has no delivery location yet.');
      expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
      expect(h.submit.mutateAsync).not.toHaveBeenCalled();
    });
  });

  describe('AC-MRQ-021 default needed-by is tomorrow in the organisation calendar', () => {
    afterEach(() => { vi.useRealTimers(); });
    const shown = () => (screen.getByLabelText(/needed by/i) as HTMLInputElement).value;

    it('23:30 UTC on the 20th is already the 21st in UTC+7, so the default is the 22nd (UTC would say the 21st)', () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T23:30:00Z') });
      h.tz = 'Asia/Jakarta';
      render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
      expect(shown()).toBe('22 Nov 2026');
    });

    it('23:30 UTC is still the 20th in UTC-8, so the default is the 21st', () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T23:30:00Z') });
      h.tz = 'America/Los_Angeles';
      render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
      expect(shown()).toBe('21 Nov 2026');
    });

    it('#3098 with the earliest day set to 3 the default is 3 days out; at 0 a request for today is allowed', () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T23:30:00Z') });
      h.tz = 'Asia/Jakarta';
      h.minLead = 3;
      const { unmount } = render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
      expect(shown()).toBe('24 Nov 2026');
      unmount();
      h.minLead = 0;
    });

    it('the saved draft carries the organisation-calendar date', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T23:30:00Z') });
      h.tz = 'Asia/Jakarta';
      h.saveDraft.mutateAsync.mockClear();
      render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
      await pick(/^project/i, 'Site Alpha');
      await pick(/^work order/i, 'WO-1 · Slab');
      await pickItem('i1');
      await userEvent.type(screen.getByLabelText(/^quantity/i), '2');
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(h.saveDraft.mutateAsync.mock.calls[0][0].header.neededBy).toBe('2026-11-22');
    });
  });
});

describe('a returned request opens with what was typed and why it came back (fix-waiting item 5)', () => {
  afterEach(() => { h.existing = null; h.query.sections = {}; vi.clearAllMocks(); });
  const returned = () => ({
    projectId: 'p1', workOrderId: 'w1', neededBy: '2026-11-25', note: null,
    lines: [{ id: 'l1', itemId: 'i1', quantity: 8, overPlanReason: 'Extra slab pour' }],
    events: [
      { id: 'e1', action: 'submitted', reason: null, createdAt: '2026-11-20T01:00:00Z' },
      { id: 'e2', action: 'returned', reason: 'Split the pour over two days', createdAt: '2026-11-20T03:00:00Z' },
    ],
  });
  it('never represents a saved section as unassigned when the choices are missing', () => {
    h.existing = { ...returned(), sectionId: 's-saved' };
    const edit = () => <MemoryRouter initialEntries={['/material-requests/r1/edit']}><ToastProvider><Routes>
      <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
    </Routes></ToastProvider></MemoryRouter>;
    h.query.sections = { isPending: true };
    const view = render(edit());
    expect(screen.getByLabelText('Section')).toHaveDisplayValue('Loading section…');
    h.query.sections = { data: [{ id: 's2', code: 'B', name: 'South' }] };
    view.rerender(edit());
    expect(screen.getByLabelText('Section')).toHaveDisplayValue('Saved section unavailable');
    expect(screen.getByLabelText('Section')).toHaveValue('s-saved');
    expect(screen.queryByText('s-saved')).toBeNull();
  });

  it('JOB-WAIT-5 shows the over-plan reason that was typed and the reason it was returned', async () => {
    h.existing = returned();
    render(<MemoryRouter initialEntries={['/material-requests/r1/edit']}><ToastProvider><Routes>
      <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
    </Routes></ToastProvider></MemoryRouter>);
    expect(await screen.findByDisplayValue('Extra slab pour')).toBeInTheDocument();
    expect(screen.getByTestId('mrq-returned-reason')).toHaveTextContent('Split the pour over two days');
  });
  it('#3797 saving an edited draft sends the line ids it opened, and another tab\'s save is told in words with the form kept', async () => {
    h.existing = { ...returned(), neededBy: '2099-11-25', lines: [{ id: 'l1', itemId: 'i1', quantity: 2, overPlanReason: null }] };
    h.saveDraft.mutateAsync.mockRejectedValueOnce(Object.assign(new Error('SAV_CHANGED: this request changed since it was opened'), { code: 'SAV02' }));
    render(<MemoryRouter initialEntries={['/material-requests/r1/edit']}><ToastProvider><Routes>
      <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
    </Routes></ToastProvider></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.saveDraft.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', openedLineIds: ['l1'] })));
    expect(await screen.findByText(/changed since you opened it/i)).toBeInTheDocument();
  });
  it('#3797 when the draft was saved but the send was refused, the next save holds the lines that were just saved', async () => {
    const draft = (lineId: string) => ({ ...returned(), neededBy: '2099-11-25', lines: [{ id: lineId, itemId: 'i1', quantity: 2, overPlanReason: null }] });
    h.existing = draft('l1');
    h.saveDraft.mutateAsync.mockImplementationOnce(async () => { h.existing = draft('l2'); return 'r1'; });
    let reread: () => void = () => {};
    h.rereadGate = new Promise((resolve) => { reread = resolve; });
    onTestFinished(() => { h.rereadGate = undefined; });
    h.submit.mutateAsync.mockRejectedValueOnce(Object.assign(new Error('MRQ_CUTOFF: x'), { details: '{"time":"12:00","date":"2026-11-22"}' }));
    render(<MemoryRouter initialEntries={['/material-requests/r1/edit']}><ToastProvider><Routes>
      <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
      <Route path="*" element={null} />
    </Routes></ToastProvider></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'Send for approval' }));
    expect(await screen.findByText(/closed at 12:00.*earliest date/)).toBeInTheDocument();
    // the reason shows while the saved draft is still being read, and no save can start until it is
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    reread();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(h.saveDraft.mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'r1', openedLineIds: ['l2'] })));
  });
  it('keeps a saved reason without marking it required when the request is within plan', async () => {
    h.existing = { ...returned(), lines: [{ id: 'l1', itemId: 'i1', quantity: 2, overPlanReason: 'Kept for later' }] };
    render(<MemoryRouter initialEntries={['/material-requests/r1/edit']}><ToastProvider><Routes>
      <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
    </Routes></ToastProvider></MemoryRouter>);
    expect(await screen.findByDisplayValue('Kept for later')).not.toBeRequired();
  });
  it('JOB-WAIT-5 keeps the typed reason visible while the plan figures are still unknown', async () => {
    h.existing = { ...returned(), lines: [{ id: 'l1', itemId: 'i9', quantity: 8, overPlanReason: 'Kept for later' }] };
    render(<MemoryRouter initialEntries={['/material-requests/r1/edit']}><ToastProvider><Routes>
      <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
    </Routes></ToastProvider></MemoryRouter>);
    expect(await screen.findByDisplayValue('Kept for later')).toBeInTheDocument();
  });
});

describe('E13 CF-FC-4 start at the new request', () => {
  it('starts once at the mount and sends no done there (the bound form surface sends it)', () => {
    resetJobTap();
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    expect(jobTap()).toEqual(['started:CF-FC-4']);
  });
});

describe('E07 shared FormBar on MaterialRequestNew', () => {
  afterEach(() => {
    h.existing = null;
    h.query = { projects: {}, units: {}, plans: {} };
    h.saveDraft.isPending = false;
    h.submit.isPending = false;
    vi.clearAllMocks();
  });

  it('shows the docked bar from the first paint with ghost Cancel, Save draft, disabled primary and step-by-step reason', async () => {
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    const bar = screen.getByTestId('form-bar');
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const draft = screen.getByRole('button', { name: 'Save draft' });
    const primary = screen.getByRole('button', { name: 'Send for approval' });
    expect(bar).toHaveAttribute('data-mobile-action-bar');
    expect(bar).toContainElement(cancel);
    expect(bar).toContainElement(draft);
    expect(bar).toContainElement(primary);
    expect(cancel.className).toContain('hover:bg-muted');
    expect(cancel).toHaveAttribute('type', 'button');
    expect(draft).toHaveAttribute('type', 'button');
    expect(primary).toHaveAttribute('type', 'submit');
    expect(cancel.compareDocumentPosition(draft) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(draft.compareDocumentPosition(primary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(primary).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose a project first.');
    expect(primary).toHaveAccessibleDescription('Choose a project first.');

    await pick(/^project/i, 'Site Alpha');
    expect(primary).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose a work order.');

    await pick(/^work order/i, 'WO-1 · Slab');
    expect(primary).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose an item on every line.');

    await pickItem('i1');
    expect(primary).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Enter a quantity on every line.');

    await userEvent.type(screen.getByLabelText(/^quantity/i), '3');
    expect(primary).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).toBeNull();
  });

  it('requires explicit approval intent after entering a quantity', async () => {
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '3');
    const send = screen.getByRole('button', { name: 'Send for approval' });
    expect(send).toBeEnabled();
    await userEvent.keyboard('{Enter}');
    expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
    expect(h.submit.mutateAsync).not.toHaveBeenCalled();
    send.focus();
    await userEvent.keyboard('{Enter}');
    expect(h.submit.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('keeps the primary enabled when only a field format is invalid and shows the error beside the field after pressing it', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i2');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '2,5');

    const primary = screen.getByRole('button', { name: 'Send for approval' });
    expect(primary).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).toBeNull();

    await userEvent.click(primary);
    expect(await screen.findByText(/counted in whole units/)).toBeInTheDocument();
    expect(h.saveDraft.mutateAsync).not.toHaveBeenCalled();
  });

  it('shows the spinner, disables Cancel, Save draft and primary, and hides the reason while saving', () => {
    h.submit.isPending = true;
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    expect(screen.getByTestId('button-spinner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
    expect(screen.queryByTestId('form-bar-reason')).toBeNull();
  });

  it('disables the primary with a reason when planned quantities fail to load', async () => {
    h.query.plans = { isError: true, data: undefined, refetch: vi.fn() };
    render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
    await pick(/^project/i, 'Site Alpha');
    await pick(/^work order/i, 'WO-1 · Slab');
    await pickItem('i1');
    await userEvent.type(screen.getByLabelText(/^quantity/i), '3');
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent("Planned quantities didn't load. Retry above.");
  });

  it('navigates straight back on Cancel when clean, and guards unsaved input before discarding', async () => {
    const clean = render(
      <MemoryRouter initialEntries={['/material-requests/new']}>
        <ToastProvider>
          <Routes>
            <Route path="/material-requests/new" element={<MaterialRequestNewPage />} />
            <Route path="/material-requests" element={<div data-testid="mrq-list">List</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('mrq-list')).toBeInTheDocument();
    clean.unmount();

    render(
      <MemoryRouter initialEntries={['/material-requests/new']}>
        <ToastProvider>
          <Routes>
            <Route path="/material-requests/new" element={<MaterialRequestNewPage />} />
            <Route path="/material-requests" element={<div data-testid="mrq-list">List</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
    await userEvent.type(screen.getByLabelText(/^note/i), 'Gate B');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByDisplayValue('Gate B')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByTestId('mrq-list')).toBeInTheDocument();
  });

  it('returns to the request detail page on Cancel when editing an unchanged draft', async () => {
    render(
      <MemoryRouter initialEntries={['/material-requests/r1/edit']}>
        <ToastProvider>
          <Routes>
            <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
            <Route path="/material-requests/:requestId" element={<div data-testid="mrq-detail">Detail</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('mrq-detail')).toBeInTheDocument();
  });

  it('an untouched draft with the stored quantity 2.5 shows "2,5" in Indonesian and is still clean: Cancel asks nothing', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => { resetActiveLocale(); h.existing = null; });
    h.existing = { projectId: 'p1', workOrderId: 'w1', neededBy: '2026-11-25', note: null, lines: [{ id: 'l1', itemId: 'i1', quantity: 2.5, overPlanReason: null }], events: [] };
    render(
      <MemoryRouter initialEntries={['/material-requests/r1/edit']}>
        <ToastProvider>
          <Routes>
            <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
            <Route path="/material-requests/:requestId" element={<div data-testid="mrq-detail">Detail</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByDisplayValue('2,5')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('mrq-detail')).toBeInTheDocument();
  });
});

describe('New material request in the create shell (#2447)', () => {
  const page = () => render(
    <MemoryRouter initialEntries={['/material-requests/new']}><ToastProvider><Routes>
      <Route path="/material-requests/new" element={<MaterialRequestNewPage />} />
      <Route path="/material-requests" element={<p data-testid="mrq-list">list</p>} />
    </Routes></ToastProvider></MemoryRouter>,
  );

  it('has one title above the panel, one phone back link and the bar at the window foot', () => {
    page();
    expectCreateShell('New material request', 'Back to Material requests');
  });

  it('the back link asks before it drops a dirty form, and leaves for the list', async () => {
    page();
    await userEvent.type(screen.getByLabelText(/^Note/), 'Gate 2');
    await userEvent.click(screen.getByRole('button', { name: 'Back to Material requests' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }));
    expect(screen.getByTestId('mrq-list')).toBeInTheDocument();
  });

  it('the top-bar parent link asks before it drops a dirty form', async () => {
    const toParent = vi.fn();
    renderTopBar('/material-requests/new', toParent);
    page();
    await userEvent.type(screen.getByLabelText(/^Note/), 'Gate 2');
    await userEvent.click(parentCrumb());
    const dialog = await screen.findByRole('alertdialog');
    expect(toParent).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(toParent).toHaveBeenCalledWith('/material-requests');
  });
});

describe('#3546 the request to edit is missing, still being read, or its read failed', () => {
  afterEach(() => { h.read = null; });
  const openEdit = (read: Record<string, unknown>) => {
    h.read = { data: undefined, isPending: false, isError: false, isFetching: false, refetch: vi.fn(), ...read };
    render(<MemoryRouter initialEntries={['/material-requests/r1/edit']}><ToastProvider><Routes>
      <Route path="/material-requests/:requestId/edit" element={<MaterialRequestNewPage />} />
    </Routes></ToastProvider></MemoryRouter>);
  };
  it('says a request does not exist, without a connection cause or a retry', () => {
    openEdit({ data: null });
    expect(screen.getByText('Request not found')).toBeInTheDocument();
    expect(screen.queryByText(/connection/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
  it('a failed read says the request could not be loaded and Retry reads it again', async () => {
    const refetch = vi.fn();
    openEdit({ isError: true, refetch });
    expect(screen.getByText('This request could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Request not found')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
  });
  it('a read that has not answered is loading, never missing', () => {
    openEdit({ isPending: true, isFetching: true });
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('Request not found')).not.toBeInTheDocument();
  });
});

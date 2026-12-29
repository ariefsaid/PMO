import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  th: { pct1: null, pct2: null } as { pct1: number | null; pct2: number | null },
  tz: 'Asia/Jakarta',
  src: 'none' as string,
  canPlan: true,
  orderPlan: { data: undefined, isPending: false, isError: false } as Record<string, unknown>, orderPlanReads: [] as unknown[],
  warehouses: [{ id: 'wh1', code: 'S1', name: 'Site one', kind: 'site', archived_at: null, project_id: 'p1' }] as unknown[],
  warehouseQuery: { isPending: false, isError: false, refetch: vi.fn() },
  saveDraft: { mutateAsync: vi.fn().mockResolvedValue('r1'), isPending: false },
  submit: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
}));
vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useMaterialRequest: (id?: string) => ({
    data: id ? { projectId: 'p1', workOrderId: 'w1', neededBy: '2026-11-25', note: null, lines: [{ id: 'l1', itemId: 'i1', quantity: 2, overPlanReason: null }] } : undefined,
    isPending: false, isError: false,
  }),
  useMaterialRequestMutations: () => ({ saveDraft: h.saveDraft, submit: h.submit }),
  useMaterialRequestMinLead: () => ({ data: (h as { minLead?: number }).minLead ?? 0 }),
  usePriorRequests: () => ({ data: undefined, isPending: false, isError: false }),
  useLinePlans: () => ({ data: [{ itemId: 'i1', planQty: 0, priorQty: 0, planSource: h.src }], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useUsageStandards', () => ({ useConsumablePlan: (id?: string) => { h.orderPlanReads.push(id); return h.orderPlan; } }));
vi.mock('@/src/hooks/useWorkOrderSectionMaterials', () => ({
  useLiveSections: () => ({ data: [], isPending: false, isError: false }),
  useSectionLinePlans: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: [{ id: 'p1', name: 'Site Alpha', short_name: null, code: null }], status: 'ready', onQueryChange: () => undefined, onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined }) }));
vi.mock('@/src/hooks/useProjectIdentities', () => ({
  useProjectIdentityById: (id?: string) => ({ data: id ? { id, name: 'Site Alpha', short_name: null, project_manager_id: 'pm1' } : undefined, isError: false, isFetching: false, refetch: () => undefined }),
  useProjectIdentitiesByIds: () => ({ data: { p1: { id: 'p1', name: 'Site Alpha', short_name: null, project_manager_id: 'pm1' } }, isError: false, isFetching: false, refetch: () => undefined }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [{ id: 'w1', title: 'Slab', wo_number: 'WO-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockItemSearch: (input: { search: string }) => {
    const rows = ([{ id: 'i1', code: 'CEM', name: 'Cement', description: null, unit_id: 'u1', archived_at: null }, { id: 'i2', code: 'BRK', name: 'Brick', description: null, unit_id: 'u2', archived_at: null }]).filter((r) => `${r.code} ${r.name} ${r.description ?? ''}`.toLowerCase().includes(input.search.toLowerCase()));
    return { data: { pages: [{ rows, total: rows.length }] }, isPending: false, isError: false, isFetching: false, isFetchingNextPage: false, hasNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
  },
  useStockItemsByIds: (ids: string[]) => ({ data: ([{ id: 'i1', code: 'CEM', name: 'Cement', description: null, unit_id: 'u1', archived_at: null }, { id: 'i2', code: 'BRK', name: 'Brick', description: null, unit_id: 'u2', archived_at: null }]).filter((r) => ids.includes(r.id)), isError: false, refetch: vi.fn() }),
  useStockWarehouses: () => ({ data: h.warehouses, ...h.warehouseQuery }),
  useStockUnits: () => ({ data: [{ id: 'u1', code: 'BAG', whole_only: false }, { id: 'u2', code: 'PCS', whole_only: true }] }),
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: h.tz }, isPending: false }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, entity: string) => entity === 'consumablePlan' && action === 'generate' && h.canPlan }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));

vi.mock('@/src/hooks/useUsageThresholds', () => ({ useUsageThresholds: () => ({ thresholds: h.th, reload: vi.fn() }) }));

import MaterialRequestNewPage from './MaterialRequestNew';
import en from '@/public/locales/en/materialRequests.json';
import id from '@/public/locales/id/materialRequests.json';

type Loc = { form: { noPlan: Record<string, string> }; refusal: Record<string, string>; detail: Record<string, string> };
const ITEM_NAME: Record<string, RegExp> = { i1: /^Cement/, i2: /^Brick/ };
const pickItem = async (id: string, nth = 0) => {
  await userEvent.click(screen.getAllByRole('combobox', { name: /^item/i })[nth]);
  await userEvent.click(await screen.findByRole('option', { name: ITEM_NAME[id] }));
};
const pick = async (label: RegExp, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
const fill = async () => {
  render(<MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>);
  await pick(/^project/i, 'Site Alpha');
  await pick(/^work order/i, 'WO-1 · Slab');
  await pickItem('i1');
  await userEvent.type(screen.getByLabelText(/^quantity/i), '3');
};

describe('#3098 a work order with no plan yet is not over plan', () => {
  it('an Engineer raising a request sees "No plan yet" and the way to plan, never "Over plan"', async () => {
    h.src = 'none'; h.canPlan = true;
    await fill();
    expect(await screen.findByTestId('mrq-no-plan')).toHaveTextContent('No plan yet');
    expect(screen.queryByText('Over plan')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Plan from the usage standard' })).toHaveAttribute('href', '/work-orders/w1');
    expect(screen.queryByText('Why do you need more than the plan?')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/why do you need this without a plan/i)).toBeRequired();
  });
  it('someone who may not plan is told to ask an Engineer, with no link', async () => {
    h.src = 'none'; h.canPlan = false;
    await fill();
    expect(await screen.findByTestId('mrq-no-plan')).toHaveTextContent('No plan yet');
    expect(screen.queryByRole('link', { name: 'Plan from the usage standard' })).not.toBeInTheDocument();
    expect(screen.getByTestId('mrq-no-plan-hint')).toHaveTextContent('Ask an Engineer');
  });
  it('a real plan that is passed still says over plan', async () => {
    h.src = 'standard'; h.canPlan = true;
    await fill();
    expect(await screen.findByText('Over plan')).toBeInTheDocument();
    expect(screen.queryByTestId('mrq-no-plan')).not.toBeInTheDocument();
  });
  it.each([['English', en, 'No plan yet', 'Plan from the usage standard'], ['Bahasa Indonesia', id, 'Belum ada rencana', 'Susun rencana dari standar pemakaian']])('%s text exists', (_n, loc, label, link) => {
    expect((loc as Loc).form.noPlan.label).toBe(label);
    expect((loc as Loc).form.noPlan.link).toBe(link);
    expect((loc as Loc).form.noPlan.ask).toBeTruthy();
    expect((loc as Loc).form.noPlan.reason).toBeTruthy();
    expect((loc as Loc).refusal.noPlanReason).toBeTruthy();
    expect((loc as Loc).detail.noPlanReason).toContain('{{reason}}');
  });
});

describe('#3853 a plan that waits for approval says so on the request form', () => {
  const orderPlan = (over: Record<string, unknown> = {}, approval: Record<string, unknown> = {}) => ({ data: {
    workOrderId: 'w1', workOrderStatus: 'Issued', generatedAt: '2026-11-20T01:00:00Z', outOfDate: false, noStandard: [], unplanned: [], lines: [{ itemId: 'i1' }],
    approval: { authorId: 'eng-1', authorIsPcm: false, approved: false, approvedBy: null, approvedAt: null, ...approval }, ...over }, isPending: false, isError: false });

  it('a Storekeeper reads who approves, can open the plan and still gives a reason', async () => {
    h.src = 'none'; h.canPlan = false; h.orderPlan = orderPlan();
    await fill();
    expect(await screen.findByTestId('mrq-plan-qty')).toHaveTextContent('Awaiting approval');
    expect(screen.getByTestId('mrq-no-plan-hint')).toHaveTextContent('A plan was made and waits for a Project Control Manager. Until it is approved, give a reason for this request.');
    expect(screen.getByRole('link', { name: 'View the plan' })).toHaveAttribute('href', '/work-orders/w1/material');
    expect(screen.queryByText(/Ask an Engineer/)).toBeNull();
    expect(screen.queryByText(/^No plan/)).toBeNull();
    expect(screen.getByLabelText(/why do you need this without a plan/i)).toBeRequired();
  });

  it("names the other approver for a Project Control Manager's own plan, and a planner keeps the way to plan", async () => {
    h.src = 'none'; h.canPlan = true; h.orderPlan = orderPlan({}, { authorIsPcm: true });
    await fill();
    expect(await screen.findByTestId('mrq-no-plan-hint')).toHaveTextContent(/waits for an Admin or this project.s Project Manager\./);
    expect(screen.getByRole('link', { name: 'Plan from the usage standard' })).toHaveAttribute('href', '/work-orders/w1');
  });

  it.each([
    ['there is no plan', orderPlan({ generatedAt: null, lines: [] }, { authorId: null })],
    ['the plan is out of date', orderPlan({ outOfDate: true })],
    ['the plan state is refused or fails', { data: undefined, isPending: false, isError: true }],
    ['the plan state is still loading', { data: undefined, isPending: true, isError: false }],
  ])('keeps the present hint when %s', async (_n, state) => {
    h.src = 'none'; h.canPlan = false; h.orderPlan = state;
    await fill();
    expect(await screen.findByTestId('mrq-no-plan')).toHaveTextContent('No plan yet');
    expect(screen.getByTestId('mrq-no-plan-hint')).toHaveTextContent('Ask an Engineer');
    expect(screen.queryByText('Awaiting approval')).toBeNull();
    expect(screen.queryByText(/could not be loaded|try again/i)).toBeNull();
  });

  it('reads the plan state only when a line has no usable plan', async () => {
    h.src = 'standard'; h.canPlan = false; h.orderPlan = orderPlan({}, { approved: true, approvedBy: 'pcm' }); h.orderPlanReads.length = 0;
    await fill();
    expect(await screen.findByTestId('mrq-plan-qty')).toBeInTheDocument();
    expect(h.orderPlanReads.filter(Boolean)).toEqual([]);
    expect(screen.queryByText('Awaiting approval')).toBeNull();
    expect(screen.queryByTestId('mrq-no-plan-hint')).toBeNull();
  });
});

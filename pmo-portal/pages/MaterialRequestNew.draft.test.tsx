// #3581: an unsaved NEW material request survives an interruption, and its device copy goes away when the request is saved,
// when the person starts over, and on sign-out. The mocks are the page test's own (MaterialRequestNew.test.tsx); only the
// signed-in session differs, because the device copy is scoped to organisation, user and sign-in.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  query: { projects: {}, units: {}, plans: {} } as Record<string, Record<string, unknown>>,
  tz: 'Asia/Jakarta',
  minLead: 0,
  existing: null as null | Record<string, unknown>,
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
  signInAt: '2026-12-16T10:00:00Z',
  noWorkOrders: false,
  authListener: null as null | ((event: string) => void),
}));
vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useMaterialRequest: (id?: string) => ({
    data: id ? (h.existing ?? { projectId: 'p1', workOrderId: 'w1', neededBy: '2026-11-25', note: null, lines: [{ id: 'l1', itemId: 'i1', quantity: 2, overPlanReason: null }], events: [] }) : undefined,
    isPending: false, isError: false,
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
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' }, session: { user: { id: 'me', last_sign_in_at: h.signInAt } } }) }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { auth: { onAuthStateChange: (cb: (event: string) => void) => { h.authListener = cb; return { data: { subscription: { unsubscribe: () => undefined } } }; } } } }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: h.noWorkOrders ? [] : [{ id: 'w1', title: 'Slab', wo_number: 'WO-1', status: 'Issued' }], isPending: false, isError: false, refetch: vi.fn() }) }));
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

const KEY = 'pmo:mrq:v1:new:org-1:me';
const form = () => <MemoryRouter><ToastProvider><MaterialRequestNewPage /></ToastProvider></MemoryRouter>;
const pick = async (label: RegExp, option: string | RegExp) => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
/** Fill the job up to the point a colleague interrupts: project, work order, item and quantity. */
const startRequest = async () => {
  await pick(/^project/i, 'Site Alpha');
  await pick(/^work order/i, /WO-1/);
  await pick(/^item/i, /^Cement/);
  await userEvent.type(screen.getByLabelText(/^quantity/i), '6');
  await userEvent.type(screen.getByLabelText(/^note/i), 'Lift pit');
};

describe('an unsaved new material request survives an interruption', () => {
  beforeEach(() => { localStorage.clear(); h.signInAt = '2026-12-16T10:00:00Z'; });
  afterEach(() => { cleanup(); vi.clearAllMocks(); localStorage.clear(); });

  it('restores project, work order, item, quantity and note after the person leaves and comes back, and says so', async () => {
    const first = render(form());
    await startRequest();
    first.unmount();
    render(form());
    expect(screen.getByTestId('mrq-restored')).toHaveTextContent(/unsaved request from .* is back/i);
    expect(screen.getByRole('combobox', { name: /^project/i })).toHaveTextContent('Site Alpha');
    expect(screen.getByRole('combobox', { name: /^item/i })).toHaveTextContent(/Cement/);
    expect(screen.getByLabelText(/^quantity/i)).toHaveValue('6');
    expect(screen.getByDisplayValue('Lift pit')).toBeInTheDocument();
  });

  it('removes the device copy once the request is sent, so the next new request starts empty', async () => {
    render(form());
    await startRequest();
    expect(localStorage.getItem(KEY)).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    await waitFor(() => expect(h.submit.mutateAsync).toHaveBeenCalled());
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('Start over empties the form and removes the copy', async () => {
    const first = render(form());
    await startRequest();
    first.unmount();
    render(form());
    await userEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.queryByTestId('mrq-restored')).toBeNull();
    expect(screen.getByLabelText(/^quantity/i)).toHaveValue('');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('a deliberate discard removes the copy, so the discarded request is not offered again (#3570)', async () => {
    render(form());
    await startRequest();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('a sign-out removes the copy, and a copy from an earlier sign-in is never offered', async () => {
    const first = render(form());
    await startRequest();
    first.unmount();
    expect(localStorage.getItem(KEY)).not.toBeNull();
    h.authListener?.('SIGNED_OUT');
    expect(localStorage.getItem(KEY)).toBeNull();

    // A copy left from an earlier sign-in (for example written before a reload, then the person signed out elsewhere) is dropped.
    const second = render(form());
    await startRequest();
    second.unmount();
    h.signInAt = '2026-12-17T08:00:00Z';
    render(form());
    expect(screen.queryByTestId('mrq-restored')).toBeNull();
    expect(screen.getByLabelText(/^quantity/i)).toHaveValue('');
  });
});

describe('the work order choice explains an empty project', () => {
  afterEach(() => { cleanup(); h.noWorkOrders = false; localStorage.clear(); });
  it('names why nothing is listed and the way forward, instead of a general prerequisite message', async () => {
    h.noWorkOrders = true;
    render(form());
    await pick(/^project/i, 'Site Alpha');
    await userEvent.click(screen.getByRole('combobox', { name: /^work order/i }));
    expect(await screen.findByText(/This project has no open work order\. Ask its project manager to issue one, or choose another project\./)).toBeInTheDocument();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  floats: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  projects: { data: [{ id: 'p1', name: 'Site Alpha', short_name: null, project_manager_id: 'u-pm' }] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  users: { data: undefined as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  positions: {} as Record<string, unknown>,
  establish: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock('@/src/hooks/useImprest', async () => {
  const { asPagedQuery } = await import('@/src/test/pagedQueryMock');
  return {
    useImprestFloatPages: () => asPagedQuery(h.floats),
    // #2106: the page reads every row's position from ONE batched request, so the mock hands back the whole map.
    useImprestPositions: () => ({ byId: new Map(Object.entries(h.positions).filter(([, row]) => row !== undefined)), isPending: false, isError: false }),
    useEstablishFloat: () => h.establish,
  };
});
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => h.projects }));
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => h.users }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }) }));
let realRole: Role = 'Finance';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: realRole }) }));

import ImprestFloatsPage from './ImprestFloats';

const pos = (over: Record<string, unknown> = {}) => ({
  float_id: 'f1', float_amount: 5000000, cash_book: 1200000, advances_out: 300000, receipts_waiting: 3500000,
  replenishment_in_flight: 0, gap: 0, funded_total: 5000000, last_count_at: null, last_count_variance: null, month: '2026-11-01', plan_lines: [], ...over,
});
const float = (id: string, projectName: string, custodian: string) => ({
  id, project_id: 'p1', custodian_id: 'u-fin', currency: 'IDR', float_amount: 5000000, archived_at: null,
  project: { name: projectName }, custodian: { full_name: custodian },
});
const renderTree = () => (
  <MemoryRouter initialEntries={['/imprest']}>
    <ToastProvider>
      <Routes>
        <Route path="/imprest" element={<ImprestFloatsPage />} />
        <Route path="/imprest/:floatId" element={<p>float record</p>} />
      </Routes>
    </ToastProvider>
  </MemoryRouter>
);
const renderPage = () => render(renderTree());
// The list opens grouped by project (the block's Group control); a row is found ungrouped, as one row per float.
const ungroup = () => userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'none');

const users = [
  { id: 'u-pm', full_name: 'Pia Manager', role: 'Project Manager' },
  { id: 'u-fin', full_name: 'Finn Finance', role: 'Finance' },
  { id: 'u-eng', full_name: 'Eli Engineer', role: 'Engineer' },
];

beforeEach(() => {
  realRole = 'Finance';
  h.floats = { data: { rows: [float('f1', 'Site Alpha', 'Finn Finance'), float('f2', 'Site Beta', 'Pia Manager')], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
  h.projects = { data: [{ id: 'p1', name: 'Site Alpha', short_name: null, project_manager_id: 'u-pm' }], isPending: false, isError: false, refetch: vi.fn() };
  h.users = { data: users, isPending: false, isError: false, refetch: vi.fn() };
  h.positions = { f1: pos(), f2: pos({ float_id: 'f2', cash_book: 950000, gap: 250000 }) };
  h.establish.mutateAsync.mockReset();
  h.establish.mutateAsync.mockResolvedValue('f9');
  h.establish.isPending = false;
});

describe('Imprest float list floor', () => {
  it('floor: empty-state Set up site cash opens the form and navigates to the new float', async () => {
    h.floats = { ...h.floats, data: { rows: [], truncated: false } };
    renderPage();
    const establishButtons = screen.getAllByRole('button', { name: 'Set up site cash' });
    await userEvent.click(establishButtons[1]);
    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('combobox', { name: /Project/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Site Alpha/ }));
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Custodian/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Finn Finance/ }));
    await userEvent.type(within(dialog).getByLabelText(/^Limit/), '5000000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set up site cash' }));

    await waitFor(() => expect(h.establish.mutateAsync).toHaveBeenCalledWith({ projectId: 'p1', custodianId: 'u-fin', amount: 5000000 }));
    expect(await screen.findByText('float record')).toBeInTheDocument();
  });

  it('floor: activating a float row opens that float record', async () => {
    renderPage();
    await ungroup();

    await userEvent.click(screen.getByRole('row', { name: /Site Alpha/ }));

    expect(await screen.findByText('float record')).toBeInTheDocument();
  });

  it('floor: list Retry refetches floats and renders recovered rows', async () => {
    const retry = vi.fn(() => {
      h.floats = { data: { rows: [float('f1', 'Site Alpha', 'Finn Finance')], truncated: false }, isPending: false, isError: false, refetch: retry };
    });
    h.floats = { data: undefined, isPending: false, isError: true, refetch: retry };
    const view = renderPage();
    await ungroup();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(retry).toHaveBeenCalledTimes(1);
    view.rerender(renderTree());
    expect(await screen.findByRole('row', { name: /Site Alpha/ })).toBeInTheDocument();
  });

  it('floor: custodian Retry refetches and offers the eligible candidates', async () => {
    const retry = vi.fn(() => {
      h.users = { data: users, isPending: false, isError: false, refetch: retry };
    });
    h.users = { data: undefined, isPending: false, isError: true, refetch: retry };
    const view = renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Set up site cash' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Project/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Site Alpha/ }));
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Custodian/ }));

    // Two Retry buttons read the same custodian list: the filter bar's, and the open custodian list's own, next to its empty list.
    const popup = (await screen.findByRole('combobox', { name: /^Search/ })).closest('[aria-labelledby]') as HTMLElement;
    await userEvent.click(await within(popup).findByRole('button', { name: 'Retry' }));

    expect(retry).toHaveBeenCalledTimes(1);
    view.rerender(renderTree());
    expect(await screen.findByRole('option', { name: /Finn Finance/ })).toBeInTheDocument();
  });

  it('floor: Set up site cash stays disabled until all required fields are complete', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Set up site cash' }));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Set up site cash' });
    expect(submit).toBeDisabled();

    await userEvent.click(within(dialog).getByRole('combobox', { name: /Project/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Site Alpha/ }));
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Custodian/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Finn Finance/ }));
    await userEvent.type(within(dialog).getByLabelText(/^Limit/), '5000000');

    expect(submit).toBeEnabled();
  });
});

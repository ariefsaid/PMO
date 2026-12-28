import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { addBuilderFilter } from './__tests__/projectFilterBuilder.helpers';

const h = vi.hoisted(() => ({
  floats: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  projects: { data: [{ id: 'p1', name: 'Site Alpha', short_name: null, project_manager_id: 'u-pm' }] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  users: { data: [
    { id: 'u-pm', full_name: 'Pia Manager', role: 'Project Manager' },
    { id: 'u-fin', full_name: 'Finn Finance', role: 'Finance' },
    { id: 'u-eng', full_name: 'Eli Engineer', role: 'Engineer' },
  ] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  positions: {} as Record<string, unknown>,
  filtersSeen: [] as unknown[],
  establish: { mutateAsync: vi.fn(), isPending: false },
  org: { current: { data: { currency: 'IDR', timezone: 'UTC' } as { currency: string; timezone: string } | undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() } },
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => h.org.current }));

vi.mock('@/src/hooks/useImprest', async () => {
  const { asPagedQuery } = await import('@/src/test/pagedQueryMock');
  return {
    useImprestFloatPages: (_page?: number, filters?: unknown) => {
      h.filtersSeen.push(filters);
      return asPagedQuery(h.floats);
    },
    // #2106: the page reads every row's position from ONE batched request, so the mock hands back the whole map.
    useImprestPositions: () => ({ byId: new Map(Object.entries(h.positions).filter(([, row]) => row !== undefined)), isPending: false, isError: false }),
    useEstablishFloat: () => h.establish,
  };
});
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => h.projects }));
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => h.users }));
let realRole: Role = 'Finance';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: realRole }) }));

import ImprestFloatsPage from './ImprestFloats';

const pos = (over: Record<string, unknown> = {}) => ({
  float_id: 'f1', float_amount: 5000000, cash_book: 1200000, advances_out: 300000, receipts_waiting: 3500000,
  replenishment_in_flight: 0, gap: 0, funded_total: 5000000, last_count_at: null, last_count_variance: null, month: '2026-11-01', plan_lines: [], ...over,
});
const float = (id: string, project: string, custodian: string) => ({
  id, project_id: 'p1', custodian_id: 'u-fin', currency: 'IDR', float_amount: 5000000, archived_at: null,
  project: { name: project }, custodian: { full_name: custodian },
});
const floatRow = (project: string) => within(
  screen.getByRole('link', { name: `Open ${project}` }).closest('tr') as HTMLElement,
);
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}
const renderPage = () => render(<MemoryRouter initialEntries={['/imprest']}><LocationProbe /><ToastProvider><ImprestFloatsPage /></ToastProvider></MemoryRouter>);

describe('/imprest list (AC-IMP-082)', () => {
  beforeEach(() => {
    realRole = 'Finance';
    h.floats = { data: { rows: [float('f1', 'Site Alpha', 'Finn Finance'), float('f2', 'Site Beta', 'Pia Manager')], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
    h.projects = { data: [{ id: 'p1', name: 'Site Alpha', short_name: null, project_manager_id: 'u-pm' }], isPending: false, isError: false, refetch: vi.fn() };
    h.users = { data: [
      { id: 'u-pm', full_name: 'Pia Manager', role: 'Project Manager' },
      { id: 'u-fin', full_name: 'Finn Finance', role: 'Finance' },
      { id: 'u-eng', full_name: 'Eli Engineer', role: 'Engineer' },
    ], isPending: false, isError: false, refetch: vi.fn() };
    h.positions = { f1: pos(), f2: pos({ float_id: 'f2', cash_book: 950000, gap: 250000 }) };
    h.filtersSeen = [];
    h.org.current = { data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() };
  });

  it('typing three letters in the search box sends one read for the whole word, not one per letter', async () => {
    const user = userEvent.setup();
    renderPage();
    h.filtersSeen = [];
    await user.type(screen.getByRole('searchbox'), 'abc');
    await waitFor(() => expect(h.filtersSeen.at(-1)).toMatchObject({ search: 'abc' }));
    const searched = h.filtersSeen.map((f) => (f as { search?: string }).search).filter(Boolean);
    expect([...new Set(searched)]).toEqual(['abc']);
  });

  it('AC-IMP-082 a Finance member filters site cash by project through the shared list filter', async () => {
    const user = userEvent.setup();
    renderPage();

    await addBuilderFilter(user, 'Project', { value: 'Site Alpha' });

    expect(screen.getByTestId('location')).toHaveTextContent('/imprest?project=p1');
    expect(h.filtersSeen.at(-1)).toMatchObject({ projectId: 'p1' });
  });

  it('AC-3287 a Finance member filters site cash by custodian through the shared list filter', async () => {
    const user = userEvent.setup();
    renderPage();

    await addBuilderFilter(user, 'Custodian', { value: 'Pia Manager' });

    expect(screen.getByTestId('location')).toHaveTextContent('/imprest?custodian=u-pm');
    expect(h.filtersSeen.at(-1)).toMatchObject({ custodianId: 'u-pm' });
  });

  it('AC-IMP-082 the list shows each float\'s position', () => {
    renderPage();
    const row = floatRow('Site Alpha');
    expect(row.getByText('Finn Finance')).toBeInTheDocument();
    expect(row.getByText(/1,200,000/)).toBeInTheDocument(); // cash
    expect(row.getByText(/300,000/)).toBeInTheDocument(); // advances out
    expect(row.getByText(/3,500,000/)).toBeInTheDocument(); // receipts waiting
    expect(floatRow('Site Beta').getByRole('link', { name: 'Open Site Beta' })).toBeInTheDocument();
  });

  it('AC-2077 opens a float record from its native row link in the current tab', async () => {
    renderPage();
    const link = screen.getByRole('link', { name: 'Open Site Alpha' });
    expect(link).toHaveAttribute('href', '/imprest/f1');
    await userEvent.click(link);
    expect(screen.getByTestId('location')).toHaveTextContent('/imprest/f1');
  });

  it('AC-IMP-082 a non-zero gap is flagged in text', () => {
    renderPage();
    expect(floatRow('Site Beta').getByText('Books do not balance')).toBeInTheDocument();
    expect(floatRow('Site Alpha').queryByText('Books do not balance')).toBeNull();
  });

  it('AC-IMP-003 a float not yet funded reads Not yet funded, never a red Books do not balance', () => {
    h.positions = { f1: pos({ cash_book: 0, advances_out: 0, receipts_waiting: 0, gap: 5000000, funded_total: 0 }), f2: pos({ float_id: 'f2' }) };
    renderPage();
    const row = floatRow('Site Alpha');
    expect(row.getByText('Not funded yet')).toBeInTheDocument();
    expect(row.queryByText('Books do not balance')).toBeNull();
  });

  it('FR-IMP-070 a count variance is flagged on the row, a matched count is not', () => {
    h.positions = { f1: pos({ last_count_at: '2026-10-30T00:00:00Z', last_count_variance: -5000 }), f2: pos({ float_id: 'f2', last_count_at: '2026-10-30T00:00:00Z', last_count_variance: 0 }) };
    renderPage();
    expect(floatRow('Site Alpha').getByText('Count differs')).toBeInTheDocument();
    expect(floatRow('Site Beta').queryByText('Count differs')).toBeNull();
    expect(floatRow('Site Beta').getByText('Matched')).toBeInTheDocument();
  });

  it('AC-IMP-082 a failed read shows the error state, never a zero', () => {
    h.floats = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderPage();
    expect(screen.getByText('Site cash could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText(/^0$/)).toBeNull();
  });

  it('AC-IMP-082 a truncated list says so (#843: x of y and the next page)', () => {
    h.floats = { ...h.floats, data: { rows: [float('f1', 'Site Alpha', 'Finn Finance')], truncated: true }, total: 201 } as typeof h.floats;
    renderPage();
    expect(screen.getByText('Showing 1 to 1 of 201')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeInTheDocument();
    expect(screen.queryByText(/Showing the latest/)).not.toBeInTheDocument();
  });

  it('AC-IMP-082 a failed position read shows no zero cell for that row', () => {
    h.positions = { f1: undefined };
    renderPage();
    expect(floatRow('Site Alpha').queryByText(/Rp\s?0|^0$/)).toBeNull();
  });

  it('AC-IMP-082 only Admin or Finance may establish a float', () => {
    renderPage();
    expect(screen.getByRole('button', { name: 'Set up site cash' })).toBeInTheDocument();
  });
  it('AC-IMP-082 a Project Manager sees no Set up site cash button', () => {
    realRole = 'Project Manager';
    renderPage();
    expect(screen.queryByRole('button', { name: 'Set up site cash' })).toBeNull();
  });

  it('AC-IMP-082 the custodian picker offers only Finance members and the chosen project\'s manager, and establishing sends the ids', async () => {
    const user = userEvent.setup();
    h.establish.mutateAsync.mockResolvedValue('f9');
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Set up site cash' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('combobox', { name: /Project/ }));
    await user.click(await screen.findByRole('option', { name: /Site Alpha/ }));
    await user.click(within(dialog).getByRole('combobox', { name: /Custodian/ }));
    expect(await screen.findByRole('option', { name: /Pia Manager/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Finn Finance/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Eli Engineer/ })).toBeNull();
    await user.click(screen.getByRole('option', { name: /Finn Finance/ }));
    expect(within(dialog).getByLabelText(/^Limit/).parentElement).toHaveTextContent('IDR');
    await user.type(within(dialog).getByLabelText(/^Limit/), '5000000');
    await user.click(within(dialog).getByRole('button', { name: 'Set up site cash' }));
    await waitFor(() => expect(h.establish.mutateAsync).toHaveBeenCalledWith({ projectId: 'p1', custodianId: 'u-fin', amount: 5000000 }));
  });

  it('shows no guessed currency on the limit while the organisation currency loads, and keeps the field usable', async () => {
    const user = userEvent.setup();
    h.org.current = { data: undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() };
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Set up site cash' }));
    const dialog = await screen.findByRole('dialog');
    const limit = within(dialog).getByLabelText(/^Limit/);
    expect(limit.parentElement).not.toHaveTextContent('USD');
    expect(limit.parentElement).toHaveTextContent('');
    expect(limit).toBeEnabled();
    await user.type(limit, '5000000');
    expect(limit).toHaveValue('5000000');
  });

  it('#3404 does not offer a Finance person who has left as custodian', async () => {
    const saved = h.users.data;
    h.users.data = [...saved as Array<Record<string, unknown>>, { id: 'u-gone', full_name: 'Gone Gina', role: 'Finance', status: 'disabled' }];
    try {
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByRole('button', { name: 'Set up site cash' }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('combobox', { name: /Project/ }));
      await user.click(await screen.findByRole('option', { name: /Site Alpha/ }));
      await user.click(within(dialog).getByRole('combobox', { name: /Custodian/ }));
      expect(await screen.findByRole('option', { name: /Finn Finance/ })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /Gone Gina/ })).toBeNull();
    } finally { h.users.data = saved; }
  });

  it('JOB-PU20 a refusal for the missing site cash limit names where an Admin sets it', async () => {    const user = userEvent.setup();
    h.establish.mutateAsync.mockRejectedValue(Object.assign(new Error("set the org's procurement limit before establishing a site float"), { code: 'P0001' }));
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Set up site cash' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('combobox', { name: /Project/ }));
    await user.click(await screen.findByRole('option', { name: /Site Alpha/ }));
    await user.click(within(dialog).getByRole('combobox', { name: /Custodian/ }));
    await user.click(await screen.findByRole('option', { name: /Finn Finance/ }));
    await user.type(within(dialog).getByLabelText(/^Limit/), '5000000');
    await user.click(within(dialog).getByRole('button', { name: 'Set up site cash' }));
    expect(await within(dialog).findByText(/Administration, Spend approvals, Purchase rules/)).toBeInTheDocument();
    expect(within(dialog).getByText(/An Admin sets it/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/procurement limit/)).toBeNull();
  });

  it('explains the project prerequisite and how to make a custodian eligible', async () => {
    const user = userEvent.setup();
    h.projects = { data: [{ id: 'p1', name: 'Site Alpha', short_name: null, project_manager_id: null }], isPending: false, isError: false, refetch: vi.fn() };
    h.users = { data: [{ id: 'u-eng', full_name: 'Eli Engineer', role: 'Engineer' }], isPending: false, isError: false, refetch: vi.fn() };
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Set up site cash' }));
    const custodian = screen.getByRole('combobox', { name: /Custodian/ });
    expect(custodian).toBeDisabled();
    expect(screen.getByText('Choose a project to see eligible custodians.')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: /Project/ }));
    await user.click(await screen.findByRole('option', { name: /Site Alpha/ }));
    await user.click(custodian);
    expect(await screen.findByText('No eligible custodians: add a Finance user or assign a project manager.')).toBeInTheDocument();
  });
});

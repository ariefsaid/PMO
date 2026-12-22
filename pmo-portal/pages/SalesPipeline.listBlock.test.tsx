import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import { renderWithQueryClient } from '@/test/renderWithQueryClient';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

/**
 * #3286 role-job test — Sales pipeline, job role Project Manager.
 *
 * The person signs in as their own job role (the REAL role policy decides, not a mocked permission) and does
 * the job: find a deal, narrow to the deals waiting on them, export what they see. The list block (#3278)
 * must keep all three working on this page; the floor they replace is
 * `docs/plans/2026-12-01-3286-floor.md` §1.
 */

const h = vi.hoisted(() => ({
  exportXlsx: vi.fn(async () => undefined),
  wonEnabled: undefined as boolean | undefined,
  lostEnabled: undefined as boolean | undefined,
}));

vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'u-pm', org_id: 'org-1', built_in_role: 'project_manager' },
    role: 'Project Manager',
  }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

const stages = [
  { status: 'Tender Submitted', count: 2, total_value: 2_000_000, win_probability: 0.5, weighted_value: 1_000_000 },
  { status: 'Negotiation', count: 1, total_value: 400_000, win_probability: 0.75, weighted_value: 300_000 },
];
const projects = [
  {
    id: 'p1', name: 'Northwind ERP Rollout', short_name: null, client_name: 'Northwind', pmo_project_number: 'PMO-26-7712',
    code: 'CLIENT-82', status: 'Tender Submitted', contract_value: 1_200_000, currency: 'USD', go_probability: 0.5,
    win_probability: 0.25, last_update: '2026-11-02', stage_started_at: '2026-11-01',
  },
  {
    id: 'p2', name: 'Regional Services', short_name: null, client_name: 'Garuda', status: 'Tender Submitted',
    contract_value: 800_000, currency: 'USD', win_probability: 0.25, last_update: '2026-11-10', stage_started_at: '2026-11-08',
  },
  {
    id: 'p3', name: 'Depot upgrade', short_name: null, client_name: 'Garuda', status: 'Negotiation',
    contract_value: 400_000, currency: 'USD', win_probability: 0.75, last_update: '2026-10-01', stage_started_at: '2026-09-20',
  },
];

vi.mock('@/src/hooks/useDashboard', () => ({
  useSalesPipeline: () => ({ data: { stages, projects }, isPending: false, isError: false, refetch: vi.fn() }),
  useLostDeals: (enabled?: boolean) => { h.lostEnabled = enabled; return { data: enabled === false ? undefined : [], isPending: enabled === false, isError: false }; },
  useWonDeals: (enabled?: boolean) => { h.wonEnabled = enabled; return { data: enabled === false ? undefined : [], isPending: enabled === false, isError: false }; },
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectMutations: () => ({ create: { mutateAsync: vi.fn(), isPending: false } }),
  useClientCompanies: () => ({ data: [] }),
  useProjectManagers: () => ({ data: [] }),
}));

import SalesPipeline from './SalesPipeline';

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const mount = (entry = '/sales?view=table') => renderWithQueryClient(
  <MemoryRouter initialEntries={[entry]}>
    <LocationProbe />
    <SalesPipeline />
  </MemoryRouter>,
);

const inTable = async () => within(await screen.findByRole('table'));

const url = () => screen.getByTestId('location-probe').getAttribute('data-search') ?? '';

beforeEach(() => {
  h.exportXlsx.mockClear();
  h.wonEnabled = undefined; h.lostEnabled = undefined;
});

it('shows open pipeline rows before starting the Won and Lost reads', async () => {
  const tree = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}><MemoryRouter initialEntries={['/sales?view=table']}><SalesPipeline /></MemoryRouter></AfterFirstDataContext.Provider>;
  const view = renderWithQueryClient(tree(false));
  expect((await screen.findAllByText('Northwind ERP Rollout')).length).toBeGreaterThan(0);
  expect(h.wonEnabled).toBe(false);
  expect(h.lostEnabled).toBe(false);
  // No count is claimed yet, but the line keeps its height so the header does not grow when the reads land.
  expect(screen.getByTestId('list-page-count').textContent?.trim()).toBe('');
  view.rerender(tree(true));
  expect(h.wonEnabled).toBe(true);
  expect(h.lostEnabled).toBe(true);
});

it('starts the requested Won scope even before secondary reads', () => {
  renderWithQueryClient(<AfterFirstDataContext.Provider value={false}><MemoryRouter initialEntries={['/sales?view=table&scope=Won']}><SalesPipeline /></MemoryRouter></AfterFirstDataContext.Provider>);
  expect(h.wonEnabled).toBe(true);
  expect(h.lostEnabled).toBe(false);
});

describe('a Project Manager runs the sales pipeline list', () => {
  it('heads the dashboard page above the list card, which holds the table', async () => {
    mount();
    const table = await screen.findByRole('table');
    // The sales pipeline uses the shared list frame (E09-REQ-23): its title and figures sit in the same card as the list.
    expect(screen.getByTestId('list-page-header').closest('[data-slot="card"]')).not.toBeNull();
    expect(screen.getByTestId('list-page-header')).toHaveTextContent('Sales Pipeline');
    expect(within(screen.getByTestId('list-page-toolbar')).getByTestId('list-page-count')).toHaveTextContent('3 projects');
    expect(within(screen.getByTestId('list-page-header')).queryByTestId('list-page-count')).not.toBeInTheDocument();
    expect(table.closest('[data-slot="card"]')).not.toBeNull();
  });
  it('finds a deal by what they know about it, and narrows the list to the deals waiting on them', async () => {
    mount();
    const table = await inTable();
    expect(await table.findByText('Northwind ERP Rollout')).toBeInTheDocument();
    expect(table.getByText('Regional Services')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search projects'), 'northwind');
    await waitFor(() => expect(table.queryByText('Regional Services')).not.toBeInTheDocument());
    expect(table.getByText('Northwind ERP Rollout')).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText('Search projects'));
    await userEvent.click(screen.getByRole('tab', { name: 'Needs attention' }));
    await waitFor(() => expect(url()).toContain('scope=Needs+attention'));
  });

  it('groups deals and opens the chosen record', async () => {
    mount('/sales?view=table&scope=Open');
    await (await inTable()).findByText('Northwind ERP Rollout');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /group by/i }), 'stage');
    expect((await inTable()).getByRole('button', { name: /Tender Submitted/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open Northwind ERP Rollout' }));
    await waitFor(() => expect(url()).toContain('open=p1'));
  });

  it('exports the deals on screen from the list’s own export control', async () => {
    mount('/sales?view=table&scope=Open');
    await (await inTable()).findByText('Northwind ERP Rollout');
    // The block keeps ONE Export & import menu in the header.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [rows, , entity] = h.exportXlsx.mock.calls[0] as unknown as [Array<{ id: string }>, unknown, string];
    expect(entity).toBe('Pipeline');
    expect(rows.map((row) => row.id)).toEqual(['p1', 'p2', 'p3']);
  });
});

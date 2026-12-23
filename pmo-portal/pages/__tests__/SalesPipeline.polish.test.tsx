import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { addBuilderFilter, builderChips, removeBuilderFilter } from '@/pages/__tests__/projectFilterBuilder.helpers';
import { screen, waitFor, within } from '@testing-library/react';
// Harness: the board now mounts DraggableSalesBoard (useQueryClient), so the page renders under a QueryClientProvider (#1637).
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import SalesPipeline from '../SalesPipeline';

const { state } = vi.hoisted(() => ({ state: { data: { stages: [{ status: 'Leads', count: 2, total_value: 750000, win_probability: 0.1, weighted_value: 75000 }], projects: [
  { id: 'p1', name: 'Harbor Renewal — Eastern Terminal Opportunity', status: 'Leads', pmo_project_number: 'PMO-001', currency: 'USD', contract_value: 500000, win_probability: 0.1, service_line: 'Engineering', sector: 'Energy', location: 'Java' },
  { id: 'p2', name: 'Harbor Renewal — Western Terminal Opportunity', status: 'Leads', pmo_project_number: 'PMO-002', currency: 'USD', contract_value: 250000, win_probability: 0.1, service_line: 'Advisory', sector: 'Transport', location: 'Bali' },
] }, isPending: false, isError: false, refetch: vi.fn() } }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => state, useLostDeals: () => ({ data: [] }), useWonDeals: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectMutations: () => ({ create: {} }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ role: 'Project Manager', currentUser: { id: 'pm' } }) }));
function Probe() { const location = useLocation(); return <output data-testid="url">{location.search}</output>; }
function page(path = '/sales?view=kanban') {
  return render(<ImpersonationProvider realRole="Project Manager"><MemoryRouter initialEntries={[path]}><Probe /><ToastProvider><SalesPipeline /></ToastProvider></MemoryRouter></ImpersonationProvider>);
}
beforeEach(() => {
  sessionStorage.clear(); state.isPending = false; state.isError = false;
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: true, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});

it('shows the pipeline figures and filters the sales table from Needs attention', async () => {
  page('/sales?view=table');

  expect(screen.getByRole('region', { name: 'Pipeline summary' })).toBeInTheDocument();
  // The Won and Lost links sit on the pipeline summary's title line, not in the attention card.
  const attention = within(screen.getByRole('region', { name: 'Pipeline summary' }));
  const deal = state.data.projects[0].name;

  expect(screen.getByText('Weighted forecast')).toBeInTheDocument();
  expect(screen.getByText('Open value')).toBeInTheDocument();
  expect(screen.getByText(deal)).toBeInTheDocument();
  expect(attention.getByRole('button', { name: 'Lost 0 all time' })).toBeInTheDocument();
  expect(attention.getByRole('button', { name: 'Lost 0 all time' })).toHaveClass('whitespace-nowrap');
  expect(attention.getByRole('button', { name: 'Won 0 all time' }).parentElement).toHaveClass('flex-wrap');

  await userEvent.click(attention.getByRole('button', { name: 'Won 0 all time' }));
  expect(screen.queryByText(deal)).not.toBeInTheDocument();
});

it.each(['kanban', 'table'])('UIP-004 Pipeline %s starts with no active filter chips, narrows the real rows and clears without changing search/view', async (view) => {
  page(`/sales?view=${view}&q=Harbor`);
  const user = userEvent.setup();
  expect(screen.getByRole('toolbar', { name: /active filters/i })).toBeEmptyDOMElement();
  await addBuilderFilter(user, 'Service line', { value: 'Engineering' });
  expect(screen.getByText(state.data.projects[0].name)).toBeVisible();
  expect(screen.queryByText(state.data.projects[1].name)).not.toBeInTheDocument();
  expect(builderChips().getByText('Engineering')).toBeVisible();
  await removeBuilderFilter(user, 'Service line');
  expect(screen.getByText(state.data.projects[1].name)).toBeVisible();
  expect(screen.getByTestId('url')).toHaveTextContent(`view=${view}`);
  expect(screen.getByTestId('url')).toHaveTextContent('q=Harbor');
});

it('UIP-004 URL-owned classification stays visible as chips on arrival and zero-match recovery retains existing clear behavior', async () => {
  page('/sales?view=kanban&serviceLine=Engineering&location=Bali');
  expect(builderChips().getByText('Engineering')).toBeVisible();
  expect(builderChips().getByText('Bali')).toBeVisible();
  expect(screen.getByText('No projects match these classifications')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
  await waitFor(() => expect(screen.getByText(state.data.projects[0].name)).toBeVisible());
});

it.each(['kanban', 'table'])('UIP-004 phone %s keeps a single search/core scope, one presentation, and filters classification in flow', async (view) => {
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  page(`/sales?view=${view}`);
  const user = userEvent.setup();
  expect(screen.getAllByRole('searchbox', { name: 'Search projects' })).toHaveLength(1);
  // SUB-H: the phone has one presentation (the stage list), so a stored/URL `table` view is not
  // honoured and no Board/Table switcher or Export is offered; the core scope control stays.
  expect(screen.queryByRole('tablist', { name: 'Pipeline view' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
  // On a phone the scope views are one select in the toolbar.
  expect(screen.getAllByRole('combobox', { name: 'Project scope' })).toHaveLength(1);
  const stageList = screen.getByTestId('sales-phone-stage-list');
  expect(stageList).toBeInTheDocument();
  expect(stageList.firstElementChild).toBeInTheDocument();
  const summary = screen.getByTestId('sales-phone-summary-details');
  expect(summary).not.toHaveAttribute('open');
  expect(stageList.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await user.click(within(summary).getByText('Pipeline figures'));
  expect(within(summary).getByRole('region', { name: 'Pipeline figures' })).toHaveClass('grid-cols-1');
  await addBuilderFilter(user, 'Sector', { value: 'Energy' });
  expect(builderChips().getByText('Energy')).toBeVisible();
  expect(screen.queryByText(state.data.projects[1].name)).not.toBeInTheDocument();
});

it.each(['loading', 'error'])('UIP-004 Pipeline preserves its explicit %s state', (kind) => {
  state.isPending = kind === 'loading'; state.isError = kind === 'error'; page();
  if (kind === 'loading') expect(screen.getAllByTestId('liststate-loading').length).toBeGreaterThan(0);
  else expect(screen.getByText('The sales pipeline could not be loaded.')).toBeVisible();
});

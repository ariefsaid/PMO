import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { StatTile } from '@/src/components/blocks/figures';
import type { ProgressionEvent } from '@/src/lib/db/procurementHistory';

// DecisionSupportPanel reads budget hooks; stub them so the bento renders a real
// (non-loading) budget signal without a QueryClientProvider.
vi.mock('@/src/hooks/useBudget', () => ({
  useProjectBudget: () => ({ data: 1000000, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: () => ({ data: undefined, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false }),
  useProjectReservedSpend: () => ({ data: 0, projectCurrency: 'USD', budgetCurrency: 'USD', otherCurrencies: [], isPending: false, isError: false }),
}));

import { ProcurementOverviewTab } from './ProcurementOverviewTab';
import { ImpersonationProvider } from '@/src/auth/impersonation';

const tiles: StatTile[] = [
  { label: 'PR value', value: '$486,000', sub: 'Meridian' },
  { label: 'Selected quote', value: '$478,500', sub: 'Sunforge' },
  { label: 'PO committed', value: '$478,500' },
  { label: 'Goods received', value: '1 receipt' },
];

const detailRows = [
  { label: 'Project', value: 'Meridian Solar Farm' },
  { label: 'Supplier', value: 'Sunforge Components' },
  { label: 'Requested by', value: 'D. Okafor' },
];

const events: ProgressionEvent[] = [
  { kind: 'transition', label: 'Requested', actor: 'D. Okafor', actorName: 'Diana Okafor', at: '2026-04-28T09:00:00Z', docRef: 'PR-2026-0142', docHref: '/procurement/proc-1/documents' },
  { kind: 'transition', label: 'Paid', actor: 'L. Chen', actorName: 'Lena Chen', at: '2026-05-14T12:00:00Z', docRef: 'PAY-2026-0033', docHref: '/procurement/proc-1/documents' },
];

const renderTab = (props: Partial<React.ComponentProps<typeof ProcurementOverviewTab>> = {}) =>
  render(
    // DecisionSupportPanel reads the viewer's real role (its figures are project-wide).
    <ImpersonationProvider realRole="Project Manager">
    <MemoryRouter>
      <ProcurementOverviewTab
        tiles={tiles}
        detailRows={detailRows}
        events={events}
        projectId="proj-1"
        projectName="Meridian Solar Farm"
        totalValue={486000}
        status="Requested"
        currency="USD"
        {...props}
      />
    </MemoryRouter>
    </ImpersonationProvider>,
  );

describe('ProcurementOverviewTab (bento)', () => {
  it('renders the StatTiles strip (2-col bento)', () => {
    renderTab();
    // The bento's own stat strip (the Budget signal also renders a StatTiles, so scope
    // to the FIRST strip — the main bento tiles).
    const strip = screen.getAllByTestId('stat-tiles')[0];
    expect(within(strip).getAllByTestId('stat-tile')).toHaveLength(4);
    expect(within(strip).getByText('$486,000')).toBeInTheDocument();
  });

  it('renders the budget signal (DecisionSupportPanel) when a project is linked', () => {
    renderTab();
    expect(screen.getByText(/Budget impact/i)).toBeInTheDocument();
  });

  it('S05: names the tender stage of a pipeline project at the budget signal heading', () => {
    renderTab({ projectStatus: 'Tender Submitted' });
    expect(within(screen.getByRole('heading', { name: /budget impact/i }).parentElement as HTMLElement).getByText('Tender submitted')).toBeInTheDocument();
  });

  it('omits the budget signal when there is no linked project (no empty card)', () => {
    renderTab({ projectId: null, projectName: null });
    expect(screen.queryByText(/Budget impact/i)).toBeNull();
  });

  it('renders the Detail <dl> with each label + value as a dt/dd pair', () => {
    renderTab();
    const dl = screen.getByTestId('procurement-detail-dl');
    expect(dl.tagName).toBe('DL');
    expect(within(dl).getByText('Project')).toBeInTheDocument();
    expect(within(dl).getByText('Meridian Solar Farm')).toBeInTheDocument();
    expect(within(dl).getByText('Supplier')).toBeInTheDocument();
  });

  it('renders the Progression timeline (newest-first, current ring) in the side slot', () => {
    renderTab();
    const region = screen.getByTestId('procurement-progression');
    const list = within(region).getByRole('list', { name: /Progression history/i });
    const items = within(list).getAllByRole('listitem');
    // newest-first: Paid is the latest event → first item, marked current.
    expect(within(items[0]).getByText(/Paid/)).toBeInTheDocument();
    expect(items[0]).toHaveAttribute('data-current', 'true');
  });
});

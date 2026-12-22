import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { WalletIcon } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import BudgetBoard, { type BudgetBoardProps, type BudgetBoardRow } from '../BudgetBoard';

const row = (over: Partial<BudgetBoardRow> & { id: string; name: string }): BudgetBoardRow => ({
  openable: true, budget: 100, budgetText: '$100', spent: 35, spentText: '$35', committed: 0, committedText: '$0',
  left: 65, leftText: '$65', used: 35, status: { tone: 'neutral', label: 'On track' },
  lines: [{ id: `${over.id}-line`, description: `${over.name} line`, fiscalYear: '2026', amountText: '$100' }], menu: [], ...over,
});

function Harness(props: Partial<BudgetBoardProps>) {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  return (
    <MemoryRouter>
      <BudgetBoard
        title="Project budget" unit="USD" tiles={[{ key: 'budget', label: 'Budget', icon: WalletIcon, tone: 'violet', value: '$4.5M', exactValue: '$4,500,000', help: 'Budget help', share: 40, shareLine: '40% Budget used' }]}
        view="actual" onViewChange={vi.fn()} forecastAvailable versions={[{ id: 'v1', label: 'v1 · Active' }]} versionId="v1" onVersionChange={vi.fn()}
        rows={[row({ id: 'Labor', name: 'Labor' }), row({ id: 'Steel', name: 'Steel', status: { tone: 'lost', label: 'Over budget' } })]}
        totals={{ budget: '$200', spent: '$70', committed: '$0', left: '$130', used: '35%' }}
        sources={{ budget: 'b', spent: 's', committed: 'c', left: 'l', used: 'u', totalLeft: 'tl', totalUsed: 'tu' }}
        selected={selected} onSelectedChange={setSelected} onOpenRow={vi.fn()} onExport={vi.fn()} onExportSelected={vi.fn()}
        {...props}
      />
    </MemoryRouter>
  );
}
const table = () => screen.getByRole('table', { name: 'Budget vs actual by category' });

describe('BudgetBoard', () => {
  it('keeps the short figure with its full amount for hover and screen readers', () => {
    render(<Harness />);
    const figures = screen.getByRole('region', { name: 'Budget figures' });
    expect(within(figures).getByText('$4.5M')).toHaveAttribute('title', '$4,500,000');
    expect(within(figures).getByText('$4,500,000')).toHaveClass('sr-only');
  });

  it('a figure whose read failed shows Retry and no number', async () => {
    const onRetry = vi.fn();
    render(<Harness tiles={[{ key: 'spent', label: 'Spent', icon: WalletIcon, tone: 'blue', value: null, error: true, onRetry, help: 'h', share: null }]} />);
    const figures = screen.getByRole('region', { name: 'Budget figures' });
    expect(figures).toHaveTextContent('Could not be loaded');
    expect(figures.textContent).not.toMatch(/\d|—/);
    await userEvent.click(within(figures).getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('an unknown figure reads a dash with "Unknown" and the page line keeps the reason and the fix link', () => {
    render(<Harness tiles={[{ key: 'spent', label: 'Spent', icon: WalletIcon, tone: 'blue', value: null, caption: 'Spending is not linked yet', captionLink: { to: '/settings', label: 'Set up' }, help: 'h', share: null }]} />);
    const tile = screen.getByTestId('stat-tile');
    expect(tile).toHaveTextContent('—');
    expect(tile).toHaveTextContent('Unknown');
    expect(tile).not.toHaveTextContent('Spending is not linked yet');
    const line = screen.getByTestId('figures-hidden');
    expect(line).toHaveTextContent('Spending is not linked yet');
    expect(within(line).getByRole('link', { name: 'Set up' })).toHaveAttribute('href', '/settings');
  });

  it('a figure still loading keeps its label and shows a skeleton, no number', () => {
    render(<Harness tiles={[{ key: 'spent', label: 'Spent', icon: WalletIcon, tone: 'blue', value: null, loading: true, help: 'h', share: null }]} />);
    const tile = screen.getByTestId('stat-tile');
    expect(tile).toHaveTextContent('Spent');
    expect(within(tile).getByTestId('stat-skeleton')).toBeInTheDocument();
    expect(tile.textContent).not.toMatch(/\d|—/);
  });

  it('on a phone the figures close the board, after the work (UIP-005 above the fold)', () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), onchange: null, dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    try {
      render(<Harness />);
      const figures = screen.getByRole('region', { name: 'Budget figures' });
      const list = screen.getByRole('list', { name: 'Budget vs actual by category' });
      expect(list.compareDocumentPosition(figures) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      window.matchMedia = original;
    }
  });

  it('pages categories without dropping the full budget total', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => row({ id: `c${i}`, name: `Category ${String(i).padStart(2, '0')}` }));
    render(<Harness rows={rows} />);
    expect(within(table()).getByRole('row', { name: /Category 00/ })).toBeInTheDocument();
    expect(within(table()).queryByRole('row', { name: /Category 50/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(within(table()).getByRole('row', { name: /Category 50/ })).toBeInTheDocument();
    expect(within(table()).getByRole('row', { name: /Total/ })).toHaveTextContent('$200');
  });

  it('sorts all categories before taking the current page', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => row({ id: `c${50 - i}`, name: `Category ${String(50 - i).padStart(2, '0')}` }));
    render(<Harness rows={rows} />);
    await userEvent.click(within(table()).getByRole('button', { name: 'Category' }));
    expect(within(table()).getByRole('row', { name: /Category 00/ })).toBeInTheDocument();
    expect(within(table()).queryByRole('row', { name: /Category 50/ })).not.toBeInTheDocument();
  });

  it('selects a category from its checkbox and shows the selection toolbar', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Labor' }));
    expect(screen.getByRole('toolbar', { name: 'Selected categories' })).toHaveTextContent('1 selected');
  });

  it('opens a category from its name and from its row', async () => {
    const onOpenRow = vi.fn();
    render(<Harness onOpenRow={onOpenRow} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Labor budget details' }));
    expect(onOpenRow).toHaveBeenCalledWith('Labor');
    fireEvent.click(within(table()).getByRole('row', { name: /Steel/ }));
    expect(onOpenRow).toHaveBeenLastCalledWith('Steel');
  });

  it('a status chip shows only the categories with that status; the total row stays', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Over budget' }));
    expect(within(table()).queryByRole('row', { name: /Labor/ })).not.toBeInTheDocument();
    expect(within(table()).getByRole('row', { name: /Steel/ })).toBeInTheDocument();
    expect(within(table()).getByRole('row', { name: /Total/ })).toHaveTextContent('$200');
  });

  it('search matches a category name or a budget line', async () => {
    render(<Harness />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search categories or lines' }), 'steel line');
    expect(within(table()).queryByRole('row', { name: /Labor/ })).not.toBeInTheDocument();
    expect(within(table()).getByRole('row', { name: /Steel/ })).toBeInTheDocument();
  });

  it('a category opens to its budget lines', async () => {
    render(<Harness />);
    await userEvent.click(within(within(table()).getByRole('row', { name: /Labor/ })).getByRole('button', { name: 'Show budget lines' }));
    expect(within(table()).getByRole('row', { name: /Labor line/ })).toHaveTextContent('Fiscal year: 2026');
  });

  it('leaves out a column that has no figure in any row or in the total', () => {
    render(<Harness rows={[row({ id: 'Labor', name: 'Labor', spent: null, spentText: null, left: null, leftText: null, used: null })]} totals={{ budget: '$100', spent: null, committed: '$0', left: null, used: null }} />);
    expect(within(table()).queryByRole('columnheader', { name: 'Spent' })).not.toBeInTheDocument();
    expect(within(table()).getByRole('columnheader', { name: 'Committed' })).toBeInTheDocument();
  });

  it('does not report a view change when the view did not change', async () => {
    const onViewChange = vi.fn();
    render(<Harness onViewChange={onViewChange} />);
    await userEvent.click(screen.getByRole('tab', { name: /actual/i }));
    expect(onViewChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('tab', { name: /forecast/i }));
    expect(onViewChange).toHaveBeenCalledWith('forecast');
  });
});

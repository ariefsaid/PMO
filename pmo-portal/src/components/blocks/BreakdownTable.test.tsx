import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { BreakdownTable, type BreakdownTableRow } from './BreakdownTable';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));

const labels = { plan: 'Plan', actual: 'Actual', difference: 'Difference', status: 'Status', quantity: 'Quantity' };

const Harness: React.FC<{ columns?: Array<'plan' | 'actual' | 'difference' | 'status' | 'quantity'> }> = ({ columns = ['plan', 'actual', 'difference', 'status'] }) => {
  const [open, setOpen] = useState(false);
  const rows: BreakdownTableRow[] = [
    { key: 'total', label: 'Total', total: true, cells: { plan: '100', actual: '150', difference: 'Over by 50', status: 'Over plan' }, danger: true },
    { key: 'cat', testId: 'bt-row-cat', label: 'Equipment', meta: '3 machines', expandable: true, expanded: open, onToggle: () => setOpen(!open), cells: { plan: '—', actual: '150', difference: '—', status: 'No plan' } },
    ...(open ? [{ key: 'item', depth: 1 as const, label: 'Welder', cells: { actual: '90', quantity: '4 days' } }] : []),
  ];
  return <BreakdownTable caption="Cost by category" firstColumn="Category" columnLabels={labels} columns={columns} rows={rows} testId="bt" />;
};

describe('BreakdownTable', () => {
  it('shows one labelled column per requested figure and a status word for each row', () => {
    render(<Harness />);
    const table = screen.getByRole('table', { name: 'Cost by category' });
    for (const name of ['Category', 'Plan', 'Actual', 'Difference', 'Status']) expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: 'Quantity' })).not.toBeInTheDocument();
    expect(screen.getByText('Over plan')).toHaveAttribute('data-slot', 'status-badge');
  });

  it('puts the danger tone only on the row marked danger', () => {
    render(<Harness />);
    expect(screen.getByText('Over plan')).toHaveAttribute('data-tone', 'danger');
    expect(screen.getByText('No plan')).toHaveAttribute('data-tone', 'neutral');
    expect(screen.getByText('Over by 50').className).toContain('text-destructive');
  });

  it('opens a row with its chevron button and reports the state', () => {
    render(<Harness />);
    const toggle = screen.getByRole('button', { name: /Equipment/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle.className).toContain('min-h-11');
    expect(screen.queryByText('Welder')).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Welder')).toBeInTheDocument();
    expect(toggle.querySelector('svg')).not.toBeNull();
    expect(toggle.textContent).not.toMatch(/[▸▾]/);
  });

  it('leaves plan and difference columns out when the screen asks for actual and quantity only', () => {
    render(<Harness columns={['actual', 'quantity']} />);
    expect(screen.queryByRole('columnheader', { name: 'Plan' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Difference' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Quantity' })).toBeInTheDocument();
  });

  it('draws a full-row action such as "show more" in the label cell', () => {
    const onClick = vi.fn();
    render(<BreakdownTable caption="c" firstColumn="Item" columnLabels={labels} columns={['actual']} rows={[{ key: 'm', depth: 2, label: <button type="button" onClick={onClick}>Show more</button>, cells: {} }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(onClick).toHaveBeenCalled();
  });

  it('on a phone puts the status badge on the name line and keeps only the three figure lines', () => {
    viewport.desktop = false;
    try {
      render(<Harness />);
      const row = screen.getByTestId('bt-row-cat');
      expect(within(row).getByText('No plan')).toHaveAttribute('data-slot', 'status-badge');
      expect(within(row).getByText('No plan').closest('button')).toBe(within(row).getByRole('button', { name: /Equipment/ }));
      expect(within(row).queryByText('Status')).toBeNull();
      expect(within(row).getByText('Actual')).toBeInTheDocument();
    } finally { viewport.desktop = true; }
  });
});

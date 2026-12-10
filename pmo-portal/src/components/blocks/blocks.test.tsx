import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StatusBadge } from './StatusBadge';
import { FigureCard } from './FigureCard';
import { GroupHeader } from './GroupHeader';
import { TwoLineCell } from './TwoLineCell';
import { OwnerCell } from './OwnerCell';
import { VarianceCell } from './VarianceCell';
import { ProgressCell } from './ProgressCell';
import { axeViolations } from '../__tests__/axe';

/** The blocks are tested by what they say and do. Their colours come from the highlight roles in index.css. */
describe('blocks', () => {
  it('StatusBadge says its words and carries its tone only as a data attribute and a role class', () => {
    render(<StatusBadge tone="warning">Requested</StatusBadge>);
    const badge = screen.getByText('Requested');
    expect(badge).toHaveAttribute('data-tone', 'warning');
    expect(badge.className).toContain('bg-hl-badge-warning');
    expect(badge.className).not.toMatch(/\b(?:bg|text)-(?:amber|red|emerald)-\d/);
  });

  it('FigureCard shows label, count, figure and caption, and is a button only when it has an action', async () => {
    const onClick = vi.fn();
    const { rerender } = render(<FigureCard label="Needs you" count="6 invoices" value="$52,218" caption="Action required" tone="warning" />);
    expect(screen.getByText('$52,218')).toBeInTheDocument();
    expect(screen.getByText('6 invoices')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    rerender(<FigureCard label="Needs you" value="$52,218" onClick={onClick} active />);
    const card = screen.getByRole('button');
    expect(card).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(card);
    expect(onClick).toHaveBeenCalled();
  });

  it('GroupHeader shows the name, the hint and the count', () => {
    render(<GroupHeader label="Needs you" hint="Your move" count={3} tone="warning" />);
    expect(screen.getByText('Needs you')).toBeInTheDocument();
    expect(screen.getByText('Your move')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('TwoLineCell shows the title and the subtitle; OwnerCell falls back to its empty text', () => {
    render(<><TwoLineCell title="HV Cabling" subtitle="SP2402-004 · Acme" /><OwnerCell name={null} empty="Unassigned" /></>);
    expect(screen.getByText('HV Cabling')).toBeInTheDocument();
    expect(screen.getByText('SP2402-004 · Acme')).toBeInTheDocument();
    expect(screen.getByText('Unassigned')).toBeInTheDocument();
  });

  it('VarianceCell takes the warning variance role only below zero and keeps equal-width digits', () => {
    const { rerender } = render(<VarianceCell value={-1500}>-Rp 1.500</VarianceCell>);
    const cell = screen.getByText('-Rp 1.500');
    expect(cell).toHaveAttribute('data-negative', 'true');
    expect(cell.className).toContain('bg-hl-variance-warning');
    expect(cell.className).toContain('tabular-nums');
    rerender(<VarianceCell value={0}>Rp 0</VarianceCell>);
    expect(screen.getByText('Rp 0')).not.toHaveAttribute('data-negative');
    expect(screen.getByText('Rp 0').className).not.toContain('bg-hl-variance');
    rerender(<VarianceCell value={null}>—</VarianceCell>);
    expect(screen.getByText('—').className).not.toContain('bg-hl-variance');
  });

  it('ProgressCell names its bar, clamps it to 0 to 100 and takes its fill from the bar roles', () => {
    const { rerender } = render(<ProgressCell value={42.4} tone="warning" label="Materials percent used">42%</ProgressCell>);
    const bar = screen.getByRole('progressbar', { name: 'Materials percent used' });
    expect(bar).toHaveAttribute('aria-valuenow', '42');
    expect(bar.firstElementChild?.className).toContain('bg-hl-bar-warning');
    expect(screen.getByText('42%')).toBeInTheDocument();
    rerender(<ProgressCell value={180} label="Over">180%</ProgressCell>);
    expect(screen.getByRole('progressbar', { name: 'Over' })).toHaveAttribute('aria-valuenow', '100');
    expect((screen.getByRole('progressbar', { name: 'Over' }).firstElementChild as HTMLElement).style.width).toBe('100%');
  });

  it('OwnerCell shows a name over its grey line at the people-list size', () => {
    render(<OwnerCell name="Tomas Beck" detail="tomas@example.test" empty="Unassigned" size="md" />);
    expect(screen.getByText('Tomas Beck')).toBeInTheDocument();
    expect(screen.getByText('tomas@example.test')).toBeInTheDocument();
    expect(screen.getByText('TB')).toBeInTheDocument();
  });

  it('has no serious accessibility violation', async () => {
    const { container } = render(
      <div>
        <StatusBadge tone="positive">Paid</StatusBadge>
        <FigureCard label="Waiting" value="$1" count="2" tone="info" />
        <GroupHeader label="Done" count={1} />
        <OwnerCell name="Tomas Beck" empty="Unassigned" />
        <VarianceCell value={-1}>-1</VarianceCell>
        <ProgressCell value={50} label="Used">50%</ProgressCell>
      </div>,
    );
    const { blocking } = await axeViolations(container);
    expect(blocking).toEqual([]);
  });
});

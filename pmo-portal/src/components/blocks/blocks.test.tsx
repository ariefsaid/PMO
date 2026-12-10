import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StatusBadge } from './StatusBadge';
import { FigureCard } from './FigureCard';
import { FilterChip } from './FilterChip';
import { GroupHeader } from './GroupHeader';
import { TwoLineCell } from './TwoLineCell';
import { OwnerCell } from './OwnerCell';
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

  it('FilterChip shows the field and value, and its remove button is named', async () => {
    const onRemove = vi.fn();
    render(<FilterChip label="Status" value="Requested" tone="warning" onRemove={onRemove} removeLabel="Remove Status filter" />);
    expect(screen.getByText('Requested')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Status filter' }));
    expect(onRemove).toHaveBeenCalled();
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

  it('has no serious accessibility violation', async () => {
    const { container } = render(
      <div>
        <StatusBadge tone="positive">Paid</StatusBadge>
        <FigureCard label="Waiting" value="$1" count="2" tone="info" />
        <FilterChip label="Status" value="Paid" onRemove={() => {}} removeLabel="Remove Status filter" />
        <GroupHeader label="Done" count={1} />
        <OwnerCell name="Tomas Beck" empty="Unassigned" />
      </div>,
    );
    const { blocking } = await axeViolations(container);
    expect(blocking).toEqual([]);
  });
});

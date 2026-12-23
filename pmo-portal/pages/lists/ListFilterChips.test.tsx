import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListFilterChips } from './ListFilterChips';

describe('ListFilterChips', () => {
  it('opens the values as soon as a field is chosen, because each field has one condition (#3488)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ListFilterChips defs={[{ key: 'status', label: 'Status', kind: 'select', options: [{ value: 'c', label: 'Cancelled' }] }]} values={{}} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /^Add filter$/i }));
    await user.click(await screen.findByRole('option', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'Cancelled' }));

    expect(onChange).toHaveBeenCalledWith({ status: 'c' });
  });

  it('lets a person enter a date value and returns it to the page filter state', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ListFilterChips defs={[{ key: 'from', label: 'From', kind: 'date' }]} values={{}} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /^Add filter$/i }));
    await user.click(await screen.findByRole('option', { name: 'From' }));

    const date = await screen.findByLabelText('From');
    expect(date).toHaveAttribute('type', 'date');
    await user.type(date, '2026-12-01');
    await user.keyboard('{Enter}');

    expect(onChange).toHaveBeenCalledWith({ from: '2026-12-01' });
  });

  it('keeps the date field boundary supplied by a timesheet period filter', async () => {
    const user = userEvent.setup();
    render(<ListFilterChips defs={[{ key: 'from', label: 'From', kind: 'date', max: '2026-12-01' }]} values={{}} onChange={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /^Add filter$/i }));
    await user.click(await screen.findByRole('option', { name: 'From' }));

    expect(await screen.findByLabelText('From')).toHaveAttribute('max', '2026-12-01');
  });

  it('shows Clear all once two or more filters are active and clicking it clears them all (#3381)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const defs = [
      { key: 'category', label: 'Category', kind: 'select' as const, options: [{ value: 'c1', label: 'Pipe' }] },
      { key: 'heat', label: 'Needs heat number', kind: 'select' as const, options: [{ value: 'true', label: 'Required' }] },
    ];
    render(<ListFilterChips defs={defs} values={{ category: 'c1', heat: 'true' }} onChange={onChange} />);

    const clearAll = screen.getByRole('button', { name: 'Clear all' });
    expect(clearAll).toBeVisible();
    await user.click(clearAll);
    expect(onChange).toHaveBeenCalledWith({});
  });

  it('shows no Clear all for a single active filter (#3381)', () => {
    const defs = [
      { key: 'category', label: 'Category', kind: 'select' as const, options: [{ value: 'c1', label: 'Pipe' }] },
      { key: 'heat', label: 'Needs heat number', kind: 'select' as const, options: [{ value: 'true', label: 'Required' }] },
    ];
    const { rerender } = render(<ListFilterChips defs={defs} values={{ category: 'c1' }} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();

    rerender(<ListFilterChips defs={defs} values={{}} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
  });
});

it('keeps a long selected project readable without pushing the chip menu out of view', () => {
  const label = 'A long project title for the mechanical and electrical works';
  render(<ListFilterChips defs={[{ key: 'project', label: 'Project', kind: 'select', options: [{ value: 'p1', label }] }]}
    values={{ project: 'p1' }} onChange={vi.fn()} />);
  const button = screen.getByRole('button', { name: label });
  expect(button.querySelector('[title]')).toHaveAttribute('title', label);
  expect(button.querySelector('[title]')).toHaveClass('truncate', 'max-w-36');
});

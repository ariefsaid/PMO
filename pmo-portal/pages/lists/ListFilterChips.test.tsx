import '@/test/stubGetAnimations';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListFilterChips } from './ListFilterChips';

describe('ListFilterChips', () => {
  it('lets a person enter a date value and returns it to the page filter state', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ListFilterChips defs={[{ key: 'from', label: 'From', kind: 'date' }]} values={{}} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /^Add filter$/i }));
    await user.click(await screen.findByRole('option', { name: 'From' }));
    await user.click(await screen.findByRole('option', { name: 'is on or after' }));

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
    await user.click(await screen.findByRole('option', { name: 'is on or after' }));

    expect(await screen.findByLabelText('From')).toHaveAttribute('max', '2026-12-01');
  });
});

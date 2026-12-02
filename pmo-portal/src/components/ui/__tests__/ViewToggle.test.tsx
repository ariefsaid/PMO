import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ViewToggle } from '../ViewToggle';

const opts = [
  { value: 'table', label: 'Table' },
  { value: 'kanban', label: 'Board' },
  { value: 'cards', label: 'Cards' },
];

describe('ViewToggle (segmented control)', () => {
  it('renders a tablist with one tab per option', () => {
    render(<ViewToggle options={opts} value="table" onChange={() => {}} ariaLabel="View" />);
    expect(screen.getByRole('tablist', { name: 'View' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab')).toHaveLength(3);
  });

  it('AC-RD-GEOM-001 (unit): the track grows when options wrap instead of having a fixed 32px height', () => {
    render(<ViewToggle options={opts} value="table" onChange={() => {}} ariaLabel="View" className="flex-wrap" />);
    const track = screen.getByRole('tablist', { name: 'View' });
    expect(track.className).toContain('min-h-8');
    expect(track.className.split(' ')).not.toContain('h-8');
  });

  it('marks the active option aria-selected + on-classes', () => {
    render(<ViewToggle options={opts} value="kanban" onChange={() => {}} ariaLabel="View" />);
    const active = screen.getByRole('tab', { name: 'Board' });
    expect(active).toHaveAttribute('aria-selected', 'true');
    expect(active.className).toContain('bg-background');
    expect(active.className).toContain('font-semibold');
  });

  it('keeps compact labels in the accessible name when they are visually hidden', () => {
    render(<ViewToggle options={opts} value="table" onChange={() => {}} ariaLabel="View" labelClassName="max-sm:sr-only" />);
    expect(screen.getByRole('tab', { name: 'Table' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Table' }).querySelector('span')).toHaveClass('max-sm:sr-only');
  });

  it('calls onChange with the clicked value', async () => {
    const onChange = vi.fn();
    render(<ViewToggle options={opts} value="table" onChange={onChange} ariaLabel="View" />);
    await userEvent.click(screen.getByRole('tab', { name: 'Cards' }));
    expect(onChange).toHaveBeenCalledWith('cards');
  });

  it('ArrowRight moves selection to the next option and moves focus', async () => {
    const onChange = vi.fn();
    render(<ViewToggle options={opts} value="table" onChange={onChange} ariaLabel="View" />);
    const first = screen.getByRole('tab', { name: 'Table' });
    first.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith('kanban');
    const second = screen.getByRole('tab', { name: 'Board' });
    expect(second).toHaveFocus();
  });

  it('renders a trailing count badge when provided', () => {
    render(
      <ViewToggle
        options={[{ value: 'queue', label: 'Queue', count: 4 }]}
        value="queue"
        onChange={() => {}}
        ariaLabel="Mode"
      />
    );
    const count = screen.getByText('4');
    expect(count).toBeInTheDocument();
    expect(count).toHaveClass('text-muted-foreground');
  });

  it('wrapperClassName wraps the option button without adding display to the button (A-MIN-1 clsx-safe hide)', () => {
    // This is the fix for A-MIN-1 / AC-MOB-VT-002: optionClassName cannot safely hide an
    // option because cn() is clsx-only and the base `inline-flex` on the button wins over
    // `hidden`. wrapperClassName puts the hide on a <span> that has no competing display class.
    render(
      <ViewToggle
        options={[
          { value: 'table', label: 'Table', wrapperClassName: 'hidden md:block' },
          { value: 'cards', label: 'Cards' },
        ]}
        value="cards"
        onChange={() => {}}
        ariaLabel="View"
      />
    );
    const tableBtn = screen.getByRole('tab', { name: 'Table' });
    // The button itself must NOT carry 'hidden' — that would conflict with its base inline-flex.
    expect(tableBtn.className).not.toContain('hidden');
    // The wrapper element (parentElement) must carry 'hidden' + the md: restore.
    const wrapper = tableBtn.parentElement;
    expect(wrapper).not.toBeNull();
    expect(wrapper!.className).toContain('hidden');
    expect(wrapper!.className).toContain('md:block');
    // The button's parent must not be the tablist itself.
    const tablist = screen.getByRole('tablist', { name: 'View' });
    expect(wrapper).not.toBe(tablist);
  });

  it('#1461: a value with no tab (URL-only drill filter) leaves the first tab keyboard-reachable', () => {
    render(<ViewToggle options={opts} value="on-hand" onChange={() => {}} ariaLabel="View" />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    expect(tabs.some((t) => t.getAttribute('aria-selected') === 'true')).toBe(false);
  });
});

describe('ViewToggle size="sm"', () => {
  it('the compact range tabs still switch by click and keep a touch-sized hit area on every segment', async () => {
    const onChange = vi.fn();
    render(<ViewToggle size="sm" semantics="toggle" ariaLabel="Range" value="week" onChange={onChange}
      options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />);
    const month = screen.getByRole('button', { name: 'Month' });
    expect(screen.getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(month);
    expect(onChange).toHaveBeenCalledWith('month');
    for (const button of screen.getAllByRole('button')) expect(button).toHaveClass('touch-target');
  });
});

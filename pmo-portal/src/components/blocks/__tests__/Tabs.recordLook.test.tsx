import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Tabs } from '../Tabs';

const items = [{ value: 'one', label: 'Open', count: 3 }, { value: 'two', label: 'Closed', count: 0 }];

describe('shared tab appearance', () => {
  it('uses the same underline and muted numbers for section and view tabs', async () => {
    const change = vi.fn();
    const { rerender } = render(<Tabs kind="section" items={items} value="one" onChange={change} ariaLabel="Sections" idBase="sections" />);
    const section = screen.getByRole('tablist', { name: 'Sections' });
    expect(section).toHaveAttribute('data-variant', 'line');
    expect(section).toHaveClass('h-11');
    expect(screen.getByText('3')).toHaveClass('text-muted-foreground');
    rerender(<Tabs kind="view" items={items} value="one" onChange={change} ariaLabel="Views" idBase="views" />);
    const view = screen.getByRole('tablist', { name: 'Views' });
    expect(view).toHaveAttribute('data-variant', 'line');
    expect(view).toHaveClass('h-11');
    expect(screen.getByText('0')).toHaveClass('text-muted-foreground');
    await userEvent.click(screen.getByRole('tab', { name: /Closed 0/ }));
    expect(change).toHaveBeenCalledWith('two');
  });

  it('keeps toggle semantics with the same underline style', () => {
    render(<Tabs kind="view" semantics="toggle" items={items} value="one" onChange={() => {}} ariaLabel="Views" idBase="toggle" />);
    expect(screen.getByRole('group', { name: 'Views' })).toHaveAttribute('data-variant', 'line');
    expect(screen.getByRole('button', { name: /Open 3/ })).toHaveAttribute('aria-pressed', 'true');
  });
});

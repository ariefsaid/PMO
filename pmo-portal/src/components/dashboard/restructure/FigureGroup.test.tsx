import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { FigureGroup } from './FigureGroup';
import type { DashboardFigure } from './FigureGroup';

const figures: DashboardFigure[] = [
  { id: 'contract', label: 'Contract on hand', value: 'USD 2.4M', subline: 'USD 1.2M left after spending', href: '/projects' },
  { id: 'margin', label: 'Margin on billed work', value: null, unavailableReason: 'Billed-work margin could not be calculated.' },
];

const renderGroup = (props: Partial<React.ComponentProps<typeof FigureGroup>> = {}) => {
  const groupProps = { heading: 'Today', figures, ...props } as React.ComponentProps<typeof FigureGroup>;
  return render(<MemoryRouter><FigureGroup {...groupProps} /></MemoryRouter>);
};

describe('FigureGroup', () => {
  it('opens help independently of the figure link', async () => {
    renderGroup({ figures: [{ id: 'a', label: 'Pipeline', value: '$1', href: '/projects', help: 'Weighted opportunities.' }] });
    await userEvent.click(screen.getByRole('button', { name: /about this metric: pipeline/i }));
    expect(await screen.findByText('Weighted opportunities.')).toBeVisible();
    expect(screen.getByRole('link', { name: /Pipeline.*\$1/ })).toHaveAttribute('href', '/projects');
  });
  it('names a link with the formatted value for money figures too', () => {
    renderGroup({ figures: [
      { id: 'a', label: 'Invoiced', value: <span>IDR 5M</span>, href: '/a', exactValue: 'IDR 5,000,000' },
      { id: 'b', label: 'Owed', value: 'IDR 1M · $2M', lines: ['IDR 1M', '$2M'], href: '/b', subline: 'Past due' },
    ] });
    expect(screen.getByRole('link', { name: 'Invoiced IDR 5M' })).toHaveAttribute('href', '/a');
    expect(screen.getByRole('link', { name: /^Owed IDR 1M\s*\$2M Past due$/ })).toHaveAttribute('href', '/b');
  });
  it('keeps a hover underline cue on a linked figure', () => {
    renderGroup({ figures: [{ id: 'a', label: 'Invoiced', value: '$1', href: '/a' }] });
    const link = screen.getByRole('link', { name: /Invoiced/ });
    expect(link).toHaveClass('peer');
    expect(link.nextElementSibling).toHaveClass('peer-hover:underline');
  });
  it('renders figure destinations as links and explains unknown values', () => {
    renderGroup();

    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Contract on hand.*USD 2\.4M/i })).toHaveAttribute('href', '/projects');
    const unknown = screen.getByText('—');
    expect(unknown).toHaveAttribute('title', 'Billed-work margin could not be calculated.');
    expect(unknown.querySelector('.sr-only')).toHaveTextContent('Billed-work margin could not be calculated.');
  });

  it('keeps loading and error states inside this group only', () => {
    const { rerender } = renderGroup({ isPending: true });
    expect(screen.getByTestId('figure-group-loading')).toHaveAttribute('aria-busy', 'true');

    const retry = vi.fn();
    rerender(<MemoryRouter><FigureGroup heading="Today" figures={figures} isError onRetry={retry} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('L2: a multi-currency figure puts each currency on its own line, never wrapped mid-pair', () => {
    renderGroup({ figures: [{ id: 'invoiced', label: 'Invoiced', value: 'IDR 114.7M · $11.8M', lines: ['IDR 114.7M', '$11.8M'] }] });
    expect(screen.getByText('IDR 114.7M')).toHaveClass('block');
    expect(screen.getByText('$11.8M')).toHaveClass('block');
    expect(screen.queryByText('IDR 114.7M · $11.8M')).not.toBeInTheDocument();
  });
});

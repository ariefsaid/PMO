import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { DashboardPage, DashboardPair } from './DashboardPage';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { axeViolations } from '../__tests__/axe';

const tile = (label: string, value: string) => <KPITile key={label} icon="doc" tone="blue" label={label} value={value} caption="This month" />;

const page = (opts: { tiles?: React.ReactNode[]; aside?: boolean; main?: boolean; asideFirst?: boolean } = {}) => (
  <MemoryRouter>
    <DashboardPage
      header={<h1>Dashboard</h1>}
      figuresLabel="Company figures"
      tiles={opts.tiles ?? [tile('Contract on hand', 'Rp 5 M'), tile('Invoiced', 'Rp 2 M'), tile('Collected', 'Rp 1 M'), tile('Left to bill', 'Rp 3 M')]}
      main={opts.main === false ? undefined : <section aria-label="Billing"><h2>Billing</h2></section>}
      aside={opts.aside === false ? undefined : <section aria-label="Waits on you"><h2>Waits on you</h2></section>}
      asideFirst={opts.asideFirst}
      testId="grid"
    >
      <section aria-label="Project health"><h2>Project health</h2></section>
      <DashboardPair>
        <section aria-label="Finances"><h2>Finances</h2></section>
        <section aria-label="Purchasing"><h2>Purchasing</h2></section>
      </DashboardPair>
    </DashboardPage>
  </MemoryRouter>
);

describe('DashboardPage', () => {
  it('shows the title and every figure with its value inside one named strip', () => {
    render(page());
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    const strip = screen.getByRole('region', { name: 'Company figures' });
    for (const [label, value] of [['Contract on hand', 'Rp 5 M'], ['Invoiced', 'Rp 2 M'], ['Collected', 'Rp 1 M'], ['Left to bill', 'Rp 3 M']]) {
      expect(within(strip).getByText(label)).toBeInTheDocument();
      expect(within(strip).getByText(value)).toBeInTheDocument();
    }
    expect(strip).toHaveAttribute('data-tiles', '4');
    expect(strip).toHaveClass('gap-0', 'overflow-hidden', 'border');
    expect(strip.querySelectorAll('svg')).toHaveLength(4);
  });

  it('draws no cell for a figure the role may not see, and the strip counts only what shows', () => {
    render(page({ tiles: [tile('Invoiced', 'Rp 2 M'), null, false, tile('Collected', 'Rp 1 M'), undefined] }));
    const strip = screen.getByRole('region', { name: 'Company figures' });
    expect(strip).toHaveAttribute('data-tiles', '2');
    expect(within(strip).getAllByText(/^Rp /)).toHaveLength(2);
    expect(strip.children).toHaveLength(2);
  });

  it('draws no strip at all when every figure is hidden', () => {
    render(page({ tiles: [null, false] }));
    expect(screen.queryByRole('region', { name: 'Company figures' })).toBeNull();
  });

  it('keeps a single figure at the same width as a cell in a four-figure strip', () => {
    render(page({ tiles: [tile('Machines', '1')] }));
    expect(screen.getByRole('region', { name: 'Company figures' })).toHaveClass('w-full', 'sm:w-1/2', 'min-[900px]:w-1/4');
  });

  it('places a screen-owned figure band ahead of its cards without changing its controls', () => {
    render(<DashboardPage header={<h1>Dashboard</h1>} figuresLabel="Figures" tiles={[]} figureBand={<section aria-label="Figures"><button>Filter figures</button></section>}><section aria-label="Work">Work</section></DashboardPage>);
    const regions = screen.getAllByRole('region');
    expect(regions.map((region) => region.getAttribute('aria-label'))).toEqual(['Figures', 'Work']);
    expect(within(regions[0]).getByRole('button', { name: 'Filter figures' })).toBeEnabled();
  });

  it('can put the work before the figure band on a phone', () => {
    render(<DashboardPage header={<h1>Reports</h1>} figuresLabel="Figures" tiles={[]} figureBandAfterOnPhone figureBand={<section aria-label="Figures">Figures</section>}><section aria-label="Work">Work</section></DashboardPage>);
    expect(screen.getByRole('region', { name: 'Figures' }).parentElement).toHaveClass('max-sm:order-1');
    expect(screen.getByRole('region', { name: 'Work' }).parentElement).toHaveClass('max-sm:order-first');
  });

  it('joins KPI rows used as dashboard bands without a competing gutter', () => {
    render(<KPIRow aria-label="Figures" dashboardCount={2}>{tile('One', '1')}{tile('Two', '2')}</KPIRow>);
    const strip = screen.getByRole('region', { name: 'Figures' });
    expect(strip).toHaveClass('gap-0');
    expect(strip).not.toHaveClass('gap-4');
  });

  it('puts the main block and the aside side by side from 1100px and in one column below', () => {
    render(page());
    const grid = screen.getByTestId('grid');
    expect(grid.className).toContain('grid-cols-1');
    expect(grid.className).toContain('min-[1100px]:grid-cols-12');
    expect(screen.getByRole('region', { name: 'Billing' }).parentElement?.className).toContain('min-[1100px]:col-span-8');
    expect(screen.getByRole('region', { name: 'Waits on you' }).parentElement?.className).toContain('min-[1100px]:col-span-4');
  });

  it('gives the main block the full width when there is no aside, and the aside the full width when there is no main', () => {
    const { unmount } = render(page({ aside: false }));
    expect(screen.getByRole('region', { name: 'Billing' }).parentElement?.className).toContain('min-[1100px]:col-span-12');
    unmount();
    render(page({ main: false }));
    expect(screen.getByRole('region', { name: 'Waits on you' }).parentElement?.className).toContain('min-[1100px]:col-span-12');
  });

  it('keeps the aside above the figures on a phone only when asked', () => {
    const { unmount } = render(page({ asideFirst: true }));
    expect(screen.getByRole('region', { name: 'Waits on you' }).parentElement?.className).toContain('max-[1099px]:order-first');
    unmount();
    render(page());
    expect(screen.getByRole('region', { name: 'Waits on you' }).parentElement?.className).not.toContain('order-first');
  });

  it('lists the rows after the figures, in the order given, and a pair is two cells on one row', () => {
    render(page());
    const names = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
    expect(names).toEqual(['Company figures', 'Billing', 'Waits on you', 'Project health', 'Finances', 'Purchasing']);
    const pair = screen.getByRole('region', { name: 'Finances' }).parentElement;
    expect(pair).toBe(screen.getByRole('region', { name: 'Purchasing' }).parentElement);
    expect(pair?.className).toContain('min-[900px]:grid-cols-2');
  });

  it('has no blocking accessibility violation', async () => {
    const { container } = render(page());
    const { blocking } = await axeViolations(container);
    expect(blocking).toEqual([]);
  });
});

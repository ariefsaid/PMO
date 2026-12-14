import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatTiles, type StatTile } from '../StatTiles';

// ---------------------------------------------------------------------------
// StatTiles — the project-detail + procurement summary strip.
//
// I6 (design-review fix): on mobile the strip MUST be a 2-col grid so all KPIs
// are visible at a glance — the previous horizontal-scroll carousel pushed KPIs
// off-screen. Desktop and tablet behavior is unchanged (equal-width grid via
// gridTemplateColumns). No snap/overflow-x-auto on mobile.
//
// AC-METRIC-TILE-CLIP-001 (metric-tile-clip-mobile fix): when tile count is odd,
// the last tile spans the full 2-col width on mobile (col-span-2) so the bottom
// row is never a half-empty visual "clipped" cell. The span reset applies once the N-col
// container layout activates (tidy sweep: container queries, not viewport breakpoints).
// ---------------------------------------------------------------------------

const tiles: StatTile[] = [
  { label: 'Contract', value: '$5,000,000' },
  { label: 'Committed', value: '$3,200,000' },
  { label: 'Actual', value: '$1,750,000' },
  { label: 'On-hand margin', value: '$3,250,000', tone: 'pos' },
  { label: 'Spend', value: '64%' },
];

describe('StatTiles', () => {
  it('renders figures in a decision panel at table size', () => {
    render(<StatTiles tiles={[{ label: 'Estimate', value: '$22,500' }]} figureTier="table" />);
    expect(screen.getByText('$22,500')).toHaveAttribute('data-figure-tier', 'table');
    expect(screen.getByText('$22,500')).toHaveClass('text-control');
  });

  it('AC-RD-MONEY-001: short figure visible; exact amount is the title and screen-reader text', () => {
    render(<StatTiles tiles={[{ label: 'Contract', value: '$1.2M', exactValue: '$1,200,000' }]} />);
    const figure = screen.getByText('$1.2M');
    expect(figure).toHaveAttribute('aria-hidden', 'true');
    expect(figure).toHaveAttribute('title', '$1,200,000');
    expect(screen.getByText('$1,200,000', { selector: '.sr-only' })).toBeInTheDocument();
  });

  it('AC-MONEY-DISPLAY: unknown stat omits the amount and shows the reason once', () => {
    render(<StatTiles tiles={[{ label: 'Contract', value: 'Unavailable', unavailableReason: 'Budget not loaded' }]} />);
    expect(screen.getByRole('status')).toHaveTextContent('Budget not loaded');
    expect(screen.queryByText('—')).not.toBeInTheDocument();
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Budget not loaded' })).not.toBeInTheDocument();
  });

  it('renders every tile (label + value)', () => {
    render(<StatTiles tiles={tiles} columns={5} />);
    expect(screen.getByText('Contract')).toBeInTheDocument();
    expect(screen.getByText('$5,000,000')).toBeInTheDocument();
    expect(screen.getByText('Spend')).toBeInTheDocument();
  });

  it('renders a tile sub-text when provided', () => {
    const tilesWithSub: StatTile[] = [
      { label: 'PR value', value: '$85,000', sub: 'Review Project' },
    ];
    render(<StatTiles tiles={tilesWithSub} />);
    expect(screen.getByText('Review Project')).toBeInTheDocument();
  });

  it('a tile with a highlight is drawn on its figure role, with its bar and caption', () => {
    render(<StatTiles columns={2} tiles={[
      { label: 'Spent', value: 'Rp 1,2M', highlight: 'info', sub: 'Of the budget', bar: { share: 40, line: '40% of budget' } },
      { label: 'Left', value: '-Rp 3', tone: 'neg', highlight: 'danger', bar: { share: null } },
    ]} />);
    const [spent, left] = screen.getAllByTestId('stat-tile');
    expect(spent).toHaveAttribute('data-tone', 'info');
    expect(spent.className).toContain('bg-hl-figure-info');
    expect(left.className).toContain('bg-hl-figure-danger');
    expect(screen.getByText('40% of budget')).toBeInTheDocument();
    expect(screen.getByText('Of the budget')).toBeInTheDocument();
    expect(screen.getByText('-Rp 3').className).toContain('text-destructive-text');
    expect(screen.getByText('-Rp 3').className).toContain('tabular');
  });

  it('uses a solid tone square for a highlighted tile icon', () => {
    render(<StatTiles tiles={[{ label: 'Spent', value: '$1', highlight: 'info', icon: <svg data-testid="spent-icon" /> }]} />);
    expect(screen.getByTestId('spent-icon').parentElement).toHaveClass('size-8', 'rounded-md', 'bg-hl-figure-info-ink', 'text-card');
  });
});

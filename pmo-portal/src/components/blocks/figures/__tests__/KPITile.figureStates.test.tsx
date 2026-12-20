import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { KPIRow, KPITile, KPITileError } from '../KPITile';
import { FigureHiddenLine, FigureScope } from '../FigureScope';

afterEach(cleanup);

/** The six states of one figure (epic: figure states). The tile keeps its place in every state except hidden. */
describe('KPITile figure states', () => {
  it('1 loading: icon, label and a skeleton, no number', () => {
    render(<KPIRow aria-label="Figures"><KPITile testId="t" tone="blue" icon="grid" label="Left to bill" value="" loading /></KPIRow>);
    const tile = screen.getByTestId('t');
    expect(tile).toHaveTextContent('Left to bill');
    expect(screen.getByTestId('kpi-skeleton')).toBeInTheDocument();
    expect(tile.querySelector('svg')).not.toBeNull();
    expect(tile.textContent).not.toMatch(/\d|—/);
  });

  it('2 failed: the failed tile names the failure and offers Retry, no number', () => {
    const onRetry = vi.fn();
    render(<KPITileError testId="t" tone="blue" icon="grid" label="Left to bill" onRetry={onRetry} />);
    const tile = screen.getByTestId('t');
    expect(tile).toHaveTextContent('Left to bill');
    expect(tile).toHaveTextContent('Could not be loaded');
    expect(tile.textContent).not.toMatch(/\d|—/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('3 value: the value and one basis caption of 6 words or fewer', () => {
    render(<KPIRow aria-label="Figures"><KPITile testId="t" tone="blue" icon="grid" label="Left to bill" value="Rp 269 M" caption="Contract less invoiced" /></KPIRow>);
    const tile = screen.getByTestId('t');
    expect(tile).toHaveTextContent('Rp 269 M');
    expect(tile).toHaveTextContent('Contract less invoiced');
    expect('Contract less invoiced'.split(/\s+/).length).toBeLessThanOrEqual(6);
  });

  it('4 real zero: Rp 0 with the caption that says why, never "—"', () => {
    render(<KPIRow aria-label="Figures"><KPITile testId="t" tone="blue" icon="grid" label="Opening invoiced" value="Rp 0" caption="No invoices before 2026" /></KPIRow>);
    const tile = screen.getByTestId('t');
    expect(tile).toHaveTextContent('Rp 0');
    expect(tile).toHaveTextContent('No invoices before 2026');
    expect(tile.textContent).not.toContain('—');
  });

  it('5 unknown: "—" in place with "Unknown"; the one page line names the figure, the reason and the fix link', async () => {
    render(
      <MemoryRouter>
        <FigureScope>
          <FigureHiddenLine />
          <KPIRow aria-label="Figures">
            <KPITile testId="t" tone="blue" icon="grid" label="Left to bill" value={null} keepWhenUnknown
              unavailableReason="A USD invoice needs reconciling." hiddenLink={{ to: '/finance/receivables', label: 'Review invoices' }} />
          </KPIRow>
        </FigureScope>
      </MemoryRouter>,
    );
    const tile = screen.getByTestId('t');
    expect(tile).toHaveTextContent('—');
    expect(tile).toHaveTextContent('Unknown');
    expect(tile.textContent).not.toMatch(/\b0\b/);
    expect(tile).toHaveTextContent('Left to bill');
    const line = await screen.findByTestId('figures-hidden');
    expect(line).toHaveTextContent('1 figure unknown: Left to bill. A USD invoice needs reconciling.');
    expect(line.querySelector('a')).toHaveAttribute('href', '/finance/receivables');
    expect(screen.getAllByTestId('figures-hidden')).toHaveLength(1);
  });

  it('6 hidden for the role: the tile is not drawn and the one page line says why with the fix link', async () => {
    render(
      <MemoryRouter>
        <FigureScope>
          <FigureHiddenLine />
          <KPIRow aria-label="Figures">
            <KPITile testId="t" tone="blue" icon="grid" label="Margin" value={null} unavailableReason="your role cannot see prices"
              hiddenLink={{ to: '/administration/users', label: 'Ask an admin' }} />
          </KPIRow>
        </FigureScope>
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('t')).not.toBeInTheDocument();
    expect(screen.queryByText('Margin')).not.toBeInTheDocument();
    const line = await screen.findByTestId('figures-hidden');
    expect(line).toHaveTextContent('1 figure hidden: your role cannot see prices');
    expect(line.querySelector('a')).toHaveAttribute('href', '/administration/users');
  });
});

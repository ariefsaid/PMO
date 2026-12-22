import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { StatTiles } from '../StatTiles';
import { FigureHiddenLine, FigureScope } from '../FigureScope';

afterEach(cleanup);

/** The figure states on the strip every record page uses (epics: figure states and failed section). */
describe('StatTiles figure states', () => {
  it('loading: the tile keeps its label and shows a skeleton, no number', () => {
    render(<StatTiles tiles={[{ label: 'Left to bill', value: null, loading: true, testId: 't' }]} />);
    const tile = screen.getByTestId('t');
    expect(tile).toHaveTextContent('Left to bill');
    expect(screen.getByTestId('stat-skeleton')).toBeInTheDocument();
    expect(tile.textContent).not.toMatch(/\d|—/);
  });

  it('failed: the tile keeps its label, names the failure and offers Retry, no number', () => {
    const onRetry = vi.fn();
    render(<StatTiles tiles={[{ label: 'Left to bill', value: 'Rp 5', sub: 'stale caption', error: true, onRetry, testId: 't' }]} />);
    const tile = screen.getByTestId('t');
    expect(tile).toHaveTextContent('Left to bill');
    expect(tile).toHaveTextContent('Could not be loaded');
    expect(tile.textContent).not.toMatch(/Rp|\d|—|stale/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('retrying: the message stays and the button says it is retrying', () => {
    render(<StatTiles tiles={[{ label: 'Left to bill', value: null, error: true, onRetry: vi.fn(), retrying: true }]} />);
    expect(screen.getByText('Could not be loaded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Trying again/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('real zero: Rp 0 with its caption, never a dash', () => {
    render(<StatTiles tiles={[{ label: 'Opening invoiced', value: 'Rp 0', sub: 'No invoices before 2026', testId: 't' }]} />);
    const tile = screen.getByTestId('t');
    expect(tile).toHaveTextContent('Rp 0');
    expect(tile).toHaveTextContent('No invoices before 2026');
    expect(tile.textContent).not.toContain('—');
  });

  it('unknown with keepWhenUnknown: a dash in place with "Unknown", and the page line names it', async () => {
    render(
      <MemoryRouter>
        <FigureScope>
          <FigureHiddenLine />
          <StatTiles tiles={[{ label: 'Left to bill', value: null, keepWhenUnknown: true, unavailableReason: 'A USD invoice needs reconciling.', hiddenLink: { to: '/finance/receivables', label: 'Review invoices' }, testId: 't' }]} />
        </FigureScope>
      </MemoryRouter>,
    );
    const tile = screen.getByTestId('t');
    expect(tile).toHaveTextContent('—');
    expect(tile).toHaveTextContent('Unknown');
    expect(tile).toHaveTextContent('Left to bill');
    const line = await screen.findByTestId('figures-hidden');
    expect(line).toHaveTextContent('1 figure unknown: Left to bill. A USD invoice needs reconciling.');
    expect(line.querySelector('a')).toHaveAttribute('href', '/finance/receivables');
  });

  it('unknown with keepWhenUnknown on a highlighted strip keeps the dash too', () => {
    render(<StatTiles tiles={[{ label: 'Left to bill', value: null, keepWhenUnknown: true, highlight: 'info', testId: 't' }, { label: 'Billed', value: 'Rp 1', highlight: 'info' }]} />);
    expect(screen.getByTestId('t')).toHaveTextContent('—');
    expect(screen.getByTestId('t')).toHaveTextContent('Unknown');
  });

  it('unknown without keepWhenUnknown in a scope: the tile is not drawn and the line says hidden', async () => {
    render(
      <MemoryRouter>
        <FigureScope>
          <FigureHiddenLine />
          <StatTiles tiles={[{ label: 'Margin', value: null, unavailableReason: 'your role cannot see prices', testId: 't' }, { label: 'Billed', value: 'Rp 1' }]} />
        </FigureScope>
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('t')).not.toBeInTheDocument();
    expect(await screen.findByTestId('figures-hidden')).toHaveTextContent('1 figure hidden: your role cannot see prices');
  });
});

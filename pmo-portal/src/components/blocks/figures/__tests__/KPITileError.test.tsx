import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { KPITileError } from '../KPITile';

afterEach(cleanup);

describe('KPITileError: a failed figure keeps its tile', () => {
  it('keeps icon, label and caption line, and the value slot says it could not load with Retry', () => {
    const onRetry = vi.fn();
    render(<KPITileError testId="tile" icon="dollar" tone="green" label="My contract value" caption="Delivery projects" onRetry={onRetry} />);
    const tile = screen.getByTestId('tile');
    expect(tile).toHaveTextContent('My contract value');
    expect(tile).toHaveTextContent('Could not be loaded');
    expect(tile.querySelector('svg')).not.toBeNull();
    expect(tile.textContent).not.toMatch(/Rp|\d/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('names the time limit when the read hit it', () => {
    render(<KPITileError testId="tile" label="Billed" cause="timeout" timeoutSeconds={20} onRetry={() => undefined} />);
    expect(screen.getByTestId('tile')).toHaveTextContent('No answer within 20 seconds');
  });
});

import { act, render as rtlRender } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { KPITile } from '../KPITile';

describe('KPITile: the failed value slot and the held failure', () => {
  const tile = (props: Record<string, unknown>) => (
    <MemoryRouter><KPITile tone="blue" icon="grid" label="Net profit" value="Rp 1" caption="Dec 2026" testId="t" {...props} /></MemoryRouter>
  );

  it('with onRetry, a failed tile keeps icon, label and caption line and shows no value', () => {
    const onRetry = vi.fn();
    rtlRender(tile({ error: true, onRetry }));
    const el = screen.getByTestId('t');
    expect(el).toHaveTextContent('Net profit');
    expect(el).toHaveTextContent('Could not be loaded');
    expect(el).not.toHaveTextContent('Dec 2026');
    expect(el.querySelector('[data-kpi-tile], span.border-t')).not.toBeNull();
    expect(el).not.toHaveTextContent('Rp 1');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('keeps the failure and shows "Trying again…" when the failed read goes back to loading', () => {
    const view = rtlRender(tile({ error: true, onRetry: () => undefined }));
    view.rerender(tile({ error: false, loading: true, value: null, onRetry: () => undefined }));
    expect(screen.getByRole('button', { name: 'Trying again…' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('t')).toHaveTextContent('Could not be loaded');
    expect(screen.queryByTestId('kpi-skeleton')).toBeNull();
    view.rerender(tile({ error: false, loading: false }));
    expect(screen.getByTestId('t')).toHaveTextContent('Rp 1');
  });

  it('names the tile in its caption after five seconds of loading', () => {
    vi.useFakeTimers();
    rtlRender(tile({ loading: true, value: null, caption: undefined }));
    expect(screen.getByTestId('t')).not.toHaveTextContent('Still loading');
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(screen.getByTestId('t')).toHaveTextContent('Still loading Net profit…');
    vi.useRealTimers();
  });
});

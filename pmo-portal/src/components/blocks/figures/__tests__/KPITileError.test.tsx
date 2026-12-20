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

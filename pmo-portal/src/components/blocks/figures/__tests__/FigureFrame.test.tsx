import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FigureFrame } from '../FigureFrame';

describe('FigureFrame', () => {
  it('keeps related labels and figures in a description list', () => {
    render(<FigureFrame data-testid="figures"><div><dt>Claimed</dt><dd>100</dd></div></FigureFrame>);
    const frame = screen.getByTestId('figures');
    expect(frame.tagName).toBe('DL');
    expect(frame).toHaveClass('rounded-md', 'border');
    expect(frame).toHaveTextContent('Claimed100');
  });

  it('provides a surfaced variant for a responsive details grid', () => {
    render(<FigureFrame surface className="grid grid-cols-2" data-testid="details"><div><dt>Warehouse</dt><dd>Central</dd></div></FigureFrame>);
    expect(screen.getByTestId('details')).toHaveClass('rounded-card', 'bg-card', 'p-4', 'grid-cols-2');
  });
});

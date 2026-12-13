import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DecisionNotice } from './DecisionNotice';

describe('DecisionNotice', () => {
  it('retains its decision frame when given placement classes', () => {
    render(<DecisionNotice tone="returned" title="Sent back" reason="Split delivery" className="mb-4" />);
    expect(screen.getByRole('status')).toHaveClass('mb-4', 'rounded-lg', 'border', 'bg-waiting-surface');
  });

  it.each(['returned', 'withdrawn'] as const)('announces the %s decision and its reason together', (tone) => {
    render(<DecisionNotice tone={tone} title="Decision · 12 Dec" reason="Please revise." data-testid="decision" />);
    const notice = screen.getByRole('status');
    expect(notice).toBe(screen.getByTestId('decision'));
    expect(notice).toHaveTextContent('Decision · 12 Dec');
    expect(notice).toHaveTextContent('Please revise.');
  });
});

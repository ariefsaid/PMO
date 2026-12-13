import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DecisionNotice, DecisionSurface } from './DecisionNotice';

describe('DecisionNotice', () => {
  it('announces a compact caution in its original paragraph', () => {
    render(<DecisionSurface as="p" tone="caution" role="status">The plan needs an update.</DecisionSurface>);
    const notice = screen.getByRole('status');
    expect(notice.tagName).toBe('P');
    expect(notice).toHaveClass('bg-warning-subtle', 'rounded-md', 'p-3');
  });

  it('keeps a neutral decision explanation as a paragraph', () => {
    render(<DecisionSurface as="p" tone="neutral" data-testid="explanation">The work order is issued.</DecisionSurface>);
    const explanation = screen.getByTestId('explanation');
    expect(explanation.tagName).toBe('P');
    expect(explanation).toHaveClass('bg-surface', 'rounded-lg');
  });

  it('keeps a roomy decision and its controls together', () => {
    render(<DecisionSurface tone="waiting" roomy data-testid="decision"><button>Return</button></DecisionSurface>);
    const panel = screen.getByTestId('decision');
    expect(panel).toHaveClass('rounded-xl', 'bg-waiting-surface', 'px-4');
    expect(panel).toContainElement(screen.getByRole('button', { name: 'Return' }));
  });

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

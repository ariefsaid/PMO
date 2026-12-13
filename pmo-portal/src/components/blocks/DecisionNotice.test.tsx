import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DecisionNotice } from './DecisionNotice';

describe('DecisionNotice', () => {
  it.each(['returned', 'withdrawn'] as const)('announces the %s decision and its reason together', (tone) => {
    render(<DecisionNotice tone={tone} title="Decision · 12 Dec" reason="Please revise." data-testid="decision" />);
    const notice = screen.getByRole('status');
    expect(notice).toBe(screen.getByTestId('decision'));
    expect(notice).toHaveTextContent('Decision · 12 Dec');
    expect(notice).toHaveTextContent('Please revise.');
  });
});

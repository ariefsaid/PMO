import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttentionRow, QueueSummary } from './AttentionRow';

describe('AttentionRow', () => {
  it('keeps queue counts and actions together in a waiting summary', () => {
    render(<QueueSummary tone="waiting" layout="split" data-testid="summary"><span>3 waiting</span><button>Review</button></QueueSummary>);
    const summary = screen.getByTestId('summary');
    expect(summary).toHaveClass('bg-waiting-surface', 'rounded-lg');
    expect(summary).toContainElement(screen.getByRole('button', { name: 'Review' }));
  });

  it('keeps its details and recovery action together', async () => {
    const retry = vi.fn();
    render(<AttentionRow><span>Week of 30 November</span><button onClick={retry}>Retry</button></AttentionRow>);
    expect(screen.getByText('Week of 30 November').parentElement).toContainElement(screen.getByRole('button', { name: 'Retry' }));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});

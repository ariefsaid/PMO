import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttentionRow, QueueSummary } from './AttentionRow';

describe('AttentionRow', () => {
  it('keeps a group of selected actions aligned together', () => {
    render(<AttentionRow justify="start" role="group" aria-label="Selected actions"><button>Download</button><button>Export</button></AttentionRow>);
    const row = screen.getByRole('group', { name: 'Selected actions' });
    expect(row).not.toHaveClass('justify-between');
    expect(row).toContainElement(screen.getByRole('button', { name: 'Export' }));
  });

  it('announces a recovery row and keeps its retry action', () => {
    render(<AttentionRow role="alert"><span>Options unavailable</span><button>Retry</button></AttentionRow>);
    expect(screen.getByRole('alert')).toContainElement(screen.getByRole('button', { name: 'Retry' }));
  });

  it('keeps an inline status and its action together', () => {
    render(<AttentionRow layout="inline" data-testid="inline"><span>Waiting</span><button>Confirm</button></AttentionRow>);
    expect(screen.getByTestId('inline')).toHaveClass('rounded-md', 'border', 'p-2.5');
    expect(screen.getByTestId('inline')).toContainElement(screen.getByRole('button', { name: 'Confirm' }));
  });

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

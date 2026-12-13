import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AttentionRow } from './AttentionRow';

describe('AttentionRow', () => {
  it('keeps its details and recovery action together', async () => {
    const retry = vi.fn();
    render(<AttentionRow><span>Week of 30 November</span><button onClick={retry}>Retry</button></AttentionRow>);
    expect(screen.getByText('Week of 30 November').parentElement).toContainElement(screen.getByRole('button', { name: 'Retry' }));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});

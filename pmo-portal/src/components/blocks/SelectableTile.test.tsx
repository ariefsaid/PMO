import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SelectableTile } from './SelectableTile';

describe('SelectableTile', () => {
  it('announces selection and lets the keyboard choose a queue item', async () => {
    const onSelect = vi.fn();
    const { rerender } = render(<SelectableTile selected={false} onClick={onSelect}>Purchase</SelectableTile>);
    const tile = screen.getByRole('button', { name: 'Purchase' });
    expect(tile).toHaveAttribute('aria-pressed', 'false');
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledOnce();
    rerender(<SelectableTile selected onClick={onSelect}>Purchase</SelectableTile>);
    expect(tile).toHaveAttribute('aria-pressed', 'true');
  });
});

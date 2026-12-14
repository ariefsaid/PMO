import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActiveContextFilter } from './ActiveContextFilter';

describe('ActiveContextFilter', () => {
  it('announces the active value and clears it on request', async () => {
    const onClear = vi.fn();
    render(<ActiveContextFilter label="Customer" value="Northwind" clearLabel="Clear customer filter" onClear={onClear} />);
    expect(screen.getByRole('status')).toHaveTextContent('Customer: Northwind');
    await userEvent.click(screen.getByRole('button', { name: 'Clear customer filter' }));
    expect(onClear).toHaveBeenCalledOnce();
  });
});

/** #1505 P8: received quantities name the line's actual unit when the line carries one, never a guessed unit. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { OdooReceiptQuantities } from './OdooReceiptQuantities';

const items = (unit?: string) => [{ name: 'Pump', quantity: 10, ...(unit === undefined ? {} : { unit }) }];

describe('OdooReceiptQuantities', () => {
  it('names the line unit beside the ordered quantity when the source carries one', () => {
    render(<OdooReceiptQuantities items={items('pcs')} value={{}} onChange={vi.fn()} />);
    expect(screen.getByRole('spinbutton', { name: 'Pump (ordered 10 pcs)' })).toBeInTheDocument();
  });

  it('does not invent a unit when the line has none and preserves the exact entered quantity', async () => {
    const onChange = vi.fn();
    render(<OdooReceiptQuantities items={items()} value={{}} onChange={onChange} />);
    const input = screen.getByRole('spinbutton', { name: 'Pump (ordered 10)' });
    expect(input).toBeInTheDocument();
    await userEvent.type(input, '6');
    expect(onChange).toHaveBeenCalledWith({ Pump: '6' });
  });
});

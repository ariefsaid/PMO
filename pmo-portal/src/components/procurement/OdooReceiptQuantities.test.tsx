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
    expect(screen.getByRole('textbox', { name: 'Pump (ordered 10 pcs)' })).toBeInTheDocument();
  });

  it('does not invent a unit when the line has none and preserves the exact entered quantity', async () => {
    const onChange = vi.fn();
    render(<OdooReceiptQuantities items={items()} value={{}} onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Pump (ordered 10)' });
    expect(input).toBeInTheDocument();
    await userEvent.type(input, '6');
    expect(onChange).toHaveBeenCalledWith({ Pump: '6' });
  });

  it.each([
    ['format', 'Enter the quantity in your number format, with at most 3 decimals.'],
    ['range', 'Enter a quantity above zero and no more than was ordered for Valve.'],
  ] as const)('shows a %s mistake at the field it belongs to', (reason, message) => {
    render(<OdooReceiptQuantities items={[...items(), { name: 'Valve', quantity: 4 }]} value={{ Valve: '1,000.5' }} onChange={vi.fn()} invalid={{ name: 'Valve', reason }} />);
    const valve = screen.getByRole('textbox', { name: /Valve/ });
    expect(valve).toBeInvalid();
    expect(valve).toHaveAccessibleDescription(message);
    expect(screen.getByRole('textbox', { name: /Pump/ })).toBeValid();
  });
});

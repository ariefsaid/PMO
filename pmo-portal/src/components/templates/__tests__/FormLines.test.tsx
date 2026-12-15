import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FormLine, FormLineControl, FormLineFigure, FormLines } from '../FormLines';
import { DrawerSection, DrawerTotals } from '../Drawer';
import { TextField } from '@/src/components/blocks/fields';

describe('FormLines', () => {
  it('keeps a line label, input and unit within the flexible control row', () => {
    render(<FormLineControl label="Concrete" unit="m3"><input aria-label="Concrete" /></FormLineControl>);
    const input = screen.getByRole('textbox', { name: 'Concrete' });
    const row = input.closest('label');
    expect(row).toHaveClass('min-w-0', 'max-w-full', 'grid');
    expect(row).toHaveTextContent('m3');
  });

  it('puts the column headings out of the accessibility tree and keeps the figure label for a phone', () => {
    const { container } = render(
      <FormLines columns="1fr 5rem" heads={[{ label: 'Item' }, { label: 'Qty', numeric: true }]}>
        <FormLine>
          <span>Cable tray</span>
          <FormLineFigure label="Amount">1,000</FormLineFigure>
        </FormLine>
      </FormLines>,
    );
    const heads = container.querySelector('[aria-hidden="true"]');
    expect(heads).toHaveTextContent('ItemQty');
    expect(screen.getByText('1,000')).toHaveClass('tabular-nums');
    expect(screen.getByText('Amount')).toBeInTheDocument();
  });
});

describe('DrawerSection and DrawerTotals', () => {
  it('shows a titled group and a totals block with the closing row marked', () => {
    render(
      <DrawerSection title="Amounts">
        <DrawerTotals rows={[{ label: 'Subtotal', value: '85,000' }, { label: 'Total', value: '94,350', strong: true }]} />
      </DrawerSection>,
    );
    expect(screen.getByRole('heading', { level: 3, name: 'Amounts' })).toBeInTheDocument();
    const total = screen.getByText('Total').closest('div') as HTMLElement;
    expect(within(total).getByText('94,350')).toHaveClass('tabular-nums');
    expect(total).toHaveClass('font-semibold');
  });
});

describe('TextField titleField', () => {
  it('keeps the label as the accessible name', () => {
    render(<TextField label="Category name" value="" onChange={() => {}} placeholder="Name" titleField />);
    expect(screen.getByLabelText('Category name')).toBeInTheDocument();
  });
});

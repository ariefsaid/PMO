import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { parseMoneyInputAtScale } from '@/src/lib/format';
import { NumberField } from './NumberField';

afterEach(() => resetActiveLocale());

describe('NumberField', () => {
  it('AC-WO-1 preserves valid open money drafts when the number locale changes in either direction', () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    const Harness = () => {
      const [amount, setAmount] = React.useState('150.000');
      return <NumberField label="Amount" localeAware value={amount} onChange={setAmount} />;
    };
    const { rerender } = render(<Harness />);
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    rerender(<Harness />);
    expect(screen.getByLabelText('Amount')).toHaveValue('150,000');

    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    rerender(<Harness />);
    expect(screen.getByLabelText('Amount')).toHaveValue('150.000');
  });
});

describe('NumberField: numeric, right-aligned tabular, decimal inputmode', () => {
  it('uses inputMode="decimal" and the tabular utility', () => {
    render(<NumberField label="Estimated value" value="" onChange={() => {}} />);
    const input = screen.getByLabelText('Estimated value');
    expect(input).toHaveAttribute('inputmode', 'decimal');
    expect(input.className).toContain('tabular');
  });

  it('renders a currency adornment when prefix is given, without breaking the label', () => {
    render(<NumberField label="Estimated value" value="4,820,000" onChange={() => {}} prefix="$" />);
    expect(screen.getByLabelText('Estimated value')).toHaveValue('4,820,000');
    expect(screen.getByText('$')).toBeInTheDocument();
  });
});

describe('NumberField: fires onChange', () => {
  it('keeps disabled amounts unchanged when a user attempts to type', async () => {
    const onChange = vi.fn();
    render(<NumberField label="Amount" value="125" onChange={onChange} disabled />);
    const input = screen.getByLabelText('Amount');
    await userEvent.type(input, '9');
    expect(input).toHaveValue('125');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('fires onChange with the raw typed value', async () => {
    const onChange = vi.fn();
    render(<NumberField label="Value" value="" onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('Value'), '5');
    expect(onChange).toHaveBeenCalledWith('5');
  });

  it('AC-PLC-009: groups locale-aware amount drafts and preserves an unfinished decimal', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    const Wrapper = () => {
      const [value, setValue] = React.useState('');
      return <NumberField label="Amount" value={value} onChange={setValue} localeAware />;
    };
    render(<Wrapper />);
    const input = screen.getByLabelText('Amount');
    fireEvent.change(input, { target: { value: '1234.' } });
    expect(input).toHaveValue('1,234.');
  });

  it('AC-PLC-009: keeps sequentially typed digits parseable after the first grouping separator', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    const Wrapper = () => {
      const [value, setValue] = React.useState('');
      return <NumberField label="Amount" value={value} onChange={setValue} localeAware />;
    };
    render(<Wrapper />);
    const input = screen.getByLabelText('Amount');

    await userEvent.type(input, '4820000');

    expect(input).toHaveValue('4,820,000');
    expect(parseMoneyInputAtScale(input.getAttribute('value') ?? '', 2)).toBe(4_820_000);
  });

  it('AC-W3-NUM-001: keeps a sequentially typed exponent draft parseable', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    const Wrapper = () => {
      const [value, setValue] = React.useState('');
      return <NumberField label="Amount" value={value} onChange={setValue} localeAware />;
    };
    render(<Wrapper />);
    const input = screen.getByLabelText('Amount');

    await userEvent.type(input, '1e5');

    expect(input).toHaveValue('1e5');
    expect(parseMoneyInputAtScale(input.getAttribute('value') ?? '', 2)).toBe(100_000);
  });

  it('AC-PLC-009: leaves malformed grouping pasted by the user for validation', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    const Wrapper = () => {
      const [value, setValue] = React.useState('');
      return <NumberField label="Amount" value={value} onChange={setValue} localeAware />;
    };
    render(<Wrapper />);
    const input = screen.getByLabelText('Amount');
    input.focus();

    await userEvent.paste('12,34');

    expect(input).toHaveValue('12,34');
    expect(parseMoneyInputAtScale(input.getAttribute('value') ?? '', 2)).toBeNull();
  });

  it('AC-PLC-009: preserves digits and caret position during a mid-string locale-aware edit', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    const Wrapper = () => {
      const [value, setValue] = React.useState('12,345');
      return <NumberField label="Amount" value={value} onChange={setValue} localeAware />;
    };
    render(<Wrapper />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    input.focus();
    input.setSelectionRange(1, 1);
    await userEvent.keyboard('9');
    expect(input).toHaveValue('192,345');
    expect(input.selectionStart).toBe(2);
  });

  it('AC-PLC-009: regroups the draft after a digit is backspaced so it stays parseable', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    const Wrapper = () => {
      const [value, setValue] = React.useState('1,234');
      return <NumberField label="Amount" value={value} onChange={setValue} localeAware />;
    };
    render(<Wrapper />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    input.focus();
    input.setSelectionRange(5, 5);

    await userEvent.keyboard('{Backspace}');

    expect(input).toHaveValue('123');
    expect(parseMoneyInputAtScale(input.value, 2)).toBe(123);
    expect(input.selectionStart).toBe(3);
  });

  it('AC-PLC-009: keeps the caret beside the edit after a mid-string backspace', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    const Wrapper = () => {
      const [value, setValue] = React.useState('12,345,678');
      return <NumberField label="Amount" value={value} onChange={setValue} localeAware />;
    };
    render(<Wrapper />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    input.focus();
    // Caret after the `4`: `12,34|5,678`.
    input.setSelectionRange(5, 5);

    await userEvent.keyboard('{Backspace}');

    expect(input).toHaveValue('1,235,678');
    expect(parseMoneyInputAtScale(input.value, 2)).toBe(1_235_678);
    // Four digits precede the caret (`1,23|5,678`).
    expect(input.selectionStart).toBe(4);
  });

  it('AC-PLC-009: regroups after a forward delete in the Indonesian convention', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    const Wrapper = () => {
      const [value, setValue] = React.useState('1.234,5');
      return <NumberField label="Amount" value={value} onChange={setValue} localeAware />;
    };
    render(<Wrapper />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    input.focus();
    input.setSelectionRange(0, 0);

    await userEvent.keyboard('{Delete}');

    expect(input).toHaveValue('234,5');
    expect(parseMoneyInputAtScale(input.value, 2)).toBe(234.5);
  });
});


describe('quantity suffix and phone shell', () => {
  it('shows a read-only unit beside the input and reserves space for it', () => {
    const { rerender } = render(<NumberField label="Quantity" value="12" onChange={() => {}} suffix="satuan" />);
    const input = screen.getByLabelText('Quantity');
    expect(screen.getByText('satuan')).toBeInTheDocument();
    expect(input).toHaveAccessibleDescription('satuan');
    rerender(<NumberField label="Quantity" value="12" onChange={() => {}} suffix="kg" />);
    expect(screen.getByText('kg')).toBeInTheDocument();
    expect(input).toHaveValue('12');
    expect(input.parentElement).toHaveClass('flex');
    expect(input).toHaveClass('min-w-0');
    expect(screen.getByText('kg')).not.toHaveClass('absolute');
    rerender(<NumberField label="Quantity" value="12" onChange={() => {}} suffix="E2E-UMETRES-SQUARED" />);
    expect(input).toHaveAccessibleDescription('E2E-UMETRES-SQUARED');
    expect(screen.getByText('E2E-UMETRES-SQUARED')).toHaveClass('break-all');
  });

  it('uses 44px and 16px at phone widths with desktop sizing restored', () => {
    render(<NumberField label="Quantity" value="" onChange={() => {}} />);
    const input = screen.getByLabelText('Quantity');
    expect(input.className).toContain('min-h-11');
    expect(input.className).toContain('text-base');
    expect(input.className).toContain('sm:min-h-[var(--control-height)]');
    expect(input.className).toContain('sm:text-control');
  });
  it('hides the helper from view but keeps it as the accessible description', () => {
    render(<NumberField label="Quantity" value="" onChange={() => {}} helper="Enter the quantity in bag." hideHelper />);
    const input = screen.getByLabelText('Quantity');
    expect(input).toHaveAccessibleDescription('Enter the quantity in bag.');
    expect(screen.getByText('Enter the quantity in bag.')).toHaveClass('sr-only');
  });
  it('with a unit inside the field, the focus ring surrounds the whole box and not the input alone', () => {
    render(<NumberField label="Quantity" value="" onChange={() => {}} suffix="kg" />);
    const input = screen.getByLabelText('Quantity');
    expect(input.className).toContain('focus-visible:outline-none');
    expect(input.parentElement?.className).toContain('focus-within:ring-2');
  });
});

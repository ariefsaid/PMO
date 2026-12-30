import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CurrencyAmountField, type CurrencyText } from './CurrencyAmountField';
import type { GoverningCurrency } from '@/src/hooks/useGoverningCurrency';

const text: CurrencyText = { loading: 'Currency loading', unavailable: 'Currency unavailable.', retry: 'Retry', other: 'Another currency', choose: 'Choose…', back: 'Use IDR', otherLabel: 'Currency' };
const Harness = ({ g, allowOther = false }: { g: GoverningCurrency; allowOther?: boolean }) => {
  const [v, setV] = useState(''); const [c, setC] = useState<string | null>(null);
  return <CurrencyAmountField label="Rate" value={v} onChange={setV} governing={g} chosen={c} onChoose={allowOther ? setC : undefined} text={text} />;
};

describe('CurrencyAmountField', () => {
  it('shows the governing currency as a fixed unit and offers no typing of it', () => {
    render(<Harness g={{ status: 'ready', currency: 'IDR', source: 'org' }} />);
    expect(screen.getByText('IDR')).toBeInTheDocument();
    expect(screen.queryByLabelText('Currency')).not.toBeInTheDocument();
  });
  it('writes the unit the way the form writes its other amounts', () => {
    render(<CurrencyAmountField label="Rate" value="" onChange={vi.fn()} governing={{ status: 'ready', currency: 'USD', source: 'org' }} text={text} formatUnit={() => '$'} />);
    expect(screen.getByText('$')).toBeInTheDocument();
  });
  it('keeps the typed amount while the source loads, and says why a save waits', async () => {
    render(<Harness g={{ status: 'loading' }} />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Rate' }), '1500');
    expect(screen.getByRole('textbox', { name: 'Rate' })).toHaveValue('1,500');
    expect(screen.getByText('Currency loading')).toBeInTheDocument();
  });
  it('a failed source offers a retry', async () => {
    const retry = vi.fn();
    render(<Harness g={{ status: 'error', retry }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalled();
  });
  it('another currency is a deliberate choice from the ISO list', async () => {
    render(<Harness g={{ status: 'ready', currency: 'IDR', source: 'org' }} allowOther />);
    await userEvent.click(screen.getByRole('button', { name: 'Another currency' }));
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'USD');
    expect(screen.getByLabelText('Currency')).toHaveValue('USD');
    expect(screen.getAllByText('USD').some((n) => n.tagName === 'SPAN')).toBe(true);
  });
  it('an existing record offers no other currency', () => {
    render(<Harness g={{ status: 'ready', currency: 'KWD', source: 'existing' }} allowOther />);
    expect(screen.queryByRole('button', { name: 'Another currency' })).not.toBeInTheDocument();
  });
});

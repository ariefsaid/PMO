/** #3175 — a new work order takes its tax rate and base from its project; the tax amount is calculated. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { WorkOrderLists } from '@/src/hooks/useWorkOrderLists';

const NONE: WorkOrderLists = { areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false };
vi.mock('@/src/hooks/useWorkOrderLists', () => ({ useWorkOrderLists: () => NONE }));
import WorkOrderFormModal from '../WorkOrderFormModal';
import type { WorkOrderProjectChoice } from '@/src/hooks/useWorkOrderProjectChoices';

const PPN: WorkOrderProjectChoice = {
  value: 'p1', label: 'Harbour fit-out', currency: 'IDR',
  tax: { treatment: 'exclusive', rate: 11, numerator: 11, denominator: 12 },
};
const FLAT: WorkOrderProjectChoice = {
  value: 'p2', label: 'Depot extension', currency: 'IDR',
  tax: { treatment: 'inclusive', rate: 10, numerator: 1, denominator: 1 },
};
const NO_TAX: WorkOrderProjectChoice = {
  value: 'p3', label: 'Office move', currency: 'IDR',
  tax: { treatment: null, rate: null, numerator: 1, denominator: 1 },
};
const onCreate = vi.fn();
const open = (options: WorkOrderProjectChoice[], lockedId?: string) =>
  render(<WorkOrderFormModal workOrder={null} currencySymbolPrefix="Rp" onClose={vi.fn()} onCreate={onCreate} project={{ options, lockedId }} />);
const create = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Create draft' }));
  await waitFor(() => expect(onCreate).toHaveBeenCalled());
  return onCreate.mock.calls[0][0];
};

beforeEach(() => { onCreate.mockReset().mockResolvedValue(undefined); });

describe('work-order form: tax basis from the project (#3175)', () => {
  it('exclusive: shows the project rate and base read-only, starts on its treatment, and calculates the tax (rounded half-up to cents)', async () => {
    open([PPN], 'p1');
    expect(screen.getByLabelText('Nominal tax rate (%)')).toHaveValue('11');
    expect(screen.getByLabelText('Nominal tax rate (%)')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Tax base (DPP)')).toHaveValue('11/12');
    expect(screen.getByLabelText('Tax base (DPP)')).toHaveAttribute('readonly');
    expect(screen.getByTestId('wo-tax-treatment')).toHaveValue('exclusive');
    await userEvent.type(screen.getByLabelText(/Title/), 'Phase 1');
    // 1,206 × 11% × 11/12 = 121.605 → 121.61
    await userEvent.type(screen.getByTestId('wo-order-value'), '1206');
    expect(screen.getByTestId('wo-tax-amount')).toHaveValue('121.61');
    expect(screen.getByTestId('wo-tax-amount')).toHaveAttribute('readonly');
    expect(await create()).toMatchObject({
      orderValue: 1206, taxTreatment: 'exclusive', taxAmount: 121.61,
      taxRate: 11, taxBaseNumerator: 11, taxBaseDenominator: 12,
    });
  });

  it('sends the project\'s currency, so a project in another currency than the organisation\'s can take a work order', async () => {
    open([PPN], 'p1');
    await userEvent.type(screen.getByLabelText(/Title/), 'Phase 1');
    await userEvent.type(screen.getByTestId('wo-order-value'), '1000');
    expect(await create()).toMatchObject({ currency: 'IDR' });
  });

  it('inclusive: the tax is extracted from the value at the project rate', async () => {
    open([FLAT], 'p2');
    expect(screen.getByTestId('wo-tax-treatment')).toHaveValue('inclusive');
    await userEvent.type(screen.getByLabelText(/Title/), 'Phase 1');
    // 1,100 × 0.1 / 1.1 = 100.00
    await userEvent.type(screen.getByTestId('wo-order-value'), '1100');
    expect(screen.getByTestId('wo-tax-amount')).toHaveValue('100');
    expect(await create()).toMatchObject({ orderValue: 1100, taxTreatment: 'inclusive', taxAmount: 100, taxRate: 10 });
  });

  it('the person may still say the value is the other treatment; the tax recalculates on the project rate', async () => {
    open([FLAT], 'p2');
    await userEvent.type(screen.getByTestId('wo-order-value'), '1000');
    await userEvent.selectOptions(screen.getByTestId('wo-tax-treatment'), 'exclusive');
    expect(screen.getByTestId('wo-tax-amount')).toHaveValue('100');
  });

  it('a project with no recorded tax keeps the manual path: no treatment chosen, rate editable, amount typed', async () => {
    open([NO_TAX], 'p3');
    expect(screen.getByTestId('wo-tax-treatment')).toHaveValue('');
    expect(screen.getByLabelText('Nominal tax rate (%)')).not.toHaveAttribute('readonly');
    expect(screen.queryByTestId('wo-tax-basis-override')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Title/), 'Phase 1');
    await userEvent.type(screen.getByTestId('wo-order-value'), '500');
    await userEvent.selectOptions(screen.getByTestId('wo-tax-treatment'), 'exclusive');
    await userEvent.type(screen.getByTestId('wo-tax-amount'), '0');
    expect(await create()).toMatchObject({ orderValue: 500, taxAmount: 0, taxRate: null, taxBaseNumerator: 1, taxBaseDenominator: 1 });
  });

  it('override: a different basis for this one order only through the explicit control, and it can be undone', async () => {
    open([PPN], 'p1');
    await userEvent.type(screen.getByLabelText(/Title/), 'Phase 1');
    await userEvent.type(screen.getByTestId('wo-order-value'), '1000');
    await userEvent.click(screen.getByRole('button', { name: 'Use a different tax basis for this order' }));
    const rate = screen.getByLabelText('Nominal tax rate (%)');
    expect(rate).not.toHaveAttribute('readonly');
    await userEvent.clear(rate);
    await userEvent.type(rate, '12');
    await userEvent.clear(screen.getByLabelText('Tax base (DPP)'));
    await userEvent.type(screen.getByLabelText('Tax base (DPP)'), '1');
    expect(screen.getByTestId('wo-tax-amount')).toHaveValue('120');

    await userEvent.click(screen.getByRole('button', { name: 'Use the project’s tax basis' }));
    expect(screen.getByLabelText('Nominal tax rate (%)')).toHaveValue('11');
    expect(screen.getByLabelText('Tax base (DPP)')).toHaveValue('11/12');
    expect(screen.getByTestId('wo-tax-amount')).toHaveValue('100.83');

    await userEvent.click(screen.getByRole('button', { name: 'Use a different tax basis for this order' }));
    await userEvent.clear(screen.getByLabelText('Nominal tax rate (%)'));
    await userEvent.type(screen.getByLabelText('Nominal tax rate (%)'), '12');
    expect(await create()).toMatchObject({ taxRate: 12, taxBaseNumerator: 11, taxBaseDenominator: 12, taxAmount: 110 });
  });

  it('choosing a project brings that project\'s basis and treatment', async () => {
    open([PPN, FLAT]);
    await userEvent.click(screen.getByRole('combobox', { name: /Project/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Depot extension/ }));
    expect(screen.getByLabelText('Nominal tax rate (%)')).toHaveValue('10');
    expect(screen.getByLabelText('Tax base (DPP)')).toHaveValue('1/1');
    expect(screen.getByTestId('wo-tax-treatment')).toHaveValue('inclusive');
  });
});

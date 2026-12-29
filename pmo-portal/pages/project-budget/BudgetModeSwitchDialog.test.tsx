import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BudgetLineItemRow } from '@/src/lib/db/budgets';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import BudgetModeSwitchDialog from './BudgetModeSwitchDialog';

describe('BudgetModeSwitchDialog', () => {
  it('requires a fiscal year for each line and submits the selected assignment', async () => {
    const confirm = vi.fn();
    const line = { id: 'l1', category: 'Labor', description: 'Engineering', budgeted_amount: 1000, fiscal_year: null } as BudgetLineItemRow;
    render(<FinanceI18nTestProvider><BudgetModeSwitchDialog open versionId="v1" currentMode="whole_project" lines={[line]} fiscalYearNames={['2026', '2027']} currency="USD" contextKey="unchanged" onConfirm={confirm} onCancel={() => {}} /></FinanceI18nTestProvider>);
    const button = screen.getByRole('button', { name: 'Switch to per-year' });
    expect(button).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Budget line review' })).toHaveAttribute('tabindex', '0');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiscal year for Engineering' }), '2027');
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ targetMode: 'per_year', assignments: [{ id: 'l1', fiscal_year: '2027' }] }));
  });
});

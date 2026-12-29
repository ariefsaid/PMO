import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import type { BudgetLineItemRow } from '@/src/lib/db/budgets';
import { fromPercents } from '@/src/lib/budget/budgetDistribution';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n } from '@/test/financeI18nTestInstance';
import DistributionGrid from './DistributionGrid';

const EN = { locale: 'en', numberLocale: 'en-US', timezone: 'UTC' };
const years = [
  { name: '2025', start: '2025-01-01', end: '2025-12-31' },
  { name: '2026', start: '2026-01-01', end: '2026-12-31' },
  { name: '2027', start: '2027-01-01', end: '2027-12-31' },
];
const baseLines = [{
  id: 'line-1',
  budget_version_id: 'v1',
  category: 'Labor',
  description: 'Developers',
  budgeted_amount: 100.01,
  actual_amount: 0,
  fiscal_year: null,
  org_id: 'org1',
}] as BudgetLineItemRow[];

function renderGrid(overrides: Partial<React.ComponentProps<typeof DistributionGrid>> = {}) {
  const onSave = vi.fn().mockResolvedValue(true);
  const view = render(
    <FinanceI18nTestProvider>
      <DistributionGrid
        versionId="v1"
        lines={baseLines}
        projectStart="2026-01-01"
        projectEnd="2026-12-31"
        fiscalYears={years}
        currency="USD"
        editorIdentity="user1:Finance"
        savedPlan={null}
        onSave={onSave}
        {...overrides}
      />
    </FinanceI18nTestProvider>,
  );
  return { ...view, onSave };
}

afterEach(async () => {
  resetActiveLocale();
  await financeTestI18n.changeLanguage('en');
});

describe('DistributionGrid (#1472 B1)', () => {
  it('keeps the desktop allocation inputs editable by keyboard', async () => {
    setActiveLocale(EN);
    const { onSave } = renderGrid();
    const user = userEvent.setup();
    const method = screen.getByRole('combobox', { name: 'Distribution method' });
    expect(method).toHaveClass('appearance-none');
    await user.selectOptions(method, 'percent_by_year');
    const grid = screen.getByRole('table', { name: 'Category fiscal-year distribution' });
    const custom = within(grid).getByRole('checkbox', { name: 'Use custom distribution for Labor' });
    await user.click(custom);
    expect(within(grid).getByRole('combobox', { name: 'Custom method for Labor' })).toHaveClass('appearance-none');
    await user.tab();
    expect(within(grid).getByRole('combobox', { name: 'Custom method for Labor' })).toHaveFocus();
    await user.tab();
    const input = within(grid).getByRole('textbox', { name: 'Labor input for 2026' });
    expect(input).toHaveAttribute('data-slot', 'input');
    expect(input).toHaveFocus();
    await user.keyboard('100');
    expect(input).toHaveValue('100');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('#2087 the sideways-scrolling grid is a named region the keyboard can reach', () => {
    setActiveLocale(EN);
    renderGrid();
    const region = screen.getByRole('region', { name: 'Category fiscal-year distribution' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toContainElement(screen.getByRole('table', { name: 'Category fiscal-year distribution' }));
  });

  it('keeps category totals and editable year allocations in stacked phone rows', async () => {
    setActiveLocale(EN);
    renderGrid();

    const phoneRows = await screen.findByTestId('budget-distribution-phone-rows');
    const row = within(phoneRows).getByRole('listitem');
    expect(row).toHaveTextContent('Labor');
    expect(row).toHaveTextContent('$100.01');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Distribution method' }), 'percent_by_year');
    await userEvent.click(within(row).getByRole('checkbox', { name: 'Use custom distribution for Labor' }));
    expect(within(row).getByRole('combobox', { name: 'Custom method for Labor' })).toHaveClass('appearance-none');
    await userEvent.click(within(row).getByText('Fiscal-year distribution'));
    const input = within(row).getByRole('textbox', { name: 'Labor input for 2026' });
    expect(input).toHaveAttribute('data-slot', 'input');
    await userEvent.type(input, '100');
    expect(input).toHaveValue('100');
  });

  it('previews exact cents and saves only after the operator confirms the reviewed snapshot', async () => {
    setActiveLocale(EN);
    const { onSave } = renderGrid();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Distribution method' }), 'percent_by_year');
    expect(screen.getByRole('textbox', { name: 'Shared input for 2026' })).toHaveAttribute('data-slot', 'input');
    await userEvent.type(screen.getByRole('textbox', { name: 'Shared input for 2026' }), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Preview distribution' }));

    const grid = screen.getByRole('table', { name: 'Category fiscal-year distribution' });
    expect(within(grid).getByRole('columnheader', { name: '2026' })).toBeInTheDocument();
    expect(within(grid).queryByRole('columnheader', { name: '2025' })).not.toBeInTheDocument();
    expect(within(grid).queryByRole('columnheader', { name: '2027' })).not.toBeInTheDocument();
    expect(within(grid).getAllByText('$100.01')).toHaveLength(4);
    expect(onSave).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Save reviewed distribution' }));
    const confirm = await screen.findByRole('dialog', { name: 'Save this distribution?' });
    expect(onSave).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Save distribution' }));

    expect(onSave).toHaveBeenCalledWith({
      method: 'percent_by_year',
      inputs: { '2026': '100' },
      categoryOverrides: {},
      basis: {
        projectStart: '2026-01-01',
        projectEnd: '2026-12-31',
        years: [{ name: '2026', start: '2026-01-01', end: '2026-12-31' }],
      },
      rows: [{ category: 'Labor', fiscal_year: '2026', ordinal: 0, amount: '100.01', method: 'percent_by_year', is_override: false }],
    }, [{ id: 'line-1', category: 'Labor', budgeted_amount: '100.01', fiscal_year: null }],
    // #3797: no saved distribution when it opened, so the copy it opened is "none yet" (the epoch)
    '1970-01-01T00:00:00Z');
  });

  it('invalidates a preview on source changes while preserving entered values for a fresh review', async () => {
    setActiveLocale(EN);
    const { onSave, rerender } = renderGrid();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Distribution method' }), 'percent_by_year');
    await userEvent.type(screen.getByRole('textbox', { name: 'Shared input for 2026' }), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Preview distribution' }));
    expect(screen.getByRole('button', { name: 'Save reviewed distribution' })).toBeInTheDocument();

    const changedLines = [{ ...baseLines[0], budgeted_amount: 125.01 }];
    rerender(
      <FinanceI18nTestProvider>
        <DistributionGrid
          versionId="v1"
          lines={changedLines}
          projectStart="2026-01-01"
          projectEnd="2026-12-31"
          fiscalYears={years}
          currency="USD"
          editorIdentity="user1:Finance"
          savedPlan={null}
          onSave={onSave}
        />
      </FinanceI18nTestProvider>,
    );

    expect(await screen.findByText(/source lines.*changed/i)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Shared input for 2026' })).toHaveValue('100');
    expect(screen.queryByRole('button', { name: 'Save reviewed distribution' })).not.toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('#3797 sends the save time of the distribution it opened, takes its own save as the new copy and not a colleague\'s', async () => {
    setActiveLocale(EN);
    const saved = (updatedAt: string) => ({
      method: 'percent_by_year' as const, inputs: { '2026': '100' }, categoryOverrides: {},
      basis: { projectStart: '2026-01-01', projectEnd: '2026-12-31', years: [{ name: '2026', start: '2026-01-01', end: '2026-12-31' }] },
      rows: [{ category: 'Labor' as const, fiscal_year: '2026', ordinal: 0, amount: '100.01', method: 'percent_by_year' as const, is_override: false }], updatedAt,
    });
    const onSave = vi.fn().mockResolvedValue(true);
    const grid = (savedPlan: ReturnType<typeof saved>) => (
      <FinanceI18nTestProvider>
        <DistributionGrid versionId="v1" lines={baseLines} projectStart="2026-01-01" projectEnd="2026-12-31" fiscalYears={years} currency="USD"
          editorIdentity="user1:Finance" savedPlan={savedPlan} onSave={onSave} />
      </FinanceI18nTestProvider>
    );
    const view = render(grid(saved('T1')));
    const saveReviewed = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Preview distribution' }));
      await userEvent.click(screen.getByRole('button', { name: 'Save reviewed distribution' }));
      const confirm = await screen.findByRole('dialog', { name: 'Save this distribution?' });
      await userEvent.click(within(confirm).getByRole('button', { name: 'Save distribution' }));
      await waitFor(() => expect(confirm).not.toBeInTheDocument());
    };
    await saveReviewed();
    expect(onSave.mock.lastCall?.[2]).toBe('T1');
    view.rerender(grid(saved('T2')));   // the read after our own save: the saved plan is now the copy we hold
    view.rerender(grid(saved('T3')));   // a colleague saved after that: the values on screen are still the copy of T2
    await saveReviewed();
    expect(onSave.mock.lastCall?.[2]).toBe('T2');
  });

  it('#3797 takes its own save as the new copy when the page reads it again before it reports the save', async () => {
    setActiveLocale(EN);
    const saved = (updatedAt: string) => ({
      method: 'percent_by_year' as const, inputs: { '2026': '100' }, categoryOverrides: {},
      basis: { projectStart: '2026-01-01', projectEnd: '2026-12-31', years: [{ name: '2026', start: '2026-01-01', end: '2026-12-31' }] },
      rows: [{ category: 'Labor' as const, fiscal_year: '2026', ordinal: 0, amount: '100.01', method: 'percent_by_year' as const, is_override: false }], updatedAt,
    });
    const onSave = vi.fn().mockResolvedValue(true);
    const grid = (savedPlan: ReturnType<typeof saved>) => (
      <FinanceI18nTestProvider>
        <DistributionGrid versionId="v1" lines={baseLines} projectStart="2026-01-01" projectEnd="2026-12-31" fiscalYears={years} currency="USD"
          editorIdentity="user1:Finance" savedPlan={savedPlan} onSave={onSave} />
      </FinanceI18nTestProvider>
    );
    const view = render(grid(saved('T1')));
    const saveReviewed = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Preview distribution' }));
      await userEvent.click(screen.getByRole('button', { name: 'Save reviewed distribution' }));
      const confirm = await screen.findByRole('dialog', { name: 'Save this distribution?' });
      await userEvent.click(within(confirm).getByRole('button', { name: 'Save distribution' }));
      await waitFor(() => expect(confirm).not.toBeInTheDocument());
    };
    onSave.mockImplementationOnce(async () => { view.rerender(grid(saved('T2'))); return true; });
    await saveReviewed();
    await saveReviewed();
    expect(onSave.mock.lastCall?.[2]).toBe('T2');
  });

  it('refuses to preview when a project span is not covered by the complete fiscal-year calendar', async () => {
    setActiveLocale(EN);
    renderGrid({
      projectStart: '2026-01-01',
      projectEnd: '2027-12-31',
      fiscalYears: [years[0], years[2]],
    });
    expect(screen.getByRole('status')).toHaveTextContent('The fiscal years do not cover the project dates. Check the project start and end dates');
    expect(screen.queryByRole('button', { name: 'Preview distribution' })).not.toBeInTheDocument();
  });

  it('keeps an unknown persisted plan distinct from absence and retries its read', async () => {
    setActiveLocale(EN);
    const onRetryRead = vi.fn();
    const onReadinessChange = vi.fn();
    renderGrid({ savedPlanError: true, onRetryRead, onReadinessChange });

    expect(screen.getByRole('alert')).toHaveTextContent(/couldn.t load the saved distribution/i);
    expect(screen.getByRole('button', { name: 'Retry saved distribution read' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Preview distribution' })).not.toBeInTheDocument();
    await waitFor(() => expect(onReadinessChange).toHaveBeenCalledWith({ versionId: 'v1', status: 'error' }));
    await userEvent.click(screen.getByRole('button', { name: 'Retry saved distribution read' }));
    expect(onRetryRead).toHaveBeenCalledTimes(1);
  });

  it('preserves entered overrides across a failed distribution read and its retry', async () => {
    setActiveLocale(EN);
    const { rerender, onSave } = renderGrid();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Distribution method' }), 'percent_by_year');
    await userEvent.type(screen.getByRole('textbox', { name: 'Shared input for 2026' }), '100');

    rerender(
      <FinanceI18nTestProvider>
        <DistributionGrid
          versionId="v1"
          lines={baseLines}
          projectStart="2026-01-01"
          projectEnd="2026-12-31"
          fiscalYears={years}
          currency="USD"
          editorIdentity="user1:Finance"
          savedPlan={null}
          savedPlanError
          onSave={onSave}
        />
      </FinanceI18nTestProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn't load the saved distribution/i);
    expect(screen.queryByRole('button', { name: 'Preview distribution' })).not.toBeInTheDocument();

    rerender(
      <FinanceI18nTestProvider>
        <DistributionGrid
          versionId="v1"
          lines={baseLines}
          projectStart="2026-01-01"
          projectEnd="2026-12-31"
          fiscalYears={years}
          currency="USD"
          editorIdentity="user1:Finance"
          savedPlan={null}
          onSave={onSave}
        />
      </FinanceI18nTestProvider>,
    );
    expect(screen.getByRole('textbox', { name: 'Shared input for 2026' })).toHaveValue('100');
  });

  it('associates invalid shared inputs with localized field errors', async () => {
    setActiveLocale(EN);
    renderGrid();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Distribution method' }), 'percent_by_year');
    const input = screen.getByRole('textbox', { name: 'Shared input for 2026' });
    await userEvent.type(input, 'Infinity');
    await userEvent.click(screen.getByRole('button', { name: 'Preview distribution' }));

    expect(input).toHaveAttribute('aria-invalid', 'true');
    const errorId = input.getAttribute('aria-describedby');
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId!)).toHaveTextContent(/enter a valid number/i);
    expect(screen.getByTestId('distribution-validation-summary')).toHaveTextContent(/enter a valid number/i);
  });

  it('reports each readiness transition so the parent can block activation while edits are unsaved', async () => {
    setActiveLocale(EN);
    const onReadinessChange = vi.fn();
    renderGrid({ onReadinessChange });
    await waitFor(() => expect(onReadinessChange).toHaveBeenCalledWith({ versionId: 'v1', status: 'absent' }));

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Distribution method' }), 'percent_by_year');
    await userEvent.type(screen.getByRole('textbox', { name: 'Shared input for 2026' }), '100');
    await waitFor(() => expect(onReadinessChange).toHaveBeenCalledWith({ versionId: 'v1', status: 'dirty' }));
  });

  it('localizes validation errors in Indonesian', async () => {
    await financeTestI18n.changeLanguage('id');
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    renderGrid();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Metode alokasi' }), 'percent_by_year');
    const input = screen.getByRole('textbox', { name: 'Masukan bersama untuk 2026' });
    await userEvent.type(input, '-1');

    expect(screen.getByTestId('distribution-validation-summary')).toHaveTextContent(/Masukkan nol atau angka positif untuk 2026/i);
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('loads canonical saved decimals into the active locale without marking a current plan stale', async () => {
    await financeTestI18n.changeLanguage('id');
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    const basisYears = years.slice(1);
    const result = fromPercents('100.01', ['50.5', '49.5'], basisYears);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const savedPlan = {
      method: 'percent_by_year' as const,
      inputs: { '2026': '50.5', '2027': '49.5' },
      categoryOverrides: {},
      basis: { projectStart: '2026-01-01', projectEnd: '2027-12-31', years: basisYears },
      rows: result.rows.map((row, ordinal) => ({ category: 'Labor' as const, fiscal_year: row.year, ordinal, amount: row.amount, method: 'percent_by_year' as const, is_override: false })),
    };
    const onReadinessChange = vi.fn();
    renderGrid({ projectEnd: '2027-12-31', savedPlan, onReadinessChange });

    await waitFor(() => expect(onReadinessChange).toHaveBeenCalledWith({ versionId: 'v1', status: 'current' }));
    expect(screen.getByRole('textbox', { name: 'Masukan bersama untuk 2026' })).toHaveValue('50,5');
    expect(screen.getByRole('textbox', { name: 'Masukan bersama untuk 2027' })).toHaveValue('49,5');
  });
});

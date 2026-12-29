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

describe("project tax setup", () => {
  it("AC-SPKT-001 blocks missing setup and links to the project", async () => {
    open([NO_TAX], "p3");
    expect(screen.getByRole("link", { name: /project tax setup/i })).toHaveAttribute("href", "/projects/p3?edit=contract-value");
    expect(screen.queryByTestId("wo-tax-treatment")).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Title/), "Phase 1");
    await userEvent.type(screen.getByTestId("wo-order-value"), "500");
    expect(screen.getByRole("button", { name: "Create draft" })).toBeDisabled();
  });
  it.each([[PPN, 1206, 121.61], [FLAT, 1100, 100], [{...PPN, tax: {...PPN.tax!, rate: 0}}, 500, 0]] as const)("AC-SPKT-002 inherits configured facts including zero %#", async (p, value, tax) => {
    open([p], p.value);
    expect(screen.getByTestId("wo-tax-treatment")).toHaveValue(p.tax!.treatment);
    expect(screen.queryByLabelText("Nominal tax rate (%)")).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Title/), "Phase 1");
    await userEvent.type(screen.getByTestId("wo-order-value"), String(value));
    expect(await create()).toMatchObject({taxTreatment: p.tax!.treatment, taxRate: p.tax!.rate, taxAmount: tax, currency: p.currency});
  });
  it('AC-SPKT-007 records an inclusive PO under an exclusive project', async () => {
    open([PPN], 'p1');
    await userEvent.type(screen.getByLabelText(/Title/), 'Inclusive PO');
    await userEvent.type(screen.getByTestId('wo-order-value'), '1321');
    await userEvent.selectOptions(screen.getByTestId('wo-tax-treatment'), 'inclusive');
    expect(await create()).toMatchObject({orderValue: 1321, taxTreatment: 'inclusive', taxRate: 11, taxAmount: 121, taxBaseNumerator: 11, taxBaseDenominator: 12});
  });
  it('AC-SPKT-008 deliberately overrides and restores the order basis', async () => {
    open([PPN], 'p1');
    await userEvent.type(screen.getByLabelText(/Title/), 'Different basis');
    await userEvent.type(screen.getByTestId('wo-order-value'), '1200');
    await userEvent.click(screen.getByTestId('wo-tax-basis-override'));
    await userEvent.clear(screen.getByLabelText('Tax base (DPP)'));
    await userEvent.type(screen.getByLabelText('Tax base (DPP)'), '1');
    expect(await create()).toMatchObject({taxRate: 11, taxAmount: 132, taxBaseNumerator: 1, taxBaseDenominator: 1});
    onCreate.mockClear();
    await userEvent.click(screen.getByTestId('wo-tax-basis-override'));
    expect(await create()).toMatchObject({taxAmount: 121, taxBaseNumerator: 11, taxBaseDenominator: 12});
  });
  it.each(['abc', '11/', '12/11'])('#3351 explains an unreadable tax base %s on its field and keeps Create disabled', async (typed) => {
    open([PPN], 'p1');
    await userEvent.type(screen.getByLabelText(/Title/), 'Different basis');
    await userEvent.type(screen.getByTestId('wo-order-value'), '1200');
    await userEvent.click(screen.getByTestId('wo-tax-basis-override'));
    const base = screen.getByLabelText('Tax base (DPP)');
    expect(base).not.toHaveAccessibleDescription(/Use a positive fraction/);
    await userEvent.clear(base);
    await userEvent.type(base, typed);
    expect(base).toBeInvalid();
    expect(base).toHaveAccessibleDescription(/Use a positive fraction no greater than 1, such as 11\/12\./);
    expect(screen.getByRole('button', { name: 'Create draft' })).toBeDisabled();
    await userEvent.clear(base);
    await userEvent.type(base, '1');
    expect(base).toBeValid();
    expect(screen.getByRole('button', { name: 'Create draft' })).toBeEnabled();
  });
  it("AC-SPKT-003 refreshes delayed and updated project facts without losing title", async () => {
    const props = {workOrder: null, currencySymbolPrefix: "Rp", onClose: vi.fn(), onCreate};
    const view = render(<WorkOrderFormModal {...props} project={{options: [], lockedId: "p1"}} />);
    await userEvent.type(screen.getByLabelText(/Title/), "Keep me");
    await userEvent.type(screen.getByTestId("wo-order-value"), "1100");
    view.rerender(<WorkOrderFormModal {...props} project={{options: [{...FLAT, value: "p1"}], lockedId: "p1"}} />);
    expect(screen.getByRole("button", {name: "Create draft"})).toBeEnabled();
    view.rerender(<WorkOrderFormModal {...props} project={{options: [{...NO_TAX, value: "p1"}], lockedId: "p1"}} />);
    expect(screen.getByRole("button", {name: "Create draft"})).toBeDisabled();
    expect(screen.getByLabelText(/Title/)).toHaveValue("Keep me");
  });
  it("AC-SPKT-003 clears basis when switching to an unconfigured project", async () => {
    open([PPN, NO_TAX]);
    await userEvent.click(screen.getByRole("combobox", {name: /Project/}));
    await userEvent.click(await screen.findByRole("option", {name: /Harbour/}));
    await userEvent.type(screen.getByLabelText(/Title/), "Phase 1");
    await userEvent.type(screen.getByTestId("wo-order-value"), "1206");
    expect(screen.getByRole("button", {name: "Create draft"})).toBeEnabled();
    await userEvent.click(screen.getByRole("combobox", {name: /Project/}));
    await userEvent.click(await screen.findByRole("option", {name: /Office move/}));
    expect(screen.getByRole("button", {name: "Create draft"})).toBeDisabled();
  });
});

describe('refresh project setup', () => {
  it('AC-SPKT-005 preserves draft fields through a pending refresh and displays updated tax', async () => {
    let finish!: () => void;
    const refresh = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const props = {workOrder: null, currencySymbolPrefix: 'Rp', onClose: vi.fn(), onCreate};
    const view = render(<WorkOrderFormModal {...props} project={{options: [NO_TAX], lockedId: 'p3', refresh}} />);
    await userEvent.type(screen.getByLabelText(/Title/), 'Keep draft');
    await userEvent.type(screen.getByTestId('wo-order-value'), '1206');
    await userEvent.click(screen.getByRole('button', {name: 'Refresh project tax'}));
    expect(screen.getByRole('button', {name: 'Refreshing project tax…'})).toBeDisabled();
    expect(screen.getByRole('button', {name: 'Create draft'})).toBeDisabled();
    finish();
    view.rerender(<WorkOrderFormModal {...props} project={{options: [{...PPN, value: 'p3'}], lockedId: 'p3', refresh}} />);
    await waitFor(() => expect(screen.getByRole('button', {name: 'Create draft'})).toBeEnabled());
    expect(screen.getByLabelText(/Title/)).toHaveValue('Keep draft');
    expect(await create()).toMatchObject({taxAmount: 121.61});
  });
  it('AC-SPKT-006 keeps a retryable refresh error and entered draft intact', async () => {
    const refresh = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    open([NO_TAX], 'p3').rerender(<WorkOrderFormModal workOrder={null} currencySymbolPrefix="Rp" onClose={vi.fn()} onCreate={onCreate} project={{options: [NO_TAX], lockedId: 'p3', refresh}} />);
    await userEvent.type(screen.getByLabelText(/Title/), 'Keep draft');
    await userEvent.click(screen.getByRole('button', {name: 'Refresh project tax'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not refresh project tax. Try again.');
    expect(screen.getByLabelText(/Title/)).toHaveValue('Keep draft');
    expect(screen.getByRole('button', {name: 'Create draft'})).toBeDisabled();
    await userEvent.click(screen.getByRole('button', {name: 'Refresh project tax'}));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('Could not refresh project tax. Try again.')).not.toBeInTheDocument());
  });
});

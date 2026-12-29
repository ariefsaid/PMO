import { describe, expect, it, vi } from 'vitest';
import { optionNames, pickOption } from '@/src/test/pickCombobox';
import React from 'react';
import { render, screen, within, waitFor, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { BoqItemRow } from '@/src/lib/db/progressBilling';
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ connected: false, loadOptions: vi.fn() }) }));
import BoqItemFormModal from '../BoqItemFormModal';
import ProgressAssessmentModal from '../ProgressAssessmentModal';
import WorkOrderLinesModal from '../WorkOrderLinesModal';
import WorkOrderAcceptanceModal from '../WorkOrderAcceptanceModal';
import type { WorkOrderAcceptanceWithLines } from '@/src/lib/db/workOrderAcceptances';
import type { ProjectDocumentRow } from '@/src/lib/db/documents';
import type { ContractLineFacts } from '@/src/lib/progressBilling';
import type { WorkOrderLineRow } from '@/src/lib/db/workOrderAcceptances';

/**
 * AC-CQ-014 — the contract-quantity dialogs (ADR-0091): BoQ line basis, percent assessment, allocation,
 * claim pre-fill and BAST preparation. Synthetic data only.
 */
describe('AC-CQ-014 BoqItemFormModal earning basis', () => {
  function renderForm(item: BoqItemRow | null = null) {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ToastProvider><BoqItemFormModal item={item} currencySymbolPrefix="Rp" onClose={vi.fn()} onSave={onSave} onError={vi.fn()} /></ToastProvider>);
    return { onSave, user: userEvent.setup() };
  }
  const base = async (user: ReturnType<typeof userEvent.setup>, unit: string) => {
    await user.type(screen.getByLabelText(/Item code/), 'LINE-1');
    await user.type(screen.getByLabelText(/Description/), 'Synthetic line');
    await user.type(screen.getByLabelText(/^Unit/), unit);
    await user.type(screen.getByLabelText(/Rate/), '50000');
  };
  const basis = () => screen.getByLabelText(/Earned by/) as HTMLSelectElement;

  it('AC-CQ-014 a unit-priced unit defaults to unit rate and sends its quantity', async () => {
    const { onSave, user } = renderForm();
    await base(user, 'km');
    await user.type(screen.getByLabelText(/^Quantity/), '1900');
    expect(basis().value).toBe('unit_rate');
    await user.click(screen.getByRole('button', { name: 'Save line' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ unit: 'km', quantity: 1900, earningBasis: 'unit_rate', lineNo: null }));
  });

  it('AC-CQ-014 a lot unit defaults to lump sum, hides the quantity and sends exactly 1', async () => {
    const { onSave, user } = renderForm();
    await base(user, 'Lot');
    expect(basis().value).toBe('lump_sum');
    expect(screen.queryByLabelText(/^Quantity/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save line' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ unit: 'Lot', quantity: 1, earningBasis: 'lump_sum' }));
  });

  it('AC-CQ-014 an explicit basis choice survives later unit edits', async () => {
    const { onSave, user } = renderForm();
    await base(user, 'lot');
    await user.selectOptions(basis(), 'unit_rate');
    expect(screen.getByLabelText(/^Quantity/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Unit/), 's');
    expect(basis().value).toBe('unit_rate');
    await user.type(screen.getByLabelText(/^Quantity/), '3');
    await user.click(screen.getByRole('button', { name: 'Save line' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ earningBasis: 'unit_rate', quantity: 3 }));
  });

  it('AC-CQ-014 the optional line number is sent as a whole number and edit keeps the stored basis', async () => {
    const { onSave, user } = renderForm({
      id: 'b1', org_id: 'o', project_id: 'p', earning_basis: 'lump_sum', line_no: 7, import_key: null, item_code: 'SITE',
      description: 'Site works', unit: 'item', quantity: 1, rate: 1000, created_at: '',
    } as BoqItemRow);
    expect(basis().value).toBe('lump_sum');
    expect(screen.getByLabelText(/Line no/)).toHaveValue('7');
    await user.click(screen.getByRole('button', { name: 'Save line' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ earningBasis: 'lump_sum', quantity: 1, lineNo: 7 }));
  });

  it('AC-CQ-014 a non-integer line number is refused', async () => {
    const { onSave, user } = renderForm();
    await base(user, 'km');
    await user.type(screen.getByLabelText(/^Quantity/), '1');
    await user.type(screen.getByLabelText(/Line no/), '1.5');
    await user.click(screen.getByRole('button', { name: 'Save line' }));
    expect((await screen.findAllByText('Enter a whole line number, or leave it blank')).length).toBeGreaterThan(0);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('AC-CQ-014 ProgressAssessmentModal lump-sum percent', () => {
  const line = (id: string, code: string, unit: string, basis: 'unit_rate' | 'lump_sum') =>
    ({ id, org_id: 'o', project_id: 'p', earning_basis: basis, line_no: null, import_key: null, item_code: code,
      description: `${code} work`, unit, quantity: basis === 'lump_sum' ? 1 : 10, rate: 1000, created_at: '' }) as BoqItemRow;
  const BOQ = [line('u1', 'SURVEY', 'km', 'unit_rate'), line('l1', 'MOBILISE', 'lot', 'lump_sum')];
  function renderModal(assessed: Record<string, number> = {}) {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ToastProvider><ProgressAssessmentModal boqItems={BOQ} assessedByBoqItem={assessed} defaultMonth="2026-10"
      onClose={vi.fn()} onSave={onSave} onError={vi.fn()} /></ToastProvider>);
    return { onSave, user: userEvent.setup() };
  }
  const submit = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Save progress' }));

  it('AC-CQ-014 a lump-sum line asks for percent and shows the stored fraction as percent', () => {
    renderModal({ l1: 0.4 });
    expect(screen.getByLabelText(/MOBILISE.*% done to date/)).toHaveValue('40');
    expect(screen.getByLabelText(/SURVEY.*done to date \(km\)/)).toHaveValue('');
  });

  it('AC-CQ-014 40.0 percent is sent as the 0.400 fraction and unit-rate lines keep quantities', async () => {
    const { onSave, user } = renderModal();
    await user.type(screen.getByLabelText(/MOBILISE/), '40.0');
    await user.type(screen.getByLabelText(/SURVEY —/), '2.5');
    await submit(user);
    expect(onSave).toHaveBeenCalledWith({
      month: '2026-10-01',
      quantities: [{ boqItemId: 'u1', quantityToDate: 2.5 }, { boqItemId: 'l1', quantityToDate: 0.4 }],
      note: null,
    });
  });

  it('AC-CQ-014 40.1 percent maps to 0.401 without float noise', async () => {
    const { onSave, user } = renderModal();
    await user.type(screen.getByLabelText(/MOBILISE/), '40.1');
    await submit(user);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      quantities: expect.arrayContaining([{ boqItemId: 'l1', quantityToDate: 0.401 }]),
    }));
  });

  it('AC-CQ-014 100 percent is sent as 1', async () => {
    const { onSave, user } = renderModal();
    await user.type(screen.getByLabelText(/MOBILISE/), '100');
    await submit(user);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      quantities: expect.arrayContaining([{ boqItemId: 'l1', quantityToDate: 1 }]),
    }));
  });

  it.each(['40.01', '100.1', '-1'])('AC-CQ-014 %s percent is refused', async (value) => {
    const { onSave, user } = renderModal();
    await user.type(screen.getByLabelText(/MOBILISE/), value);
    await submit(user);
    expect((await screen.findAllByText('Enter a percentage from 0 to 100 with at most 1 decimal place')).length).toBeGreaterThan(0);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('AC-CQ-014 WorkOrderLinesModal allocation editor', () => {
  const line = (id: string, code: string, unit: string, quantity: number) =>
    ({ id, org_id: 'o', project_id: 'p', earning_basis: 'unit_rate', line_no: null, import_key: null, item_code: code,
      description: `${code} work`, unit, quantity, rate: 50000, created_at: '' }) as BoqItemRow;
  const BOQ = [line('b1', 'SURVEY', 'km', 1900), line('b2', 'STATION', 'unit', 5)];
  const facts = (id: string, balance: number): ContractLineFacts => ({
    boqItemId: id, earningBasis: 'unit_rate', lineNo: null, orderedQuantity: 0, acceptedQuantity: 0, closedFinal: 0,
    earnedQuantity: 0, contractBalance: balance, allocations: [],
  });
  const FACTS = [facts('b1', 900), facts('b2', 5)];
  const own: WorkOrderLineRow = { id: 'l1', org_id: 'o', work_order_id: 'wo-1', boq_item_id: 'b1', quantity: 1000, created_at: '' };
  const WO = { id: 'wo-1', wo_number: 'WO-001', title: 'Phase 1', status: 'Issued' };

  function renderModal(over: Partial<React.ComponentProps<typeof WorkOrderLinesModal>> = {}) {
    const fns = {
      onCreate: vi.fn().mockResolvedValue(undefined), onUpdate: vi.fn().mockResolvedValue(undefined),
      onDelete: vi.fn().mockResolvedValue(undefined), onError: vi.fn(), onClose: vi.fn(),
    };
    render(<ToastProvider><WorkOrderLinesModal workOrder={WO} boqItems={BOQ} contractLines={FACTS} allocations={[own]} canEdit
      {...fns} {...over} /></ToastProvider>);
    return { ...fns, user: userEvent.setup() };
  }
  type User = ReturnType<typeof userEvent.setup>;
  const openOrder = (user: User) => user.click(screen.getByRole('tab', { name: /On this work order/ }));
  /** The first tab: type a quantity in the result row and press Add. */
  const addLine = async (user: User, code: string, quantity: string) => {
    await user.type(screen.getByLabelText(new RegExp(`${code} —`)), quantity);
    await user.click(screen.getByRole('button', { name: `Add ${code}` }));
  };

  it('AC-CQ-014 waits for an allocation save before allowing Done, and a second press sends nothing twice', async () => {
    let finish!: () => void;
    const onCreate = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { user, onClose } = renderModal({ allocations: [], onCreate });
    await addLine(user, 'SURVEY', '1000');
    const save = screen.getByRole('button', { name: 'Save 1 change' });
    await user.click(save);
    expect(onCreate).toHaveBeenCalledWith('b1', 1000);
    expect(save).toBeDisabled();
    await user.click(save);
    // Enter in a field submits the form even though the button is disabled.
    fireEvent.submit(save.closest('form')!);
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    finish();
    const done = await screen.findByRole('button', { name: 'Done' });
    await waitFor(() => expect(done).toBeEnabled());
    await user.click(done);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('AC-CQ-014 each line shows its contract balance and this order\'s quantity', async () => {
    const { user } = renderModal();
    // First tab: a line already on the order has no second field, it says so.
    expect(screen.getByTestId('lines-result-b1')).toHaveTextContent('Already on this work order · 1,000 km');
    expect(screen.getByLabelText(/STATION —/)).toHaveValue('');
    expect(screen.getByTestId('lines-balance-b1')).toHaveTextContent('900');
    expect(screen.getByTestId('lines-balance-b2')).toHaveTextContent('5');
    await openOrder(user);
    expect(screen.getByLabelText(/SURVEY —/)).toHaveValue('1,000');
    expect(screen.queryByLabelText(/STATION —/)).not.toBeInTheDocument();
  });

  it('AC-CQ-014 one Save creates a new allocation and updates an existing one, one call each', async () => {
    const { onCreate, onUpdate, user } = renderModal();
    await addLine(user, 'STATION', '2');
    await openOrder(user);
    const survey = screen.getByLabelText(/SURVEY —/);
    await user.clear(survey);
    await user.type(survey, '950');
    expect(onCreate).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save 2 changes' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('l1', 950));
    expect(onCreate).toHaveBeenCalledWith('b2', 2);
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it('AC-CQ-014 over-ordering is warned in words but still saves', async () => {
    const { onCreate, user } = renderModal();
    await user.type(screen.getByLabelText(/STATION —/), '6');
    expect(screen.getByText(/Over-ordered by 1 unit/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add STATION' }));
    await openOrder(user);
    expect(screen.getByText(/Over-ordered by 1 unit/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith('b2', 6));
  });

  it('AC-CQ-014 an Issued order\'s own allocation counts as available to itself', async () => {
    const { user } = renderModal();
    await openOrder(user);
    const survey = screen.getByLabelText(/SURVEY —/);
    await user.clear(survey);
    await user.type(survey, '1,900');
    expect(screen.queryByText(/Over-ordered/)).not.toBeInTheDocument();
  });

  const withAccepted = (accepted: number | null) => [
    { ...facts('b1', 900), allocations: [{ workOrderId: 'wo-1', boqItemId: 'b1', quantity: 1000, claimedQuantity: 0, acceptedQuantity: accepted, final: false }] },
    facts('b2', 5),
  ];

  it('XP4R-001 a quantity below the latest confirmed acceptance is refused without a call; equal is allowed', async () => {
    const { onUpdate, user } = renderModal({ contractLines: withAccepted(400) });
    await openOrder(user);
    expect(screen.getByText(/A confirmed BAST accepted 400 km: the lower limit/)).toBeInTheDocument();
    const survey = screen.getByLabelText(/SURVEY —/);
    await user.clear(survey);
    await user.type(survey, '399');
    await user.click(screen.getByRole('button', { name: 'Save 1 change' }));
    const surveyLine = survey.closest('li');
    expect(surveyLine).not.toBeNull();
    expect(await within(surveyLine!).findByText(/already accepted 400 km\. The allocation cannot go below it\./)).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
    await user.clear(survey);
    await user.type(survey, '400');
    await user.click(screen.getByRole('button', { name: 'Save 1 change' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('l1', 400));
  });

  it('XP4R-001 an allocation with a confirmed acceptance cannot be removed; without one it can', async () => {
    const { user } = renderModal({ contractLines: withAccepted(400) });
    await openOrder(user);
    expect(screen.getByRole('button', { name: 'Remove SURVEY' })).toBeDisabled();
    cleanup();
    const second = renderModal({ contractLines: withAccepted(null) });
    await openOrder(second.user);
    expect(screen.getByRole('button', { name: 'Remove SURVEY' })).toBeEnabled();
  });

  it.each(['0', '1.2345', ''])('AC-CQ-014 a quantity of "%s" is refused without a call', async (value) => {
    const { onCreate, onUpdate, user } = renderModal();
    if (value) await user.type(screen.getByLabelText(/STATION —/), value);
    await user.click(screen.getByRole('button', { name: 'Add STATION' }));
    // An empty field stages nothing. Any other text is checked when everything is saved.
    if (value) await user.click(await screen.findByRole('button', { name: 'Save 1 change' }));
    expect(await screen.findByText('Enter a quantity above 0 with at most 3 decimal places, for example 225.9')).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('AC-CQ-014 a refused save stays on the row with the typed value and the server wording', async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error('this work order is closed'));
    const { onError, user } = renderModal({ onCreate });
    await addLine(user, 'STATION', '2');
    await user.click(screen.getByRole('button', { name: 'Save 1 change' }));
    // findAllByRole resolves on the FIRST alert present; wait for the one that carries the line's error.
    const dialogError = await waitFor(() => {
      const node = screen.getAllByRole('alert').find((n) => n.textContent?.includes('STATION'));
      expect(node).toBeDefined();
      return node as HTMLElement;
    });
    expect(dialogError).toHaveTextContent('closed');
    expect(screen.getByLabelText(/STATION —/)).toHaveValue('2');
    expect(screen.getByText('Failed to save')).toBeInTheDocument();
    expect(onError).toHaveBeenCalled();
  });

  it('AC-CQ-014 removing an allocation asks first, then deletes that row only', async () => {
    const { onDelete, user } = renderModal();
    await openOrder(user);
    await user.click(screen.getByRole('button', { name: 'Remove SURVEY' }));
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove allocation' }));
    expect(onDelete).toHaveBeenCalledWith('l1');
  });

  it.each([
    ['without permission', { canEdit: false }],
    ['on a closed work order', { workOrder: { ...WO, status: 'Closed' } }],
  ])('AC-CQ-014 %s the editor is read-only', (_name, over) => {
    renderModal(over as never);
    expect(screen.getByTestId('lines-readonly-b1')).toHaveTextContent('1,000');
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText(/STATION/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Save|Add) / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument();
  });
});

describe('AC-CQ-014 WorkOrderAcceptanceModal (BAST preparation)', () => {
  const line = (id: string, code: string, unit: string, basis: 'unit_rate' | 'lump_sum', quantity: number) =>
    ({ id, org_id: 'o', project_id: 'p', earning_basis: basis, line_no: null, import_key: null, item_code: code,
      description: `${code} work`, unit, quantity, rate: 50000, created_at: '' }) as BoqItemRow;
  const BOQ = [line('b1', 'SURVEY', 'km', 'unit_rate', 1900), line('b2', 'MOBILISE', 'lot', 'lump_sum', 1), line('b3', 'UNUSED', 'unit', 'unit_rate', 5)];
  const al = (id: string, boq: string, quantity: number): WorkOrderLineRow => ({ id, org_id: 'o', work_order_id: 'wo-1', boq_item_id: boq, quantity, created_at: '' });
  const ALLOC = [al('l1', 'b1', 1000), al('l2', 'b2', 1)];
  const WO = { id: 'wo-1', wo_number: 'WO-001', title: 'Phase 1', status: 'Issued' };
  const doc = (id: string, over: Partial<ProjectDocumentRow> = {}) =>
    ({ id, org_id: 'o', project_id: 'p1', code: null, category: 'Report', title: `Doc ${id}`, revision: 'A', status: 'Issued', doc_date: null, author_id: null, file_path: `docs/${id}.pdf`, created_at: '', ...over }) as ProjectDocumentRow;
  const DOCS = [doc('d1', { title: 'Signed BAST 1' }), doc('d2', { title: 'Draft memo', status: 'Draft' }), doc('d3', { title: 'No file', file_path: null })];
  const header = (over: Partial<WorkOrderAcceptanceWithLines>): WorkOrderAcceptanceWithLines => ({
    id: 'a1', org_id: 'o', project_id: 'p1', work_order_id: 'wo-1', acceptance_date: '2026-10-01', is_final: false, status: 'Confirmed',
    prepared_by: 'u-pm', prepared_at: '', confirmed_by: 'u-fin', confirmed_at: '2026-10-02T00:00:00Z', confirm_basis: 'standard',
    withdrawn_at: null, note: null, document_id: 'd1', lines: [{ acceptance_id: 'a1', boq_item_id: 'b1', quantity: 400 }], ...over,
  });

  function renderModal(over: Partial<React.ComponentProps<typeof WorkOrderAcceptanceModal>> = {}) {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onError = vi.fn();
    render(<ToastProvider><WorkOrderAcceptanceModal workOrder={WO} boqItems={BOQ} allocations={ALLOC} acceptances={[]} documents={DOCS}
      today="2026-10-21" draft={null} onClose={vi.fn()} onSave={onSave} onError={onError} {...over} /></ToastProvider>);
    return { onSave, onError, user: userEvent.setup() };
  }
  const submit = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Prepare BAST' }));

  it('AC-CQ-014 only this order\'s allocated lines are asked for, and the date starts today', () => {
    renderModal();
    expect(screen.getByLabelText(/SURVEY/)).toBeInTheDocument();
    expect(screen.getByLabelText(/MOBILISE.*% accepted/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/UNUSED/)).toBeNull();
    expect(screen.getByLabelText(/BAST date/)).toHaveValue('21 Oct 2026');
  });

  it('AC-CQ-014 a stage BAST sends cumulative quantities, leaves blank lines out and a lump sum as a fraction', async () => {
    const { onSave, user } = renderModal();
    await user.type(screen.getByLabelText(/SURVEY/), '400.5');
    await submit(user);
    expect(onSave).toHaveBeenCalledWith({ acceptanceDate: '2026-10-21', isFinal: false, lines: [{ boqItemId: 'b1', quantity: 400.5 }], documentId: null, note: null });
    await user.type(screen.getByLabelText(/MOBILISE/), '40.0');
    await submit(user);
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ lines: [{ boqItemId: 'b1', quantity: 400.5 }, { boqItemId: 'b2', quantity: 0.4 }] }));
  });

  it('AC-CQ-014 the next stage starts from the latest confirmed cumulative quantities', () => {
    renderModal({ acceptances: [header({ id: 'old', confirmed_at: '2026-09-01T00:00:00Z', lines: [{ acceptance_id: 'old', boq_item_id: 'b1', quantity: 100 }] }), header({})] });
    expect(screen.getByLabelText(/SURVEY/)).toHaveValue('400');
  });

  it('AC-CQ-014 a final BAST must state every allocated line', async () => {
    const { onSave, user } = renderModal();
    await user.click(screen.getByLabelText('This is the final BAST'));
    await user.type(screen.getByLabelText(/SURVEY/), '997');
    await submit(user);
    expect((await screen.findAllByText('A final BAST states every ordered line. Enter a quantity, even 0')).length).toBeGreaterThan(0);
    expect(onSave).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/MOBILISE/), '100');
    await submit(user);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ isFinal: true, lines: [{ boqItemId: 'b1', quantity: 997 }, { boqItemId: 'b2', quantity: 1 }] }));
  });

  it.each(['-1', '1.2345'])('AC-CQ-014 an accepted quantity of %s is refused', async (value) => {
    const { onSave, user } = renderModal();
    await user.type(screen.getByLabelText(/SURVEY/), value);
    await submit(user);
    expect((await screen.findAllByText('Each accepted quantity must be 0 or more with at most 3 decimal places, for example 225.9')).length).toBeGreaterThan(0);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('AC-CQ-014 40.01 percent of a lump sum is refused', async () => {
    const { onSave, user } = renderModal();
    await user.type(screen.getByLabelText(/MOBILISE/), '40.01');
    await submit(user);
    expect((await screen.findAllByText('Enter a percentage from 0 to 100 with at most 1 decimal place')).length).toBeGreaterThan(0);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('AC-CQ-014 accepting more than was ordered is warned in words', async () => {
    const { user } = renderModal();
    await user.type(screen.getByLabelText(/SURVEY/), '1001');
    expect(screen.getByText(/More than ordered by 1 km/)).toBeInTheDocument();
  });

  it('AC-CQ-014 only an issued or approved document with a file from the register can be cited', async () => {
    const { onSave, user } = renderModal();
    const field = screen.getByRole('combobox', { name: /Signed BAST/ });
    const offered = await optionNames(field);
    expect(offered).toHaveLength(1);
    expect(offered[0]).toContain('Signed BAST 1');
    await pickOption(field, /Signed BAST 1/);
    await user.type(screen.getByLabelText(/SURVEY/), '10');
    await user.type(screen.getByLabelText(/Note/), 'Site walk');
    await submit(user);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ documentId: 'd1', note: 'Site walk' }));
  });

  it('AC-CQ-014 editing a Draft replaces it: its id is sent and its values start the form', async () => {
    const draft = header({ id: 'dr1', status: 'Draft', confirmed_by: null, confirmed_at: null, confirm_basis: null, is_final: false, note: 'v1', document_id: 'd1',
      lines: [{ acceptance_id: 'dr1', boq_item_id: 'b1', quantity: 250 }] });
    const { onSave, user } = renderModal({ draft, acceptances: [draft] });
    expect(screen.getByLabelText(/SURVEY/)).toHaveValue('250');
    expect(screen.getByLabelText(/Note/)).toHaveValue('v1');
    await user.click(screen.getByRole('button', { name: 'Save BAST' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ acceptanceId: 'dr1', documentId: 'd1', lines: [{ boqItemId: 'b1', quantity: 250 }] }));
  });

  it('AC-CQ-014 a refused save stays open with the inputs and the server wording, and reports the error', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('a final BAST must cover every ordered line'));
    const { onError, user } = renderModal({ onSave });
    await user.type(screen.getByLabelText(/SURVEY/), '10');
    await submit(user);
    expect(await screen.findByText(/a final BAST must cover every ordered line/)).toBeInTheDocument();
    expect(screen.getByLabelText(/SURVEY/)).toHaveValue('10');
    expect(onError).toHaveBeenCalled();
  });
});

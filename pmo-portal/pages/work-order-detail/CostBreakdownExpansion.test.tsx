import React, { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import idPva from '../../public/locales/id/workOrderPva.json';
import enPva from '../../public/locales/en/workOrderPva.json';
import idWo from '../../public/locales/id/workOrders.json';
import enWo from '../../public/locales/en/workOrders.json';
import { formatTableMoney } from '@/src/lib/format';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import { rollupProject, type CostAmountLine, type PvaWorkOrder } from '@/src/lib/workOrderPlanVsActual';
import { buildCostView, buildCategoryItems, filterCostGroupsByMachine } from '@/src/lib/workOrderCostView';
import type { WorkOrderCostLine } from '@/src/lib/db/workOrderCosts';
import { CategoryBreakdown, PlanVsActualSection } from './PlanVsActualSection';
import { CostSection } from './CostSection';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));

const wo = (id: string, currency = 'IDR'): PvaWorkOrder => ({
  id,
  woNumber: 'WO-100',
  title: 'Pipeline phase 1',
  status: 'Issued',
  currency,
  revenue: '5000.00',
  revenueComplete: true,
});

const amountLine = (extra: Partial<CostAmountLine>): CostAmountLine => ({
  source: 'equipment_usage',
  recordId: 'r1',
  projectId: 'p1',
  workOrderId: 'wo-1',
  disciplineId: null,
  occurredOn: '2026-11-10',
  reference: null,
  currency: 'IDR',
  amount: '100.00',
  reason: 'counted',
  quantity: 1,
  quantityUnit: 'days',
  personId: null,
  ...extra,
});

const costLine = (extra: Partial<WorkOrderCostLine>): WorkOrderCostLine => ({
  source: 'equipment_usage',
  recordId: 'r1',
  projectId: 'p1',
  workOrderId: 'wo-1',
  disciplineId: null,
  occurredOn: '2026-11-10',
  reference: 'Welding machine 4 · EQ-1',
  quantity: 1,
  quantityUnit: 'days',
  ...extra,
});

function createI18n(lng: 'en' | 'id') {
  const i18n = createInstance();
  void i18n.init({
    lng,
    fallbackLng: 'en',
    defaultNS: 'workOrderPva',
    ns: ['workOrderPva', 'workOrders'],
    initAsync: false,
    interpolation: { escapeValue: false },
    resources: {
      id: { workOrderPva: idPva, workOrders: idWo },
      en: { workOrderPva: enPva, workOrders: enWo },
    },
    react: { useSuspense: false },
  });
  return i18n;
}

beforeEach(() => {
  viewport.desktop = true;
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
});

describe('Story 5.2 — Category expansion, items, four dated lines, record links and machine ledger filter', () => {
  const sixEquipmentDays: CostAmountLine[] = [
    amountLine({ recordId: 'eq-1', occurredOn: '2026-11-21', amount: '100.00' }),
    amountLine({ recordId: 'eq-2', occurredOn: '2026-11-22', amount: '100.00' }),
    amountLine({ recordId: 'eq-3', occurredOn: '2026-11-23', amount: '100.00' }),
    amountLine({ recordId: 'eq-4', occurredOn: '2026-11-24', amount: '100.00' }),
    amountLine({ recordId: 'eq-5', occurredOn: '2026-11-25', amount: '100.00' }),
    amountLine({ recordId: 'eq-6', occurredOn: '2026-11-26', amount: '100.00' }),
  ];
  const gensetHours = amountLine({
    recordId: 'eq-7',
    reference: null,
    occurredOn: '2026-11-25',
    amount: '250.00',
    quantity: 5,
    quantityUnit: 'days',
  });
  const unpostedEquipment = amountLine({
    recordId: 'eq-8',
    reference: null,
    occurredOn: '2026-11-20',
    amount: null,
    currency: null,
    reason: 'not-posted',
    quantity: 1,
    quantityUnit: 'days',
  });
  const stockCounted = amountLine({
    source: 'stock_document',
    recordId: 'st-1',
    reference: 'SD-10 · Steel pipe',
    occurredOn: '2026-11-24',
    amount: '400.00',
    quantity: 10,
    quantityUnit: 'm',
  });
  const stockTransfer = amountLine({
    source: 'stock_document',
    recordId: 'st-2',
    reference: 'SD-10 · Steel pipe',
    occurredOn: '2026-11-23',
    amount: null,
    currency: null,
    reason: 'transfer',
    quantity: 4,
    quantityUnit: 'm',
  });
  const claimLine = amountLine({
    source: 'expense_claim',
    recordId: 'cl-1',
    reference: 'EXP-1 · Site transport',
    occurredOn: '2026-11-22',
    amount: '125.00',
    quantity: null,
    quantityUnit: null,
  });

  const allAmountLines = [...sixEquipmentDays, gensetHours, unpostedEquipment, stockCounted, stockTransfer, claimLine];
  const links: Record<string, string> = {
    'equipment_usage:eq-1': '/equipment/assets/asset-welder',
    'equipment_usage:eq-2': '/equipment/assets/asset-welder',
    'equipment_usage:eq-7': '/equipment/assets/asset-genset',
    'equipment_usage:eq-6': '/equipment/assets/asset-welder',
    'equipment_usage:eq-5': '/equipment/assets/asset-welder',
    'equipment_usage:eq-4': '/equipment/assets/asset-welder',
    'equipment_usage:eq-3': '/equipment/assets/asset-welder',
    'stock_document:st-1': '/stock/documents/st-1',
    'expense_claim:cl-1': '/expenses/cl-1',
  };

  function Harness({ lang = 'en' }: { lang?: 'en' | 'id' }) {
    const [machineFilter, setMachineFilter] = useState<string | null>(null);
    const workOrders = [wo('wo-1')];
    const pvaData = {
      workOrders,
      plans: [],
      split: null,
      rollup: rollupProject({ workOrders, lines: allAmountLines, plans: [], split: null, restricted: false }),
    };
    const rawCostLines: WorkOrderCostLine[] = [
      ...sixEquipmentDays.map((l) => costLine({ recordId: l.recordId!, occurredOn: l.occurredOn, reference: 'Welding machine 4 · EQ-1', quantity: l.quantity, quantityUnit: l.quantityUnit })),
      costLine({ recordId: 'eq-7', occurredOn: '2026-11-25', reference: 'Genset 100 kVA · EQ-2', quantity: 5, quantityUnit: 'days' }),
      costLine({ source: 'expense_claim', recordId: 'cl-1', occurredOn: '2026-11-22', reference: 'EXP-1 · Site transport', quantity: null, quantityUnit: null }),
    ];
    const groups = buildCostView(rawCostLines, {
      expense_claim: { 'cl-1': { amount: 125, currency: 'IDR' } },
    });
    const i18n = createI18n(lang);
    return (
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <PlanVsActualSection
            workOrderId="wo-1"
            query={{ data: pvaData, isPending: false, isError: false, refetch: vi.fn() }}
            disciplines={[]}
            links={links}
            ledgerGroups={groups}
            onOpenMachineLedger={(machine) => setMachineFilter(machine)}
          />
          <CostSection
            links={links}
            labels={{}}
            groups={groups}
            disciplines={[]}
            isPending={false}
            isError={false}
            onRetry={vi.fn()}
            moneyPending={false}
            machineFilter={machineFilter}
            onClearMachineFilter={() => setMachineFilter(null)}
          />
        </MemoryRouter>
      </I18nextProvider>
    );
  }

  it('E05-REQ-05 / E05-REQ-06 / E05-REQ-07 / E05-REQ-09: expands category to items, expands item to 4 dated lines with empty plan/diff cells and record links', () => {
    render(<Harness />);
    const breakdown = screen.getByTestId('wo-page-pva-categories');

    // Collapsed initially: items are not shown.
    expect(within(breakdown).queryByText(/EQ-1 · Welding machine 4/)).toBeNull();

    // E05-REQ-05: expand Equipment usage category to see its machine items with preserved units and exact actuals.
    const eqToggle = within(screen.getByTestId('wo-category-equipment')).getByRole('button');
    expect(eqToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(eqToggle);
    expect(eqToggle).toHaveAttribute('aria-expanded', 'true');

    const welderItem = screen.getByTestId('wo-category-item-equipment-0');
    const gensetItem = screen.getByTestId('wo-category-item-equipment-1');
    expect(welderItem.textContent).toContain('Welding machine 4 · EQ-1');
    expect(welderItem.textContent).toContain('6 days');
    expect(welderItem.textContent).toContain(formatTableMoney('600.00', 'IDR'));
    expect(gensetItem.textContent).toContain('Genset 100 kVA · EQ-2');
    expect(gensetItem.textContent).toContain('5 days');
    expect(gensetItem.textContent).toContain(formatTableMoney('250.00', 'IDR'));

    // E05-REQ-09: item row leaves plan (cell 1) and difference (cell 3) empty.
    const welderCells = within(welderItem).getAllByRole('cell');
    expect(welderCells[0].textContent).toBe(''); // Plan empty
    expect(welderCells[1].textContent).toBe(formatTableMoney('600.00', 'IDR')); // Actual
    expect(welderCells[2].textContent).toBe(''); // Difference empty
    expect(welderCells[3].textContent).toBe(''); // Status empty

    // E05-REQ-06: expand Welding machine 4 -> initially shows 4 newest dated lines (eq-6, eq-5, eq-4, eq-3).
    const itemToggle = within(welderItem).getByRole('button');
    expect(itemToggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(itemToggle);
    expect(itemToggle).toHaveAttribute('aria-expanded', 'true');

    expect(screen.getByTestId('wo-category-line-eq-6')).toBeInTheDocument();
    expect(screen.getByTestId('wo-category-line-eq-5')).toBeInTheDocument();
    expect(screen.getByTestId('wo-category-line-eq-4')).toBeInTheDocument();
    expect(screen.getByTestId('wo-category-line-eq-3')).toBeInTheDocument();
    expect(screen.queryByTestId('wo-category-line-eq-2')).toBeNull();
    expect(screen.queryByTestId('wo-category-line-eq-1')).toBeNull();

    // E05-REQ-07 & E05-REQ-09: dated line has empty plan/diff cells and links to its source record.
    const newestLine = screen.getByTestId('wo-category-line-eq-6');
    const lineCells = within(newestLine).getAllByRole('cell');
    expect(lineCells[0].textContent).toBe(''); // Plan empty
    expect(lineCells[1].textContent).toBe(formatTableMoney('100.00', 'IDR')); // Actual
    expect(lineCells[2].textContent).toBe(''); // Difference empty
    expect(within(newestLine).getByRole('link', { name: 'Open record' })).toHaveAttribute('href', '/equipment/assets/asset-welder');
  });

  it('shows a dated line with its year in muted normal weight, deeper than its machine, with the record link in the Status column', () => {
    render(<Harness />);
    fireEvent.click(within(screen.getByTestId('wo-category-equipment')).getByRole('button'));
    const item = screen.getByTestId('wo-category-item-equipment-0');
    fireEvent.click(within(item).getByRole('button'));
    const line = screen.getByTestId('wo-category-line-eq-6');
    const date = within(line).getByText(/26 Nov 2026/);
    expect(date.className).toContain('text-muted-foreground');
    expect(date.className).toContain('font-normal');
    expect(date.closest('th')?.className ?? '').toContain('ps-18');
    expect(item.querySelector('th')?.className ?? '').toContain('ps-10');
    const cells = within(line).getAllByRole('cell');
    expect(within(cells[3]).getByRole('link', { name: 'Open record' })).toBeInTheDocument();
    expect(date.textContent).not.toContain('Open record');
  });

  it('shows one "view lines in cost ledger" link under a machine\'s four lines and no second "show more" link', () => {
    render(<Harness />);
    fireEvent.click(within(screen.getByTestId('wo-category-equipment')).getByRole('button'));
    fireEvent.click(within(screen.getByTestId('wo-category-item-equipment-0')).getByRole('button'));
    expect(screen.getAllByTestId(/^wo-category-line-/)).toHaveLength(4);
    expect(screen.queryByRole('button', { name: /more lines/ })).toBeNull();
    const ledger = screen.getByRole('button', { name: /View 6 lines in cost ledger/ });
    expect(ledger.className).not.toContain('underline');
  });

  it('says "Not known yet" under the dash when a category has no plan, so the difference keeps its meaning', () => {
    render(<Harness />);
    const category = screen.getByTestId('wo-category-equipment');
    const cells = within(category).getAllByRole('cell');
    expect(cells[0].textContent).toContain('—');
    expect(cells[0].textContent).toContain('Not known yet');
  });

  it('reaches the machine\'s remaining lines through the ledger link and keeps four lines after a collapse', () => {
    render(<Harness />);
    fireEvent.click(within(screen.getByTestId('wo-category-equipment')).getByRole('button'));
    const item = within(screen.getByTestId('wo-category-item-equipment-0')).getByRole('button');
    fireEvent.click(item);
    expect(screen.getByTestId('wo-category-ledger-equipment-0')).toBeInTheDocument();
    expect(screen.queryByTestId('wo-category-more-equipment-0')).toBeNull();
    fireEvent.click(item);
    fireEvent.click(item);
    expect(screen.getAllByTestId(/^wo-category-line-/)).toHaveLength(4);
  });

  it('reveals non-machine lines in batches and resets for a different work order', () => {
    const lines = Array.from({ length: 26 }, (_, i) => amountLine({ source: 'timesheet_entry', recordId: `lab-${i}`, personId: 'person', occurredOn: null, quantityUnit: 'hours' }));
    const labels = Object.fromEntries(lines.map(line => [line.recordId!, { person: 'Sam', weekStart: '2026-11-09' }]));
    const props = { hasRecords: true, currency: 'IDR', directPlan: null, directActual: '2600.00', rows: [{ id: 'labour' as const, plan: null, actual: '2600.00' }], lines, labels };
    const view = render(<I18nextProvider i18n={createI18n('en')}><MemoryRouter><CategoryBreakdown {...props} workOrderId="one" /></MemoryRouter></I18nextProvider>);
    fireEvent.click(within(screen.getByTestId('wo-category-labour')).getByRole('button'));
    fireEvent.click(within(screen.getByTestId('wo-category-item-labour-0')).getByRole('button'));
    expect(screen.getAllByTestId(/^wo-category-line-/)).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Show 20 more (22 left)' }));
    expect(screen.getAllByTestId(/^wo-category-line-/)).toHaveLength(24);
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more lines' }));
    expect(screen.getAllByTestId(/^wo-category-line-/)).toHaveLength(26);
    expect(screen.queryByTestId('wo-category-ledger-labour-0')).toBeNull();
    view.rerender(<I18nextProvider i18n={createI18n('en')}><MemoryRouter><CategoryBreakdown {...props} workOrderId="two" /></MemoryRouter></I18nextProvider>);
    fireEvent.click(within(screen.getByTestId('wo-category-labour')).getByRole('button'));
    fireEvent.click(within(screen.getByTestId('wo-category-item-labour-0')).getByRole('button'));
    expect(screen.getAllByTestId(/^wo-category-line-/)).toHaveLength(4);
  });

  it('E05-REQ-08: clicking the machine ledger link filters CostSection to that machine and clearing restores all groups', () => {
    render(<Harness />);
    // Before filtering, CostSection shows both machines and expense_claim.
    expect(screen.getByTestId('cost-line-eq-7')).toBeInTheDocument();
    expect(screen.getByTestId('cost-group-expense_claim')).toBeInTheDocument();

    fireEvent.click(within(screen.getByTestId('wo-category-equipment')).getByRole('button'));
    fireEvent.click(within(screen.getByTestId('wo-category-item-equipment-0')).getByRole('button'));

    // The ledger contains six welder lines, even though the breakdown also has an unposted line.
    const ledgerLink = within(screen.getByTestId('wo-category-ledger-equipment-0')).getByRole('button', { name: /View 6 lines in cost ledger/ });
    fireEvent.click(ledgerLink);

    // Filtered CostSection keeps only EQ-1 · Welding machine 4 lines and hides EQ-2 and expense claims.
    expect(screen.getByTestId('cost-machine-filter')).toHaveTextContent('Welding machine 4 · EQ-1');
    expect(screen.getByTestId('cost-line-eq-6')).toBeInTheDocument();
    expect(screen.getByTestId('cost-line-eq-1')).toBeInTheDocument();
    expect(screen.queryByTestId('cost-line-eq-7')).toBeNull();
    expect(screen.queryByTestId('cost-group-expense_claim')).toBeNull();

    // Clearing restores all cost groups.
    fireEvent.click(within(screen.getByTestId('cost-machine-filter')).getByRole('button', { name: 'Show all costs' }));
    expect(screen.queryByTestId('cost-machine-filter')).toBeNull();
    expect(screen.getByTestId('cost-line-eq-7')).toBeInTheDocument();
    expect(screen.getByTestId('cost-group-expense_claim')).toBeInTheDocument();
  });

  it('E05-REQ-20: preserves stock state, cost exclusions and restricted-amount explanations without fabricating zero', () => {
    render(<Harness />);
    fireEvent.click(within(screen.getByTestId('wo-category-material')).getByRole('button'));
    const stockItem = screen.getByTestId('wo-category-item-material-0');
    // Only the counted line (400.00) counts toward actual; the transfer line is excluded, not zero.
    expect(stockItem.textContent).toContain(formatTableMoney('400.00', 'IDR'));
    expect(stockItem.textContent).toContain('10 m');

    fireEvent.click(within(stockItem).getByRole('button'));
    const countedRow = screen.getByTestId('wo-category-line-st-1');
    const transferRow = screen.getByTestId('wo-category-line-st-2');
    expect(within(countedRow).getByRole('link', { name: 'Open record' })).toHaveAttribute('href', '/stock/documents/st-1');
    expect(transferRow.textContent).toContain('Moved to site, still on hand');
    expect(transferRow.textContent).toContain('—');
    expect(transferRow.textContent).not.toContain(formatTableMoney('0.00', 'IDR'));
  });

  it.each([['en', 'Counted with its purchase'], ['id', 'Dihitung bersama pembeliannya']] as const)('a claim that adds nothing says so in the plan against actual list (%s)', (lang, words) => {
    const workOrders = [wo('wo-1')];
    const lines = [claimLine, amountLine({ source: 'expense_claim', recordId: 'cl-2', reference: 'EXP-1 · Site transport', occurredOn: '2026-11-21', amount: null, reason: 'counted-with-purchase', quantity: null, quantityUnit: null })];
    const data = { workOrders, plans: [], split: null, rollup: rollupProject({ workOrders, lines, plans: [], split: null, restricted: false }) };
    render(<I18nextProvider i18n={createI18n(lang)}><MemoryRouter><PlanVsActualSection workOrderId="wo-1" query={{ data, isPending: false, isError: false, refetch: vi.fn() }} disciplines={[]} links={links} /></MemoryRouter></I18nextProvider>);
    for (const row of [/^wo-category-(?!item|line|more|ledger|direct|subtotal).*$/, /^wo-category-item-/]) for (const el of screen.getAllByTestId(row)) { const b = within(el).queryAllByRole('button')[0]; if (b?.getAttribute('aria-expanded') === 'false') fireEvent.click(b); }
    expect(screen.getByTestId('wo-category-line-cl-2').textContent).toContain(words);
    expect(screen.getByTestId('wo-category-line-cl-1').textContent).not.toContain(words);
  });

  it('renders Indonesian expansion labels and machine ledger filter copy, and omits empty plan/diff labels on phone', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
    viewport.desktop = false;
    render(<Harness lang="id" />);

    fireEvent.click(within(screen.getByTestId('wo-category-equipment')).getByRole('button'));
    const welderCard = screen.getByTestId('wo-category-item-equipment-0');
    expect(within(welderCard).queryByText('Rencana')).toBeNull();
    expect(within(welderCard).queryByText('Selisih')).toBeNull();
    // A phone item is one line: its name and its amount at the right, with no figure labels.
    expect(welderCard.textContent).toMatch(/Rp\s?600/);

    fireEvent.click(within(welderCard).getByRole('button'));
    const lineCard = await screen.findByTestId('wo-category-line-eq-6');
    // On a phone the whole dated line opens its record.
    expect(lineCard).toHaveAttribute('href', '/equipment/assets/asset-welder');
    expect(screen.queryByRole('button', { name: 'Tampilkan 2 baris lagi' })).toBeNull();
    expect(within(await screen.findByTestId('wo-category-ledger-equipment-0')).getByRole('button', { name: 'Lihat 6 baris di buku biaya' })).toHaveClass('min-h-11', 'max-sm:pl-0');
  });

  it('keeps people who share a name separate while combining one person’s timesheet entries', () => {
    const entry = (recordId: string, personId: string | null) =>
      amountLine({ source: 'timesheet_entry', recordId, personId, quantityUnit: 'hours' });
    const label = { person: 'Sam', weekStart: '2026-11-09' };
    const items = buildCategoryItems('labour', [
      entry('a', 'one'), entry('b', 'two'), entry('c', 'one'), entry('d', null), entry('e', null),
    ], 'IDR', { a: label, b: label, c: label, d: label, e: label });
    expect(items).toHaveLength(4);
    expect(items.every(item => item.label === 'Sam')).toBe(true);
    expect(items[0].lines.map(line => line.recordId)).toEqual(['a', 'c']);
    expect(items.map(item => item.quantity)).toEqual([2, 1, 1, 1]);
    expect(items.map(item => item.actual)).toEqual(['200.00', '100.00', '100.00', '100.00']);
  });

  it('does not infer or combine machines when the authorized ledger rows are unavailable', () => {
    const items = buildCategoryItems('equipment', [amountLine({ recordId: 'one', reference: null, amount: null, reason: 'unresolved-direct' }), amountLine({ recordId: 'two', reference: null })], 'IDR');
    expect(items).toHaveLength(2);
    expect(items.every((item) => item.label === null && item.machineFilterValue === null)).toBe(true);
    expect(items.find((item) => item.lines[0].recordId === 'one')?.actual).toBeNull();
  });

  it('does not show a partial quantity when a counted line has no quantity', () => {
    const lines = [
      amountLine({ source: 'stock_document', recordId: 'm1', reference: 'SD-1 · Steel pipe', quantity: 2, quantityUnit: 'm' }),
      amountLine({ source: 'stock_document', recordId: 'm2', reference: 'SD-1 · Steel pipe', quantity: null, quantityUnit: 'm' }),
    ];
    const props = { hasRecords: true, currency: 'IDR', directPlan: null, directActual: '200.00', rows: [{ id: 'material' as const, plan: null, actual: '200.00' }], lines, labels: {} };
    render(<I18nextProvider i18n={createI18n('en')}><MemoryRouter><CategoryBreakdown {...props} workOrderId="one" /></MemoryRouter></I18nextProvider>);
    fireEvent.click(within(screen.getByTestId('wo-category-material')).getByRole('button'));
    const item = screen.getByTestId('wo-category-item-material-0');
    expect(item).toHaveTextContent('—');
    expect(item).not.toHaveTextContent('2 m');
  });

  it('filterCostGroupsByMachine pure helper keeps only matching equipment_usage lines and preserves exact money totals', () => {
    const groups = buildCostView([
      costLine({ recordId: 'a', reference: 'EQ-1 · Loader', quantity: 2 }),
      costLine({ recordId: 'b', reference: 'EQ-2 · Crane', quantity: 1 }),
      costLine({ source: 'vendor_bill', recordId: 'vb-1', reference: 'INV-1', quantity: null, quantityUnit: null }),
    ], {
      equipment_usage: { a: { amount: 200, currency: 'IDR' }, b: { amount: 500, currency: 'IDR' } },
      vendor_bill: { 'vb-1': { amount: 900, currency: 'IDR' } },
    });

    const filtered = filterCostGroupsByMachine(groups, 'EQ-1 · Loader');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].source).toBe('equipment_usage');
    expect(filtered[0].lines.map((l) => l.recordId)).toEqual(['a']);
    expect(filtered[0].totals).toEqual([{ amount: 200, currency: 'IDR' }]);
  });
});

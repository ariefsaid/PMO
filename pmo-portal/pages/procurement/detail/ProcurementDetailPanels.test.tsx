import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';
import type { ErpPurchaseRow } from '@/src/lib/repositories/erpPurchases';
import { FigureScope } from '@/src/components/blocks/figures';
import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';
import { ProcurementBudgetSignal, ProcurementMoneySummary, ProcurementStageTracker, ProcurementTimeline, StageTrackerWithReceived } from './ProcurementDetailPanels';

vi.mock('../ProcurementFilesSubsection', () => ({ ProcurementFilesSubsection: () => null }));
vi.mock('@/src/hooks/useProcurementFilesBatch', () => ({ useProcurementFilesBatch: () => ({ data: undefined, isError: false }) }));

const receiving = vi.hoisted(() => ({ enabled: true, statuses: [] as Array<string | undefined>, readFor: [] as string[] }));
vi.mock('@/src/hooks/useOrderReceiving', () => ({
  useOrderReceiving: (orderId: string) => {
    receiving.readFor.push(orderId);
    return { data: receiving.enabled ? { purchaser: true, requests: [], lines: receiving.statuses.map((status, i) => ({ id: `l-${i}`, name: `Line ${i}`, status })) } : null };
  },
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useBudget', () => ({ useProjectBudget: () => ({ data: 1000, isPending: false, isError: false }) }));
const positionsState = vi.hoisted(() => ({ spent: '0.00' as string | null }));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: (ids: string[]) => ({
    data: Object.fromEntries(ids.map((id) => [id, { projectId: id, ledgerBasis: 'pmo', currency: 'USD', spent: positionsState.spent, openCommitment: '100.00' }])),
    isPending: false, isError: false,
  }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectCommittedSpend: () => ({ data: 100, otherCurrencies: [], commitmentSource: 'pmo', ownershipPending: false, isPending: false, isError: false }),
  useProjectReservedSpend: () => ({ data: 200, projectCurrency: 'USD', budgetCurrency: 'USD', isPending: false, isError: false }),
}));

const dayOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const procurement = {
  id: 'p-1', currency: 'USD', total_value: 62_000, created_at: '2026-09-01T00:00:00.000Z',
  requested_by: { full_name: 'Diego Salvatierra' }, statusEvents: [],
  purchase_requests: [], purchase_orders: [], invoices: [], payments: [],
} as unknown as ProcurementDetail;

const overdueInvoice: ErpPurchaseRow = {
  id: 'inv-1', doctype: 'Purchase Invoice', name: 'ACC-PINV-1', supplier: 'SunVolt Modules Co.', docDate: dayOffset(-40),
  dueDate: dayOffset(-13), billNo: 'INV-88213', currency: 'USD', grandTotal: 62_000, netTotal: 62_000, outstanding: 62_000,
  erpStatus: 'Overdue', isReturn: false, projectIds: [], procurementId: 'p-1', linkId: 'l-1',
};

beforeEach(() => { setHidePricesActive(false); setPricesHidden(false); });

describe('procurement record panels', () => {
  it.each([[1, 1], [1, 0], [0, 1]])('counts %i invoices and %i payments under their own labels', (invoices, payments) => {
    render(<ProcurementStageTracker procurement={{ ...procurement, status: 'Vendor Invoiced', receipts: [], invoices: Array.from({ length: invoices }, () => ({ amount: 100 })), payments: Array.from({ length: payments }, () => ({ amount: 100 })) } as unknown as ProcurementDetail} linkedDocuments={[]} />);
    const pay = screen.getByText('Pay').closest('li')!;
    if (invoices) expect(pay).toHaveTextContent('1 invoice');
    if (payments) expect(pay).toHaveTextContent('1 payment');
    expect(pay).not.toHaveTextContent('2 invoices');
  });
  it('#3090 an unpaid invoice under Pay says that no payment is recorded, so the invoice never reads as a payment', () => {
    const unpaid = { ...procurement, status: 'Vendor Invoiced', receipts: [], invoices: [{ amount: 100, invoice_date: '2026-12-26' }] } as unknown as ProcurementDetail;
    const pay = () => screen.getByText('Pay').closest('li')!;
    const { rerender } = render(<ProcurementStageTracker procurement={unpaid} linkedDocuments={[]} />);
    expect(pay()).toHaveTextContent('1 invoice · 0 payments');
    // An engineer cannot read payments, and a purchase already marked Paid may hold no payment record: neither is "0 payments".
    rerender(<ProcurementStageTracker procurement={unpaid} linkedDocuments={[]} isEngineer />);
    expect(pay()).not.toHaveTextContent('payment');
    rerender(<ProcurementStageTracker procurement={{ ...unpaid, status: 'Paid' }} linkedDocuments={[]} />);
    expect(pay()).not.toHaveTextContent('payment');
  });
  it('a reader who cannot read payments sees the pay stage as paid from the purchase status, with no count or amount', () => {
    const paid = { ...procurement, status: 'Paid', receipts: [{ id: 'r1', status: 'Complete' }] } as unknown as ProcurementDetail;
    render(<ProcurementStageTracker procurement={paid} linkedDocuments={[]} isEngineer />);
    const pay = within(screen.getByTestId('procurement-stage-tracker')).getByText('Pay').closest('li')!;
    expect(pay).toHaveTextContent('Paid');
    expect(pay).not.toHaveTextContent(/payment|\d/);
  });

  it('PU14 one partial receipt against one order reads as partly received, never "1 of 1 orders received"', () => {
    const partlyReceived = {
      ...procurement, status: 'Ordered',
      purchase_orders: [{ amount: 100 }], receipts: [{ status: 'Partial', receipt_date: '2026-09-05' }],
    } as unknown as ProcurementDetail;
    render(<ProcurementStageTracker procurement={partlyReceived} linkedDocuments={[]} />);
    const tracker = screen.getByTestId('procurement-stage-tracker');
    expect(tracker).toHaveTextContent('Partly received');
    expect(tracker).not.toHaveTextContent(/1 of 1 orders received/);
  });

  it('a later Complete receipt after a Partial one reads as received, not partly received', () => {
    const done = {
      ...procurement, status: 'Received',
      purchase_orders: [{ amount: 100 }],
      receipts: [
        { status: 'Partial', receipt_date: '2026-09-05', created_at: '2026-09-05T08:00:00Z' },
        { status: 'Complete', receipt_date: '2026-09-09', created_at: '2026-09-09T08:00:00Z' },
      ],
    } as unknown as ProcurementDetail;
    render(<ProcurementStageTracker procurement={done} linkedDocuments={[]} />);
    expect(screen.getByTestId('procurement-stage-tracker')).not.toHaveTextContent('Partly received');
  });

  it('an order still owed stays partly received when another order on the same purchase arrives later in full', () => {
    const two = {
      ...procurement, status: 'Ordered',
      purchase_orders: [{ amount: 100 }, { amount: 100 }],
      receipts: [
        { po_id: 'po-a', status: 'Partial', receipt_date: '2026-09-07', created_at: '2026-09-07T08:00:00Z' },
        { po_id: 'po-b', status: 'Complete', receipt_date: '2026-09-08', created_at: '2026-09-08T08:00:00Z' },
      ],
    } as unknown as ProcurementDetail;
    render(<ProcurementStageTracker procurement={two} linkedDocuments={[]} />);
    expect(screen.getByTestId('procurement-stage-tracker')).toHaveTextContent('Partly received');
  });

  it('a receipt cancelled in the ERP does not decide the receive stage', () => {
    const cancelledLatest = {
      ...procurement, status: 'Ordered',
      purchase_orders: [{ amount: 100 }],
      receipts: [
        { po_id: 'po-a', status: 'Partial', receipt_date: '2026-09-05', created_at: '2026-09-05T08:00:00Z' },
        { po_id: 'po-a', status: 'Complete', receipt_date: '2026-09-09', created_at: '2026-09-09T08:00:00Z', erp_docstatus: 2, erp_cancelled_at: '2026-09-10T00:00:00Z' },
      ],
    } as unknown as ProcurementDetail;
    render(<ProcurementStageTracker procurement={cancelledLatest} linkedDocuments={[]} />);
    expect(screen.getByTestId('procurement-stage-tracker')).toHaveTextContent('Partly received');
  });

  describe('#3090 a counted receipt is always stored as Partial, so the received quantities decide', () => {
    const counted = {
      ...procurement, status: 'Ordered', purchase_orders: [{ id: 'po-a', amount: 100 }],
      receipts: [
        { po_id: 'po-a', status: 'Partial', receipt_date: '2026-09-05', created_at: '2026-09-05T08:00:00Z' },
        { po_id: 'po-a', status: 'Partial', receipt_date: '2026-09-09', created_at: '2026-09-09T08:00:00Z' },
      ],
    } as unknown as ProcurementDetail;
    const show = (p = counted, mayReadQuantities = true) => {
      render(<StageTrackerWithReceived procurement={p} linkedDocuments={[]} mayReadQuantities={mayReadQuantities} />);
      return screen.getByTestId('procurement-stage-tracker');
    };
    beforeEach(() => { receiving.enabled = true; receiving.statuses = []; receiving.readFor = []; });

    it('reads as received once every line has arrived in full', () => {
      receiving.statuses = ['fully_received', 'fully_received'];
      const tracker = show();
      expect(receiving.readFor).toContain('po-a');
      expect(tracker).not.toHaveTextContent('Partly received');
      expect(tracker).toHaveTextContent('2 receipts');
    });
    it.each([
      ['a line is still owed', ['fully_received', 'partly_received']],
      ['a line has not arrived', ['fully_received', 'not_received']],
      ['the reader gets no quantities', [undefined]],
      ['the purchase has no lines', []],
    ])('stays partly received when %s', (_case, statuses) => {
      receiving.statuses = statuses;
      expect(show()).toHaveTextContent('Partly received');
    });
    it('falls back to the latest receipt when counted receiving is off', () => {
      receiving.statuses = ['fully_received'];
      receiving.enabled = false;
      expect(show()).toHaveTextContent('Partly received');
    });
    it('reads no quantities when the reader may not see them, or when no counted receipt is on the purchase', () => {
      const view = render(<StageTrackerWithReceived procurement={counted} linkedDocuments={[]} mayReadQuantities={false} />);
      view.rerender(<StageTrackerWithReceived procurement={{ ...counted, receipts: [{ po_id: 'po-a', status: 'Complete' }, { po_id: null, status: 'Partial' }] } as unknown as ProcurementDetail} linkedDocuments={[]} mayReadQuantities />);
      expect(receiving.readFor).toEqual([]);
    });
  });

  it('L6 + C6: overdue is said once, and record figures show their currency', () => {
    render(
      <>
        <ProcurementMoneySummary procurement={procurement} linkedDocuments={[overdueInvoice]} isEngineer={false} budgetSignal={null} />
        <ProcurementTimeline procurement={procurement} ledgerRows={[]} linkedDocuments={[overdueInvoice]} isEngineer={false} canWriteFiles={false} uploadedById={null} onFullHistory={vi.fn()} />
      </>, { wrapper: MemoryRouter },
    );

    const money = screen.getByTestId('procurement-money-summary');
    expect(within(money).getByText(/Money · USD, before tax/)).toBeInTheDocument();
    expect(within(money).getByText(/Overdue 13 days/)).toBeInTheDocument();
    expect(within(money).getAllByText('$62,000').length).toBeGreaterThan(0);

    const row = screen.getAllByTestId('procurement-timeline-row').find((item) => /Supplier invoice/.test(item.textContent ?? '')) as HTMLElement;
    const summary = row.querySelector('summary') as HTMLElement;
    // Date and amount are the glance; the money card owns "overdue", so the row summary does not restate it.
    expect(summary).toHaveTextContent('$62,000');
    expect(summary).toHaveTextContent('Supplier invoice');
    expect(summary).not.toHaveTextContent(/Overdue|Due/);
  });

  it('links a named and readable work order from its cost record', () => {
    const row = { id: 'Invoice-bill', recordId: 'bill', type: 'Invoice', date: '2026-01-01', systemNumber: 'INV-1', amount: 25, currency: 'USD', status: 'Received', fileCount: 0 } as import('@/src/lib/db/procurementLedger').LedgerRow;
    render(<MemoryRouter><ProcurementTimeline procurement={procurement} ledgerRows={[row]} linkedDocuments={[]} isEngineer={false} canWriteFiles={false} uploadedById={null} onFullHistory={vi.fn()} focusedRecordId="bill" workOrderLinks={{ bill: { id: 'wo1', label: 'WO-1' } }} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'WO-1' })).toHaveAttribute('href', '/work-orders/wo1');
  });
  it('opens the requested cost record on arrival from its work order', () => {
    const row = { id: 'Invoice-bill', recordId: 'bill', type: 'Invoice', date: '2026-01-01', systemNumber: 'INV-1', amount: 25, currency: 'USD', status: 'Received', fileCount: 0 } as import('@/src/lib/db/procurementLedger').LedgerRow;
    render(<ProcurementTimeline procurement={procurement} ledgerRows={[row]} linkedDocuments={[]} isEngineer={false} canWriteFiles={false} uploadedById={null} onFullHistory={vi.fn()} focusedRecordId="bill" />, { wrapper: MemoryRouter });
    expect(screen.getByText('INV-1').closest('details')).toHaveAttribute('open');
  });
  it('#3183 a payment that settles a tax-exclusive bill says how much of it is tax', () => {
    const paidBill = {
      ...procurement, total_value: 2_100_000,
      invoices: [{ amount: 2_100_000, tax_treatment: 'exclusive', tax_amount: 231_000, voided_at: null }],
      payments: [{ amount: 2_331_000, status: 'Paid' }],
    } as unknown as ProcurementDetail;
    render(<ProcurementMoneySummary procurement={paidBill} linkedDocuments={[]} isEngineer={false} budgetSignal={null} />);
    expect(screen.getByTestId('money-paid-tax')).toHaveTextContent('Includes');
    expect(screen.getByTestId('money-paid-tax')).toHaveTextContent('231,000');
  });

  it('#3864 Unpaid is the amount with tax, and one line shows the sum', () => {
    const bill = {
      ...procurement, total_value: 2_100_000,
      invoices: [{ amount: 2_100_000, tax_treatment: 'exclusive', tax_amount: 231_000, voided_at: null }],
      payments: [],
    } as unknown as ProcurementDetail;
    render(<ProcurementMoneySummary procurement={bill} linkedDocuments={[]} isEngineer={false} budgetSignal={null} />);
    const money = screen.getByTestId('procurement-money-summary');
    expect(within(money).getByText('Unpaid (with tax)')).toBeInTheDocument();
    expect(within(money).getByText('$2,331,000')).toBeInTheDocument();
    expect(within(money).getByTestId('money-unpaid-sum')).toHaveTextContent('Before tax $2,100,000 + tax $231,000');
    expect(within(money).getByTestId('money-unpaid-sum')).not.toHaveTextContent('paid');
    expect(money).toHaveTextContent('Money · USD, before tax');
  });

  it('#3864 after a part payment the sum takes the payments off', () => {
    const bill = {
      ...procurement, total_value: 2_100_000,
      invoices: [{ amount: 2_100_000, tax_treatment: 'exclusive', tax_amount: 231_000, voided_at: null }],
      payments: [{ amount: 1_000_000, status: 'Paid' }],
    } as unknown as ProcurementDetail;
    render(<ProcurementMoneySummary procurement={bill} linkedDocuments={[]} isEngineer={false} budgetSignal={null} />);
    const money = screen.getByTestId('procurement-money-summary');
    expect(within(money).getByText('$1,331,000')).toBeInTheDocument();
    expect(within(money).getByTestId('money-unpaid-sum')).toHaveTextContent('Before tax $2,100,000 + tax $231,000 − paid $1,000,000');
  });

  it('#3864 an inclusive-tax bill adds no tax and shows no sum line', () => {
    const bill = {
      ...procurement, total_value: 2_331_000,
      invoices: [{ amount: 2_331_000, tax_treatment: 'inclusive', tax_amount: 231_000, voided_at: null }],
      payments: [{ amount: 331_000, status: 'Paid' }],
    } as unknown as ProcurementDetail;
    render(<ProcurementMoneySummary procurement={bill} linkedDocuments={[]} isEngineer={false} budgetSignal={null} />);
    const money = screen.getByTestId('procurement-money-summary');
    expect(within(money).getByText('Unpaid')).toBeInTheDocument();
    expect(within(money).getByText('$2,000,000')).toBeInTheDocument();
    expect(within(money).queryByTestId('money-unpaid-sum')).not.toBeInTheDocument();
  });

  const withheldBill = (bill: object, payments: object[]) => render(<ProcurementMoneySummary procurement={{
    ...procurement, total_value: 1_110_000, invoices: [{ amount: 1_110_000, tax_treatment: 'inclusive', tax_amount: 110_000, withheld_amount: 20_000, voided_at: null, ...bill }], payments,
  } as unknown as ProcurementDetail} linkedDocuments={[]} isEngineer={false} budgetSignal={null} />);
  it('a bill paid without its withheld tax shows no unpaid amount', () => {
    withheldBill({}, [{ amount: 1_090_000, status: 'Paid' }]);
    expect(screen.queryByText(/^Unpaid/)).not.toBeInTheDocument();
    expect(screen.queryByText('$20,000')).not.toBeInTheDocument();
  });
  it('the sum under Unpaid names the withheld tax', () => {
    const { unmount } = withheldBill({}, []);
    expect(screen.getByText('$1,090,000')).toBeInTheDocument();
    expect(screen.getByTestId('money-unpaid-sum')).toHaveTextContent(/^Invoiced \$1,110,000 − withheld tax \$20,000$/);
    unmount();
    withheldBill({ amount: 1_000_000, tax_treatment: 'exclusive' }, [{ amount: 90_000, status: 'Paid' }]);
    expect(screen.getAllByText('$1,000,000')).toHaveLength(2); // Unpaid and Invoiced
    expect(screen.getByTestId('money-unpaid-sum')).toHaveTextContent(/^Before tax \$1,000,000 \+ tax \$110,000 − withheld tax \$20,000 − paid \$90,000$/);
  });

  it('#3864 a bill kept in an accounting system keeps its outstanding amount and shows no sum', () => {
    render(<ProcurementMoneySummary procurement={procurement} linkedDocuments={[overdueInvoice]} isEngineer={false} budgetSignal={null} />, { wrapper: MemoryRouter });
    const money = screen.getByTestId('procurement-money-summary');
    expect(within(money).getByText('Unpaid')).toBeInTheDocument();
    expect(within(money).queryByTestId('money-unpaid-sum')).not.toBeInTheDocument();
  });

  it('shows a recorded procurement total when its request amount is missing', () => {
    const missingRequestAmount = {
      ...procurement,
      total_value: 3400,
      purchase_requests: [{ amount: null }],
    } as unknown as ProcurementDetail;
    render(<ProcurementMoneySummary procurement={missingRequestAmount} linkedDocuments={[]} isEngineer={false} budgetSignal={null} />);

    const money = screen.getByTestId('procurement-money-summary');
    expect(within(money).getByText('$3,400')).toBeInTheDocument();
    expect(money).not.toHaveTextContent('amount not recorded');
  });

  it('a purchase that started at the order stage reports ONE hidden figure — the order — not the request (#2345 row 6)', async () => {
    const orderStarted = {
      ...procurement,
      total_value: null,
      purchase_orders: [{ amount: null }],
    } as unknown as ProcurementDetail;
    render(
      <FigureScope>
        <ProcurementMoneySummary procurement={orderStarted} linkedDocuments={[]} isEngineer={false} budgetSignal={null} />
      </FigureScope>,
    );

    // The order amount is genuinely unrecorded; a purchase with no request has no request figure to hide.
    // The record's one hidden-figures line sits in the Money block, under the figures it reports on.
    const line = within(screen.getByTestId('procurement-money-summary')).getByTestId('figures-hidden');
    expect(line).toHaveTextContent('1 figure hidden');
    expect(await screen.findByText(/purchase order amount not recorded/i)).toBeInTheDocument();
    expect(screen.queryByText(/purchase request/i)).not.toBeInTheDocument();
  });

  it('a purchase with a request whose amount is missing still reports the request (#2345 row 6)', async () => {
    const requestOnly = {
      ...procurement,
      total_value: null,
      purchase_requests: [{ amount: null }],
    } as unknown as ProcurementDetail;
    render(
      <FigureScope>
        <ProcurementMoneySummary procurement={requestOnly} linkedDocuments={[]} isEngineer={false} budgetSignal={null} />
      </FigureScope>,
    );

    // The count is on the face; only the reason sits behind Why.
    const line = within(screen.getByTestId('procurement-money-summary')).getByTestId('figures-hidden');
    expect(line).toHaveTextContent('1 figure hidden');
    expect(await screen.findByText(/purchase request amount not recorded/i)).toBeInTheDocument();
  });

  it('P5: the timeline note and the Full history link are both reachable and the link still works', async () => {
    const onFullHistory = vi.fn();
    render(<ProcurementTimeline procurement={procurement} ledgerRows={[]} linkedDocuments={[]} isEngineer={false} canWriteFiles={false} uploadedById={null} onFullHistory={onFullHistory} />, { wrapper: MemoryRouter });

    await userEvent.click(screen.getByRole('button', { name: 'Full history' }));
    expect(onFullHistory).toHaveBeenCalledTimes(1);
  });
});


describe('procurement budget signal currency', () => {
  it('AC-RB-018: an ordered purchase is counted once: budget 1000, open orders 100 (include it), reserved 200, spent 0 → "Left in budget $700"', () => {
    positionsState.spent = '0.00';
    render(<ProcurementBudgetSignal projectId="p-1" totalValue={50} status="Ordered" currency="USD" />);
    expect(screen.getByText('Left in budget $700')).toBeInTheDocument();
  });
  it('recorded spending is subtracted too: spent 150 → $550', () => {
    positionsState.spent = '150.00';
    render(<ProcurementBudgetSignal projectId="p-1" totalValue={50} status="Ordered" currency="USD" />);
    expect(screen.getByText('Left in budget $550')).toBeInTheDocument();
  });
  it('spending not known → the amount without spending, in the panel\'s own wording, never under "Left in budget"', () => {
    positionsState.spent = null;
    render(<ProcurementBudgetSignal projectId="p-1" totalValue={50} status="Ordered" currency="USD" />);
    // budget 1000 − open orders 100 − reserved 200 = 700, the order already inside open orders
    expect(screen.getByText('Without spending: $700 left after orders, reserved and this purchase.')).toBeInTheDocument();
    expect(screen.queryByText(/left in budget/i)).toBeNull();
    expect(screen.queryByText(/not known/i)).toBeNull();
  });
  it('does not compare a foreign request with project headroom', () => {
    positionsState.spent = '0.00';
    render(<ProcurementBudgetSignal projectId="p-1" totalValue={50} status="Requested" currency="EUR" />);
    expect(screen.getByText(/comparison unavailable/i)).toBeInTheDocument();
  });
});

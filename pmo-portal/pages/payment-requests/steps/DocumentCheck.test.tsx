import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ items: vi.fn(), matches: vi.fn(), settings: vi.fn(), record: vi.fn(), decide: vi.fn(), rows: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-me', org_id: 'o' } }) }));
vi.mock('@/src/lib/repositories/threeWayMatch', () => ({ threeWayMatchRepository: { orderedItems: h.items, purchaseBillMatches: h.matches, settings: h.settings } }));
vi.mock('../RequiredDocumentRows', () => ({ RequiredDocumentRows: (props: unknown) => { h.rows(props); return <div>documents</div>; } }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  paymentRequestKeys: { all: () => ['payment-requests', 'o'] },
  usePaymentRequestMutations: () => ({ decide: { mutateAsync: h.decide }, recordMatchLines: { mutateAsync: h.record } }),
}));
import { DocumentCheck } from './DocumentCheck';
import { StepActions } from './StepActions';
import { detailOf, step } from './testDetail';
import { draw } from './testWrap';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

const checking = (over: Parameters<typeof detailOf>[0] = {}): PaymentRequestDetail => detailOf({ steps: [step('documents', 'waiting')], received_items: [{ item_id: 'i1', quantity: 12 }, { item_id: 'i2', quantity: 0 }], ...over, may: { decide_step_id: 's-documents', record_match_lines: true, ...over.may } });
const both = (detail: PaymentRequestDetail) => draw(<><StepActions detail={detail} /><DocumentCheck detail={detail} /></>);

describe('DocumentCheck', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.items.mockResolvedValue([{ id: 'i1', name: 'Crane hour', quantity: '40', rate: '100' }, { id: 'i2', name: 'Diesel', quantity: '10', rate: '5' }]);
    h.settings.mockResolvedValue({ enabled: true, quantityTolerancePct: '0', amountTolerancePct: '1' });
    h.matches.mockResolvedValue(new Map([['b1', { lines: [{ itemId: 'i1', received: '5', billedToDate: '2' }] }]]));
    h.record.mockResolvedValue(undefined); h.decide.mockResolvedValue({});
  });

  it('is for the holder of the document check only', () => {
    const { container } = draw(<DocumentCheck detail={detailOf({ steps: [step('documents', 'waiting')] })} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('reads nothing and has no lines when the purchase does not use item matching', () => {
    draw(<DocumentCheck detail={checking({ may: { record_match_lines: false } })} />);
    expect(screen.queryByRole('region', { name: 'Invoice lines' })).not.toBeInTheDocument();
    expect(h.items).not.toHaveBeenCalled();
    expect(h.settings).not.toHaveBeenCalled();
  });
  it('shows each item with what was ordered, billed before and received, and its result', async () => {
    draw(<DocumentCheck detail={checking()} />);
    const row = within(await screen.findByTestId('request-match-line-i1'));
    expect(row.getByText('Ordered 40 · billed 2')).toBeInTheDocument();
    expect(row.getByText('12')).toBeInTheDocument();
    expect(within(screen.getByTestId('request-match-line-i2')).getByText('0')).toBeInTheDocument();
    await userEvent.type(row.getByLabelText('Billed, Crane hour'), '10');
    expect(row.getByText('Match')).toBeInTheDocument();
    await userEvent.type(row.getByLabelText('Billed, Crane hour'), '0');
    expect(row.getByText('Exceeds received')).toBeInTheDocument();
    expect(screen.getByText('1 line does not match')).toBeInTheDocument();
    expect(screen.getByText('Organisation tolerance: quantity 0%, amount 1%')).toBeInTheDocument();
    expect(screen.getByText('The invoice will be held by the match')).toBeInTheDocument();
  });
  it('a difference never refuses the decision: the lines are saved, then the step is approved', async () => {
    both(checking({ match_lines: [{ item_id: 'i2', quantity: 1, rate: 5 } as never] }));
    await userEvent.type(await screen.findByLabelText('Billed, Crane hour'), '99');
    await userEvent.click(screen.getByRole('button', { name: 'Documents complete' }));
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith({ stepId: 's-documents', decision: 'approve' }));
    expect(h.record).toHaveBeenCalledWith({ requestId: 'r1', lines: [{ item_id: 'i1', quantity: 99, rate: 100 }, { item_id: 'i2', quantity: 1, rate: 5 }], expected: [{ item_id: 'i2', quantity: 1, rate: 5 }] });
    expect(h.record.mock.invocationCallOrder[0]).toBeLessThan(h.decide.mock.invocationCallOrder[0]);
  });
  it('does not save lines that did not change, nor empty lines', async () => {
    both(checking());
    await screen.findByLabelText('Billed, Crane hour');
    await userEvent.click(screen.getByRole('button', { name: 'Documents complete' }));
    await waitFor(() => expect(h.decide).toHaveBeenCalled());
    expect(h.record).not.toHaveBeenCalled();
  });
  it('a quantity that cannot be read stops the approval and says where', async () => {
    both(checking());
    await userEvent.type(await screen.findByLabelText('Billed, Crane hour'), '0');
    expect(screen.getByText('Enter a quantity above 0 with at most 3 decimal places.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Documents complete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Documents complete' })).toHaveAccessibleDescription('Correct the invoice lines');
  });
  it('a lost read says so and can be read again; the decision stays open', async () => {
    h.items.mockRejectedValueOnce(new Error('offline'));
    both(checking());
    await userEvent.click(await screen.findByRole('button', { name: /try again|retry/i }));
    expect(await screen.findByTestId('request-match-line-i1')).toBeInTheDocument();
  });
  it('warns once for each similar bill and links to it', () => {
    draw(<DocumentCheck detail={checking({ may: { record_match_lines: false }, similar_bills: [
      { kind: 'bill', id: 'b9', procurement_id: 'pr9', number: 'B-9', supplier_name: 'Crane Supplier', invoice_number: null, invoice_date: '2026-10-30', amount: 1000, currency: 'IDR' },
      { kind: 'request', id: 'r9', procurement_id: 'pr9', number: 'R-9', supplier_name: 'Crane Supplier', invoice_number: null, invoice_date: '2026-10-30', amount: 1000, currency: 'IDR' },
    ] })} />);
    expect(screen.getAllByText('Similar invoice without a number')).toHaveLength(2);
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/procurement/pr9', '/payment-requests/r9']);
  });
  it('draws the documents of the request as read only rows', () => {
    draw(<DocumentCheck detail={checking({ may: { record_match_lines: false } })} />);
    expect(h.rows).toHaveBeenCalledWith({ documents: [], files: [], requestId: 'r1', canEdit: false });
  });
});

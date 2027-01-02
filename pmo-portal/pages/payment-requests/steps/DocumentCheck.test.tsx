import { useState } from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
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
import { StepRefusal } from './StepRefusal';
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
    h.record.mockResolvedValue('seen-with-lines'); h.decide.mockResolvedValue({});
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
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith({ stepId: 's-documents', decision: 'approve', seen: 'seen-with-lines' }));
    expect(h.record).toHaveBeenCalledWith({ requestId: 'r1', lines: [{ item_id: 'i1', quantity: 99, rate: 100 }, { item_id: 'i2', quantity: 1, rate: 5 }], seen: 'seen-documents' });
    expect(h.record.mock.invocationCallOrder[0]).toBeLessThan(h.decide.mock.invocationCallOrder[0]);
  });
  it('does not save lines that did not change, nor empty lines', async () => {
    both(checking());
    await screen.findByLabelText('Billed, Crane hour');
    await userEvent.click(screen.getByRole('button', { name: 'Documents complete' }));
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith({ stepId: 's-documents', decision: 'approve', seen: 'seen-documents' }));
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

const line = (item_id: string, quantity: number, rate: number) => ({ item_id, quantity, rate }) as never;
/** The page of one request. `arrive` gives it a newer read while the person works. */
const openPage = (first: PaymentRequestDetail) => {
  let arrive: (next: PaymentRequestDetail) => void = () => {};
  const Page = () => {
    const [detail, setDetail] = useState(first);
    arrive = setDetail;
    return <><StepRefusal detail={detail} /><StepActions detail={detail} /><DocumentCheck detail={detail} /></>;
  };
  draw(<Page />);
  return (next: PaymentRequestDetail) => act(() => arrive(next));
};

/** The same request after another person changed it. */
const later = (over: Parameters<typeof checking>[0]) => { const detail = checking(over); return { ...detail, steps: detail.steps.map((step) => (step.seen ? { ...step, seen: 'seen-later' } : step)) }; };

describe('lines that another person saves while a person types', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.items.mockResolvedValue([{ id: 'i1', name: 'Crane hour', quantity: '40', rate: '100' }, { id: 'i2', name: 'Diesel', quantity: '10', rate: '5' }]);
    h.settings.mockResolvedValue({ enabled: true, quantityTolerancePct: '0', amountTolerancePct: '1' });
    h.matches.mockResolvedValue(new Map());
    h.record.mockResolvedValue('seen-with-lines'); h.decide.mockResolvedValue({});
  });
  const billed = (name: string) => screen.getByLabelText(`Billed, ${name}`);
  const approve = () => userEvent.click(screen.getByRole('button', { name: 'Documents complete' }));

  it('an open draft keeps every value, and the save names what the person had read', async () => {
    const arrive = openPage(checking({ match_lines: [line('i2', 1, 5)] }));
    await userEvent.type(await screen.findByLabelText('Billed, Crane hour'), '9');
    arrive(later({ match_lines: [line('i2', 7, 6)] }));
    expect(billed('Crane hour')).toHaveValue('9');
    expect(billed('Diesel')).toHaveValue('1');
    h.record.mockRejectedValue(Object.assign(new Error('PR_CHANGED: This request changed. Read it again.'), { code: '23514' }));
    await approve();
    await waitFor(() => expect(h.record).toHaveBeenCalledWith({ requestId: 'r1', lines: [{ item_id: 'i1', quantity: 9, rate: 100 }, { item_id: 'i2', quantity: 1, rate: 5 }], seen: 'seen-documents' }));
    expect(h.decide).not.toHaveBeenCalled();
    expect(await screen.findByText('This request changed while you read it')).toBeInTheDocument();
    expect(screen.queryByText(/The page shows the new state/)).not.toBeInTheDocument();
    expect(billed('Crane hour')).toHaveValue('9');
  });
  it('loads the new lines on request, and the next save starts from them', async () => {
    const arrive = openPage(checking({ match_lines: [line('i2', 1, 5)] }));
    await userEvent.type(await screen.findByLabelText('Billed, Crane hour'), '9');
    expect(screen.queryByRole('button', { name: 'Load the new lines' })).not.toBeInTheDocument();
    arrive(later({ match_lines: [line('i2', 7, 6)] }));
    await userEvent.click(screen.getByRole('button', { name: 'Load the new lines' }));
    expect(billed('Crane hour')).toHaveValue('');
    expect(billed('Crane hour')).toHaveFocus();
    expect(billed('Diesel')).toHaveValue('7');
    expect(screen.queryByRole('button', { name: 'Load the new lines' })).not.toBeInTheDocument();
    await userEvent.type(billed('Crane hour'), '2');
    await approve();
    await waitFor(() => expect(h.decide).toHaveBeenCalled());
    expect(h.record).toHaveBeenCalledWith(expect.objectContaining({ seen: 'seen-later' }));
  });
  it('a draft that equals the lines it started from still asks the database when the saved lines are other ones', async () => {
    const arrive = openPage(checking({ match_lines: [line('i2', 1, 5)] }));
    await userEvent.type(await screen.findByLabelText('Billed, Crane hour'), '9');
    await userEvent.clear(billed('Crane hour'));
    arrive(later({ match_lines: [line('i2', 7, 6)] }));
    await approve();
    await waitFor(() => expect(h.record).toHaveBeenCalledWith({ requestId: 'r1', lines: [{ item_id: 'i2', quantity: 1, rate: 5 }], seen: 'seen-documents' }));
  });
  it('without a draft the page follows the saved lines', async () => {
    const arrive = openPage(checking({ match_lines: [line('i2', 1, 5)] }));
    await screen.findByLabelText('Billed, Diesel');
    arrive(later({ match_lines: [line('i2', 7, 6)] }));
    expect(billed('Diesel')).toHaveValue('7');
    expect(screen.queryByRole('button', { name: 'Load the new lines' })).not.toBeInTheDocument();
  });
  it('lines that this person saved are not lines of another person', async () => {
    h.decide.mockRejectedValueOnce(Object.assign(new Error('PR_GATE: awaiting_approval'), { code: '23514' }));
    const arrive = openPage(checking());
    await userEvent.type(await screen.findByLabelText('Billed, Crane hour'), '9');
    await approve();
    await waitFor(() => expect(h.decide).toHaveBeenCalledTimes(1));
    arrive(checking({ match_lines: [line('i1', 9, 100)] }));
    expect(screen.queryByRole('button', { name: 'Load the new lines' })).not.toBeInTheDocument();
    await approve();
    await waitFor(() => expect(h.decide).toHaveBeenCalledTimes(2));
    expect(h.record).toHaveBeenCalledTimes(1);
  });
});

import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ admin: true, narrow: false, move: vi.fn(), rate: null as unknown, me: 'u-me' }));
vi.mock('@/src/hooks/useIsNarrow', () => ({ useIsNarrow: () => h.narrow }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.admin }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.me, org_id: 'o' } }) }));
vi.mock('@/src/hooks/useVendorTaxDefault', () => ({ useVendorTaxDefault: () => h.rate }));
vi.mock('./MatchLines', () => ({ MatchLines: ({ notes }: { notes: string }) => <div>lines for {notes}</div> }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({ paymentRequestKeys: { all: () => ['payment-requests', 'o'] }, usePaymentRequestMutations: () => ({ decide: { mutateAsync: vi.fn() }, moveRoute: { mutateAsync: h.move, isPending: false } }) }));
import { FinanceApproval, NoReceipts } from './FinanceApproval';
import { FastTrack } from './FastTrack';
import { StepActions } from './StepActions';
import { useMoveRoute } from './moveRoute';
import { detailOf, step } from './testDetail';
import { draw } from './testWrap';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

const order = { approved_total: 2000, billed_total: 300, received_value: 1500, this_request: 1000, currency: 'IDR' };
const chosen = { withheld_type: 'pph23', withheld_amount: 20, at: '2026-11-05T02:00:00Z', by_id: 'u-2', by_name: 'Lina' } as const;
const finance = (over: Parameters<typeof detailOf>[0] = {}) => detailOf({ steps: [step('tax', 'done', { tax_type: 'pph23', tax_amount: 20 }), step('finance', 'waiting')], tax_choice: chosen, order_comparison: order, ...over, may: { decide_step_id: 's-finance', ...over.may } });
const valueOf = (label: string) => screen.getByText(label).nextSibling?.textContent?.replace(/\s/g, ' ');

beforeEach(() => { vi.clearAllMocks(); h.rate = null; h.narrow = false; h.me = 'u-me'; h.move.mockResolvedValue({}); });

describe('FinanceApproval', () => {
  it('compares the request with the order, the receipts and the earlier bills, before tax', () => {
    draw(<FinanceApproval detail={finance()} />);
    expect(valueOf('Before tax')).toBe('IDR 1,000');
    expect(valueOf('VAT')).toBe('IDR 110');
    expect(valueOf('PPh 23 withheld')).toBe('−IDR 20');
    expect(valueOf('Paid to supplier')).toBe('IDR 1,090');
    expect(valueOf('Order')).toBe('IDR 2,000');
    expect(valueOf('Already received')).toBe('IDR 1,500');
    expect(valueOf('Billed before')).toBe('IDR 300');
    expect(valueOf('Left on the order after this')).toBe('IDR 700');
    expect(screen.getByText('The order and the receipts are counted before tax.')).toBeInTheDocument();
  });
  it('names the person and the day of the tax choice', () => {
    draw(<FinanceApproval detail={finance()} />);
    expect(screen.getByText(/Withheld tax chosen by Lina, 5 Nov/)).toBeInTheDocument();
  });
  it('names no withheld tax when the tax check is off', () => {
    draw(<FinanceApproval detail={finance({ steps: [step('tax', 'not_used'), step('finance', 'waiting')], tax_choice: null })} />);
    expect(screen.queryByText(/withheld/)).not.toBeInTheDocument();
    expect(valueOf('Paid to supplier')).toBe('IDR 1,110');
  });
  it('shows no comparison to a person who may not see prices', () => {
    draw(<FinanceApproval detail={finance({ order_comparison: null })} />);
    expect(screen.queryByText('Order')).not.toBeInTheDocument();
  });
  it('asks for the lines only when the document check is off', () => {
    const { unmount } = draw(<FinanceApproval detail={finance()} />);
    expect(screen.queryByText(/lines for/)).not.toBeInTheDocument();
    unmount();
    draw(<FinanceApproval detail={finance({ may: { record_match_lines: true } })} />);
    expect(screen.getByText('lines for finance')).toBeInTheDocument();
  });
  it('the project approver sees what was received and not billed yet', () => {
    draw(<FinanceApproval detail={finance({ steps: [step('project', 'waiting')], may: { decide_step_id: 's-project' } })} />);
    expect(valueOf('Received, not billed yet')).toBe('IDR 1,200');
  });
  it('says that the value of the receipts is not recorded, only while the skip rule is on', () => {
    const project = { steps: [step('project', 'waiting')], may: { decide_step_id: 's-project' } };
    const { unmount } = draw(<NoReceipts detail={finance({ ...project, order_comparison: { ...order, received_value: 0 } })} />);
    expect(screen.queryByText('Received value not recorded')).not.toBeInTheDocument();
    unmount();
    draw(<NoReceipts detail={finance({ ...project, received_value_missing: true, order_comparison: null })} />);
    expect(screen.getByText('Received value not recorded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Record receipt' })).toHaveAttribute('href', '/procurement/pr1');
  });
});

const fast = (over: Parameters<typeof detailOf>[0] = {}) => detailOf({ steps: [step('fast_track', 'waiting')], order_comparison: order, holders: [{ step: 'fast_track', opened_at: '2026-11-03T02:00:00Z', holders: [{ id: 'u-2', name: 'Tono' }] }], ...over,
  request: { handling: 'fast_track', handling_reason: 'The crane leaves tomorrow', ...over.request }, may: { ...over.may } });

describe('FastTrack', () => {
  it('quotes the reason and estimates the tax from the rate of the supplier', () => {
    h.rate = { vatRate: 11, pphType: 'pph23', pphRate: 2 };
    draw(<FastTrack detail={fast({ may: { decide_step_id: 's-fast_track' } })} />);
    expect(screen.getByText('One check replaces all other steps')).toBeInTheDocument();
    expect(screen.getByText('Reason of Ada Requester: “The crane leaves tomorrow”')).toBeInTheDocument();
    expect(valueOf('Estimated PPh 23, 2%')).toBe('−IDR 20');
    expect(valueOf('Estimated payment')).toBe('IDR 1,090');
  });
  it('starts with the invoice total on a phone and keeps one list of amounts', () => {
    h.narrow = true;
    h.rate = { vatRate: 11, pphType: 'pph23', pphRate: 2 };
    draw(<FastTrack detail={fast({ may: { decide_step_id: 's-fast_track' } })} />);
    expect(valueOf('Invoice total')).toBe('IDR 1,110');
    expect(valueOf('Estimated payment')).toBe('IDR 1,090');
    expect(screen.queryByText('Before tax')).not.toBeInTheDocument();
    expect(valueOf('Received, not billed yet')).toBe('IDR 1,200');
    expect(screen.queryByText('Left on the order after this')).not.toBeInTheDocument();
    expect(screen.getByText('After you approve, you cannot record its payment.')).toBeInTheDocument();
  });
  it('without a rate the tax is not known yet', () => {
    draw(<FastTrack detail={fast({ may: { decide_step_id: 's-fast_track' } })} />);
    expect(valueOf('Withheld tax')).toBe('Not known yet');
  });
  it('tells the requester who checks, and shows no check', () => {
    h.me = 'u-req';
    draw(<FastTrack detail={fast()} />);
    expect(screen.getByText('You sent this request')).toBeInTheDocument();
    expect(screen.queryByText('Estimated payment')).not.toBeInTheDocument();
  });
  it('names who can check to another approver', () => {
    draw(<FastTrack detail={fast()} />);
    expect(screen.getByText('Tono checks this request')).toBeInTheDocument();
  });
  it.each([
    ['purchase_waiting', /Approve the purchase first/], ['needs_purchase_approver', /Its purchase is not approved yet/], ['purchase_closed', /Its purchase was rejected or cancelled/], ['erp_owned', /ERP owns purchases/],
    ['not_eligible', /Your role or the step settings changed/], ['paused', /Payment requests are paused/], ['own_request', /You sent this request/],
  ] as const)('tells the holder why an approval is not possible: %s', (fast_track_blocked, reason) => {
    draw(<FastTrack detail={fast({ may: { fast_track_blocked } })} />);
    expect(screen.getByText('You cannot approve this request now').parentElement).toHaveTextContent(reason);
    expect(screen.queryByText('Tono checks this request')).not.toBeInTheDocument();
  });
  it('the approval waits while a reason stands, and the return stays possible', () => {
    const detail = fast({ may: { decide_step_id: 's-fast_track', fast_track_blocked: 'needs_purchase_approver' } });
    draw(<><StepActions detail={detail} /><FastTrack detail={detail} /></>);
    expect(screen.getByRole('button', { name: 'Approve and create invoice' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Return' })).toBeEnabled();
  });
  it('is absent on a request with the normal steps', () => {
    const { container } = draw(<FastTrack detail={finance()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

const Menu = ({ detail }: { detail: PaymentRequestDetail }) => {
  const { item, dialog } = useMoveRoute(detail);
  return <>{item && <button onClick={item.onSelect}>{item.label}</button>}{dialog}</>;
};
describe('moving the route', () => {
  it('moves a waiting request to the fast track with a reason', async () => {
    draw(<Menu detail={finance({ may: { move_route: true } })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Move to fast track' }));
    await userEvent.type(await screen.findByLabelText(/Reason/), 'Today');
    await userEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(h.move).toHaveBeenCalledWith({ id: 'r1', handling: 'fast_track', reason: 'Today' });
  });
  it('a fast track request goes back to the normal steps', async () => {
    draw(<Menu detail={fast({ may: { move_route: true } })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Use the normal steps' }));
    await userEvent.type(await screen.findByLabelText(/Reason/), 'Not urgent');
    await userEvent.click(screen.getAllByRole('button', { name: 'Use the normal steps' }).at(-1)!);
    expect(h.move).toHaveBeenCalledWith({ id: 'r1', handling: 'normal', reason: 'Not urgent' });
  });
  it('is not offered when the read does not allow it', () => {
    draw(<Menu detail={finance()} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

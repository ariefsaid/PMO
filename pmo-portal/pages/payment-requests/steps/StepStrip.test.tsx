import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-me', org_id: 'o' } }) }));
import { StepStrip } from './StepStrip';
import { detailOf, step } from './testDetail';

const cells = () => screen.getAllByRole('listitem').map((c) => c.textContent);
const waitsFor = (name: 'documents' | 'tax' | 'finance' | 'fast_track', ...holders: [string, string][]) => ({ step: name, opened_at: '2026-11-04T02:00:00Z', holders: holders.map(([id, n]) => ({ id, name: n })) });

describe('StepStrip', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-06T02:00:00Z') }); });

  it('names the person and the date of each step, and both people while both checks wait', () => {
    render(<StepStrip detail={detailOf({
      steps: [step('project', 'done', { decided_by_name: 'Budi', decided_at: '2026-11-03T06:00:00Z' }), step('documents', 'waiting'), step('tax', 'waiting')],
      holders: [waitsFor('documents', ['u-me', 'Lina']), waitsFor('tax', ['u-2', 'Dodi'])],
    })} />);
    expect(cells()).toEqual(['Project approvalBudi, 3 Nov', 'Document checkWaiting for you since 4 Nov', 'Tax checkWaiting for Dodi since 4 Nov', 'Finance approvalNot started', 'PaymentNot started']);
  });
  it('under a notice that names the person, a phone gives the dates only', () => {
    render(<StepStrip short detail={detailOf({ request: { wanted_payment_date: '2026-11-14' }, steps: [step('project', 'waiting')], holders: [{ ...waitsFor('tax', ['u-2', 'Budi']), step: 'project' }] })} />);
    expect(cells()[0]).toBe('Project approvalWaiting since 4 Nov');
    expect(cells().at(-1)).toBe('PaymentWanted by 14 Nov');
  });
  it('puts the reader first when several people may decide', () => {
    render(<StepStrip detail={detailOf({ request: { handling: 'fast_track' }, steps: [step('fast_track', 'waiting')], holders: [waitsFor('fast_track', ['u-2', 'Tono'], ['u-me', 'Dewi'])] })} />);
    expect(cells()).toEqual(['Fast track checkWaiting for you or Tono since 4 Nov', 'PaymentNot started']);
  });
  it('says why a project approval is not needed', () => {
    render(<StepStrip detail={detailOf({ steps: [step('project', 'skipped'), step('documents', 'waiting')], holders: [waitsFor('documents', ['u-2', 'Lina'])] })} />);
    expect(cells()[0]).toBe('Project approvalNot needed: the order is approved and already received');
  });
  it('says that nobody else can approve', () => {
    render(<StepStrip detail={detailOf({ stuck: true, steps: [step('documents', 'done'), step('finance', 'waiting')], holders: [waitsFor('finance')] })} />);
    expect(screen.getByText('No other approver')).toBeInTheDocument();
  });
  it('the payment waits for Finance after the approval, and for the bill while a connected system makes it', () => {
    const steps = [step('finance', 'done', { decided_by_name: 'Tono', decided_at: '2026-11-05T02:00:00Z' })];
    const { unmount } = render(<StepStrip detail={detailOf({ request: { status: 'approved', bill_state: 'done' }, steps })} />);
    expect(cells().at(-1)).toBe('PaymentWaiting for Finance since 5 Nov');
    unmount();
    render(<StepStrip detail={detailOf({ request: { status: 'approved', bill_state: 'to_push' }, steps })} />);
    expect(cells().at(-1)).toBe('PaymentWaiting for the invoice to be created in the ERP');
  });
  it('the payment says when the connected system did not make the bill, or made it with another amount', () => {
    const at = (state: 'not_created' | 'amount_differs') => detailOf({ request: { status: 'approved', bill_state: 'to_push' }, bill_push: { state, message: null, request_total: null, bill_total: null }, steps: [step('finance', 'done')] });
    const { unmount } = render(<StepStrip detail={at('not_created')} />);
    expect(cells().at(-1)).toBe('PaymentInvoice not created in the ERP');
    unmount();
    render(<StepStrip detail={at('amount_differs')} />);
    expect(cells().at(-1)).toBe('PaymentThe amount in the ERP differs');
  });
  it('a cancelled request names who closed its open steps, and the system when the purchase was cancelled', () => {
    const closed = (data: Record<string, unknown>) => detailOf({ request: { status: 'cancelled' }, steps: [step('documents', 'cancelled')],
      events: [{ id: 'e', org_id: 'o', request_id: 'r1', kind: 'cancelled', actor_id: 'u-req', actor_name: 'Rina', at: '2026-11-04T02:00:00Z', comment: null, data } as never] });
    const { unmount } = render(<StepStrip detail={closed({})} />);
    expect(cells().slice(1)).toEqual(['Document checkCancelled by Rina, 4 Nov', 'Tax checkNever started', 'Finance approvalNever started', 'PaymentNever started']);
    unmount();
    render(<StepStrip detail={closed({ reason: 'purchase_cancelled' })} />);
    expect(cells()[1]).toBe('Document checkClosed by the system, 4 Nov');
  });
  it('a rejected purchase shows who refused it, and a draft has no steps', () => {
    const { unmount } = render(<StepStrip detail={detailOf({ request: { status: 'rejected' }, steps: [step('project', 'cancelled')],
      events: [{ id: 'e', kind: 'rejected', actor_id: 'b', actor_name: 'Budi', at: '2026-11-04T02:00:00Z', comment: 'No', data: {} } as never] })} />);
    expect(cells()).toEqual(['Project approvalRejected by Budi, 4 Nov', 'Document checkNever started', 'Tax checkNever started', 'Finance approvalNever started', 'PaymentNever started']);
    unmount();
    const { container } = render(<StepStrip detail={detailOf({ request: { status: 'draft' } })} />);
    expect(container).toBeEmptyDOMElement();
  });
});

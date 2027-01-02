import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ decide: vi.fn(), narrow: false }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-me', org_id: 'o' } }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'o' }));
vi.mock('@/src/hooks/useIsNarrow', () => ({ useIsNarrow: () => h.narrow }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  paymentRequestKeys: { all: () => ['payment-requests', 'o'] }, usePaymentRequestMutations: () => ({ decide: { mutateAsync: h.decide, isPending: false } }),
}));
import { StepActions } from './StepActions';
import { StepRefusal } from './StepRefusal';
import { useStepEntry, type StepEntry } from './stepEntry';
import { detailOf, step } from './testDetail';
import { draw } from './testWrap';

const waiting = (name: 'project' | 'documents' | 'tax' | 'finance' | 'fast_track', request = {}) =>
  detailOf({ request: { handling: name === 'fast_track' ? 'fast_track' : 'normal', ...request }, steps: [step(name, 'waiting')], may: { decide_step_id: `s-${name}` } });
const Panel: React.FC<{ entry: StepEntry }> = ({ entry }) => { useStepEntry('s-tax', 'tax', entry); return null; };

describe('StepActions', () => {
  beforeEach(() => { vi.clearAllMocks(); h.narrow = false; h.decide.mockResolvedValue({}); });

  it.each([['project', 'Approve'], ['documents', 'Documents complete'], ['tax', 'Tax checked'], ['finance', 'Approve and create invoice'], ['fast_track', 'Approve and create invoice']] as const)('names the decision of the %s step', async (name, label) => {
    draw(<StepActions detail={waiting(name)} />);
    await userEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith({ stepId: `s-${name}`, decision: 'approve' }));
  });
  it('shows nothing to a person who may not decide', () => {
    draw(<StepActions detail={detailOf({ steps: [step('documents', 'waiting')] })} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
  it('returns only with a comment', async () => {
    draw(<StepActions detail={waiting('documents')} />);
    await userEvent.click(screen.getByRole('button', { name: 'Return' }));
    const dialog = await screen.findByRole('dialog', { name: 'Return Crane, October' });
    const confirm = () => screen.getAllByRole('button', { name: 'Return' }).find((b) => dialog.contains(b))!;
    expect(confirm()).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Comment for the requester/), 'No stamp');
    await userEvent.click(confirm());
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith({ stepId: 's-documents', decision: 'return', comment: 'No stamp' }));
  });
  it('waits for the panel of the step: the reason stands beside the inactive action', async () => {
    draw(<><Panel entry={{ reason: 'Choose the withheld tax' }} /><StepActions detail={waiting('tax')} /></>);
    const approve = screen.getByRole('button', { name: 'Tax checked' });
    expect(approve).toBeDisabled();
    expect(approve).toHaveAccessibleDescription('Choose the withheld tax');
    expect(screen.getByRole('button', { name: 'Return' })).toBeEnabled();
  });
  it('saves what the panel holds first, then sends its values with the approval', async () => {
    const order: string[] = [];
    h.decide.mockImplementation(async () => { order.push('decide'); return {}; });
    draw(<><Panel entry={{ reason: null, before: async () => { order.push('lines'); }, input: () => ({ taxType: 'pph23', taxAmount: 20, comment: null }) }} /><StepActions detail={waiting('tax')} /></>);
    await userEvent.click(screen.getByRole('button', { name: 'Tax checked' }));
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith({ stepId: 's-tax', decision: 'approve', taxType: 'pph23', taxAmount: 20, comment: null }));
    expect(order).toEqual(['lines', 'decide']);
  });
  it('on a phone the decision is in the bottom bar', () => {
    h.narrow = true;
    draw(<StepActions detail={waiting('fast_track')} />);
    expect(screen.getByTestId('mobile-decision-bar')).toHaveTextContent('ReturnApprove');
  });
});

describe('a refused decision', () => {
  beforeEach(() => { vi.clearAllMocks(); h.narrow = false; });
  const refuse = async (message: string, detail = waiting('finance')) => {
    h.decide.mockRejectedValue(Object.assign(new Error(message), { code: '23514' }));
    const view = draw(<><StepActions detail={detail} /><StepRefusal detail={detail} /></>);
    await userEvent.click(screen.getByRole('button', { name: 'Approve and create invoice' }));
    return view;
  };
  it('names the gate of the purchase and opens the purchase', async () => {
    await refuse('PR_GATE: gate_receipt_before_invoice');
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot approve yet');
    expect(screen.getByRole('alert')).toHaveTextContent('Your organisation requires a goods receipt before an invoice. Record the receipt first.');
    expect(screen.getByRole('link', { name: 'Open purchase' })).toHaveAttribute('href', '/procurement/pr1');
  });
  it('says that the purchase is not approved', async () => {
    await refuse('PR_GATE: awaiting_approval');
    expect(await screen.findByRole('alert')).toHaveTextContent('Purchase Crane is not approved yet. The invoice can be created only after the purchase is approved.');
  });
  it('says that this person does not hold the step any more', async () => {
    await refuse('PR_NOT_HOLDER: not yours');
    expect(await screen.findByText('You no longer hold this step')).toBeInTheDocument();
    expect(screen.getByText(/nothing was saved/)).toBeInTheDocument();
  });
  it('names both currencies when they differ', async () => {
    const detail = detailOf({ request: { currency: 'USD' }, steps: [step('finance', 'waiting')], may: { decide_step_id: 's-finance' }, order_comparison: { approved_total: 1, billed_total: 0, received_value: 0, this_request: 0, currency: 'IDR' } });
    await refuse('PR_CURRENCY: no', detail);
    expect(await screen.findByRole('alert')).toHaveTextContent('The currency of the request (USD) differs from the order (IDR). Return it to the requester to correct.');
  });
  it('any other refusal keeps its own sentence', async () => {
    await refuse('PR_SECOND_PERSON: two people');
    expect(await screen.findByRole('alert')).toHaveTextContent(/two different people/i);
  });
});

import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'o' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
import { draw } from '@/pages/payment-requests/steps/testWrap';
import type { WaitingDecisionRow } from '@/src/lib/db/waitingDecisions';
import { WaitingDecisionSection } from './WaitingDecisionSection';

type Facts = Partial<Pick<WaitingDecisionRow, 'requesterName' | 'amount' | 'currency' | 'projectName'>>;
const row = (createdAt: string, facts: Facts = {}) => ({ kind: 'payment_request', recordId: 'r1', projectId: null, title: 'PP-0001 · Rental', createdAt, ...facts });
const inbox = (createdAt: string, facts?: Facts) => draw(<WaitingDecisionSection kind="payment_request" entries={[{ kind: 'payment_request', row: row(createdAt, facts) }] as never} />);

describe('a payment request in the Approvals inbox', () => {
  it('opens the page where it is decided and takes no decision here', () => {
    inbox('2026-11-03T05:00:00Z');
    expect(screen.getByRole('link', { name: 'PP-0001 · Rental' })).toHaveAttribute('href', '/payment-requests/r1');
    expect(screen.getByText('Check the documents on its page.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
  it('the chosen request names its requester, its total and its project', () => {
    draw(<WaitingDecisionSection kind="payment_request" selectedRecordId="r1" entries={[{ kind: 'payment_request', row: row('2026-11-03T05:00:00Z', { requesterName: 'Rina', projectName: 'Warehouse', amount: 1110, currency: 'USD' }) }] as never} />);
    expect(screen.getByText('Requested by').nextSibling).toHaveTextContent('Rina');
    expect(screen.getByText('Amount').nextSibling).toHaveTextContent('$1,110');
    expect(screen.getByText('Project').nextSibling).toHaveTextContent('Warehouse');
  });
  it('shows who asks, for which project and how much', () => {
    inbox('2026-11-03T05:00:00Z', { requesterName: 'Ada', projectName: 'Tower A', amount: 1110000, currency: 'IDR' });
    expect(screen.getByTestId('payment-request-facts').textContent?.replace(/\u00a0/g, ' ')).toBe('Ada · Tower A · IDR 1,110,000');
  });
  it('leaves out an amount that the reader may not see, and a project that the request does not have', () => {
    inbox('2026-11-03T05:00:00Z', { requesterName: 'Ada', projectName: null, amount: null, currency: 'IDR' });
    expect(screen.getByTestId('payment-request-facts')).toHaveTextContent(/^Ada$/);
  });
});

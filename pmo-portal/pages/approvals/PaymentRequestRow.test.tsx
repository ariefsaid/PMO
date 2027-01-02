import { screen } from '@testing-library/react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'o' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }) }));
import { draw } from '@/pages/payment-requests/steps/testWrap';
import { WaitingDecisionSection } from './WaitingDecisionSection';

const row = (createdAt: string) => ({ kind: 'payment_request', recordId: 'r1', projectId: null, title: 'PP-0001 · Rental', createdAt });
const inbox = (createdAt: string) => draw(<WaitingDecisionSection kind="payment_request" entries={[{ kind: 'payment_request', row: row(createdAt) }] as never} />);

describe('a payment request in the Approvals inbox', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-05T05:00:00Z')); });
  afterEach(() => vi.useRealTimers());

  it('says how long it waits and opens the page where it is decided', () => {
    inbox('2026-11-03T05:00:00Z');
    expect(screen.getByText('2 days')).toBeInTheDocument();
    expect(screen.getByText('Check the documents on its page.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open request, PP-0001 · Rental' })).toHaveAttribute('href', '/payment-requests/r1');
  });
  it('says today for a request of today', () => {
    inbox('2026-11-05T04:00:00Z');
    expect(screen.getByText('Today')).toBeInTheDocument();
  });
  it('takes no decision here', () => {
    inbox('2026-11-03T05:00:00Z');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

// #2085: a list of buttons must say which activity each one edits or deletes.
const row = (id: string, o: Record<string, unknown>) => ({
  id, contact_id: 'ct1', kind: 'Call', subject: null, body: null, occurred_at: '2026-05-15T10:00:00Z', ...o,
});
const mut = { mutateAsync: vi.fn(), isPending: false };
vi.mock('@/src/hooks/useContacts', () => ({
  useContactsByCompany: () => ({
    data: [{ id: 'ct1', full_name: 'Jane Doe' }, { id: 'ct2', full_name: 'Sam Roe' }],
    isPending: false, isError: false, refetch: vi.fn(),
  }),
  useCompanyActivities: () => ({
    data: [
      row('a1', { subject: 'Kickoff call' }),
      row('a2', { subject: 'Kickoff call', contact_id: 'ct2' }),
      row('a3', { body: 'Asked for a price' }),
    ],
    isPending: false, isError: false, refetch: vi.fn(), hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(),
  }),
  useContactMutations: () => ({ logActivity: mut, updateActivity: mut, deleteActivity: mut }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));

import { AccountActivityCard } from './AccountActivityCard';

it.each(['Edit activity', 'Delete activity'])('three activities have three different "%s" names', (action) => {
  render(<ToastProvider><MemoryRouter><AccountActivityCard companyId="co1" /></MemoryRouter></ToastProvider>);
  const names = screen.getAllByRole('button', { name: new RegExp(`^${action}`) }).map((b) => b.getAttribute('aria-label'));
  expect(names).toEqual([
    expect.stringMatching(new RegExp(`^${action}: Kickoff call, Jane Doe, .*15`)),
    expect.stringMatching(new RegExp(`^${action}: Kickoff call, Sam Roe, .*15`)),
    expect.stringMatching(new RegExp(`^${action}: Asked for a price, Jane Doe, .*15`)),
  ]);
  expect(new Set(names).size).toBe(3);
});

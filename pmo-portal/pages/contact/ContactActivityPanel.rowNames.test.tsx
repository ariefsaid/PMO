import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

// #2085: a list of buttons must say which activity each one edits or deletes.
const row = (id: string, o: Record<string, unknown>) => ({
  id, contact_id: 'ct1', kind: 'Call', subject: null, body: null, occurred_at: '2026-05-15T10:00:00Z', ...o,
});
const mut = { mutateAsync: vi.fn(), isPending: false };
const page = { isPending: false, isError: false, refetch: vi.fn(), hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn() };
vi.mock('@/src/hooks/useContacts', () => ({
  useContactActivities: () => ({
    ...page,
    data: [
      row('a1', { subject: 'Kickoff call' }),
      row('a2', { subject: 'Kickoff call', occurred_at: '2026-05-12T10:00:00Z' }),
      row('a3', { occurred_at: '2026-05-10T10:00:00Z' }),
    ],
  }),
  useContactMeetings: () => ({ ...page, data: [] }),
  useContactMutations: () => ({ logActivity: mut, updateActivity: mut, deleteActivity: mut }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));

import { ContactActivityPanel } from './ContactActivityPanel';

it.each(['Edit activity', 'Delete activity'])('three activities have three different "%s" names', (action) => {
  render(
    <ToastProvider><MemoryRouter>
      <ContactActivityPanel contactId="ct1" canLog logFormOpen={false} onLogFormOpenChange={vi.fn()} />
    </MemoryRouter></ToastProvider>,
  );
  const names = screen.getAllByRole('button', { name: new RegExp(`^${action}`) }).map((b) => b.getAttribute('aria-label'));
  expect(names).toEqual([
    expect.stringMatching(new RegExp(`^${action}: Kickoff call, .*15`)),
    expect.stringMatching(new RegExp(`^${action}: Kickoff call, .*12`)),
    expect.stringMatching(new RegExp(`^${action}: Call, .*10`)),
  ]);
  expect(new Set(names).size).toBe(3);
});

import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { MeetingGrantWithRefs } from '@/src/lib/repositories';
import MeetingSharing from './MeetingSharing';

const h = vi.hoisted(() => ({ revoke: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/src/hooks/useOrgProfilesLoader', () => ({ useOrgProfilesLoader: () => async () => [] }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/hooks/useMeetings', () => ({
  useMeetingMutations: () => ({ addGrant: { mutateAsync: vi.fn(), isPending: false }, revokeGrant: { mutateAsync: h.revoke } }),
}));

const grants = [
  { id: 'g1', user_id: 'u1', granted_by: 'me', user: { id: 'u1', full_name: 'Asha Noor' }, granter: null },
  { id: 'g2', user_id: 'u2', granted_by: 'me', user: { id: 'u2', full_name: 'Sam Member' }, granter: null },
] as unknown as MeetingGrantWithRefs[];

it('#2085 each Revoke button names the person who loses access', () => {
  render(
    <ToastProvider>
      <MeetingSharing
        meetingId="m1" meetingAuthorId="me" currentUserId="me" projectManager={null}
        attendeesQuery={{ data: [], isPending: false, isError: false }}
        grantsQuery={{ data: grants, isPending: false, isError: false, refetch: vi.fn() }}
        onError={vi.fn()}
      />
    </ToastProvider>,
  );
  expect(screen.getByRole('button', { name: 'Revoke: Asha Noor' })).toHaveTextContent(/^Revoke$/);
  fireEvent.click(screen.getByRole('button', { name: 'Revoke: Sam Member' }));
  expect(h.revoke).toHaveBeenCalledWith('g2');
});

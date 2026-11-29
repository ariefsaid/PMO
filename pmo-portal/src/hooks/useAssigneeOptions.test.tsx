import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    profile: {
      listOrgProfiles: vi.fn(async () => [
        { id: 'p1', full_name: 'Sari Surveyor', email: null, role: 'Engineer', built_in_role: 'quantity_surveyor', status: 'active' },
        { id: 'p2', full_name: 'Budi Boss', email: null, role: 'Project Manager', built_in_role: null, status: 'active' },
        { id: 'p3', full_name: 'Gone', email: null, role: 'Engineer', built_in_role: 'planner', status: 'inactive' },
      ]),
    },
  },
}));

import { useAssigneeOptions } from './useIncidents';

describe('incident assignee options name people by job role (#3193)', () => {
  it('labels with the role name, falls back to the access level, skips inactive people', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAssigneeOptions(), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toEqual([
      { value: 'p1', label: 'Sari Surveyor', sub: 'Quantity Surveyor' },
      { value: 'p2', label: 'Budi Boss', sub: 'Project Manager' },
    ]);
  });
});

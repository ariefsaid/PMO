import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { AdminReadOnlyScope } from '@/src/components/admin/AdminReadOnlyScope';
import OrgOrderNeededBy from './OrgOrderNeededBy';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { procurement: { getPoNeededByRequired: async () => false, setPoNeededByRequired: vi.fn() } } }));

describe('read-only settings page', () => {
  it('explains the shared restriction once before the controls', async () => {
    render(<QueryClientProvider client={new QueryClient()}><AdminReadOnlyScope readOnly><OrgOrderNeededBy /><OrgOrderNeededBy /></AdminReadOnlyScope></QueryClientProvider>);
    const switches = await screen.findAllByRole('switch', { name: /Require a needed-by date/ });
    expect(switches).toHaveLength(2);
    expect(switches[0]).toBeDisabled();
    expect(screen.getAllByText('Only an Admin can change this.')).toHaveLength(1);
  });

  it('keeps an individual restriction when the page has no shared notice', async () => {
    render(<QueryClientProvider client={new QueryClient()}><AdminReadOnlyScope readOnly={false}><OrgOrderNeededBy /></AdminReadOnlyScope></QueryClientProvider>);
    await screen.findByRole('switch', { name: /Require a needed-by date/ });
    expect(screen.getByText('Only an Admin can change this.')).toBeVisible();
  });
});

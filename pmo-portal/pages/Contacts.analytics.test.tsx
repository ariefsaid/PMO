import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

// empty_state_seen (FIX 1, 2026-07-13 wiring plan follow-up). Mirrors
// Contacts.test.tsx's mock harness; adds the analytics facade mock.
type Analytics = typeof import('@/src/lib/analytics');
const analytics = vi.hoisted(() => ({ trackEmptyStateSeen: vi.fn<Analytics['trackEmptyStateSeen']>() }));
vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));

vi.mock('@/src/hooks/useCompanyPartyMappings', () => ({ useCompanyPartyMappings: () => ({ ids: [], isPending: false, isError: false }) }));

vi.mock('@/src/lib/analytics', async importOriginal => ({
  ...await importOriginal<Analytics>(),
  trackEmptyStateSeen: analytics.trackEmptyStateSeen,
} satisfies Analytics));

const { h, mutations, navigateMock } = vi.hoisted(() => ({
  // #1989: the page reads ONE SERVER page, so the mock is a server stub mirroring the directory
  // read's contract (company filter + search applied before the window, exact total).
  h: {
    directory: [] as Array<Record<string, unknown>>,
    pending: false,
    error: false,
    refetch: vi.fn(),
  },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    logActivity: { mutateAsync: vi.fn(), isPending: false },
  },
  navigateMock: vi.fn(),
}));

vi.mock('@/src/hooks/useContacts', () => ({
  useContactsPage: (input: { companyId: string; search: string; page: number; pageSize: number }) => {
    const q = input.search.trim().toLowerCase();
    const matching = h.directory.filter((c) => {
      const companyOk = input.companyId === 'All' || c.company_id === input.companyId;
      const searchOk = !q || String(c.full_name).toLowerCase().includes(q) || String(c.email ?? '').toLowerCase().includes(q);
      return companyOk && searchOk;
    });
    const start = (input.page - 1) * input.pageSize;
    return {
      data: { rows: matching.slice(start, start + input.pageSize), total: matching.length },
      isPending: h.pending,
      isError: h.error,
      isFetching: false,
      refetch: h.refetch,
    };
  },
  useContactsTotal: () => ({ data: null, isPending: false, isError: false }),
  useContactsExportAll: () => ({ mutateAsync: vi.fn(async () => h.directory), isPending: false }),
  useContactMutations: () => mutations,
}));
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return { ...actual, useNavigate: () => navigateMock };
});

let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

import Contacts from './Contacts';

const renderPage = (role: Role = 'Admin') => {
  realRole = role;
  return render(
    <ToastProvider>
      <MemoryRouter>
        <Contacts />
      </MemoryRouter>
    </ToastProvider>,
  );
};

beforeEach(() => {
  h.directory = [];
  h.pending = false;
  h.error = false;
  analytics.trackEmptyStateSeen.mockClear();
  realRole = 'Admin';
});

describe('Contacts: empty_state_seen fires when there are zero contacts (FIX 1)', () => {
  it('AC: renders the empty ListState and fires empty_state_seen with state_id/role/module', async () => {
    renderPage('Finance');
    expect(screen.getByText('No contacts yet')).toBeInTheDocument();
    // The facade is loaded lazily (ListState defers the analytics chunk off the first paint).
    await waitFor(() => {
      expect(analytics.trackEmptyStateSeen).toHaveBeenCalledWith('contacts-empty', 'Finance', 'contacts');
    });
  });
});

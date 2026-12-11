import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { clearOwnershipCache } from '@/src/lib/adapterSeam/ownershipCache';
import { ownershipMock } from '@/test/domainOwnershipMock';

/**
 * #3286 role-job test — Contacts, job role Project Manager.
 *
 * A PM keeps the client-side people current: find a person, show only one company's contacts, take the list
 * away as a file.
 */

const h = vi.hoisted(() => ({
  directory: [] as Array<Record<string, unknown>>,
  refetch: vi.fn(),
  lastInput: null as Record<string, unknown> | null,
  exportAll: vi.fn(),
  companies: [] as Array<Record<string, unknown>>,
  exportXlsx: vi.fn(),
}));

vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'u-pm', org_id: 'org-1', built_in_role: 'project_manager' },
    role: 'Project Manager',
  }),
}));
vi.mock('@/src/hooks/useContacts', () => ({
  useContactsPage: (input: { companyId: string; search: string; page: number; pageSize: number }) => {
    h.lastInput = input;
    const q = input.search.trim().toLowerCase();
    const matching = h.directory.filter((contact) => {
      const companyOk = input.companyId === 'All' || contact.company_id === input.companyId;
      const searchOk = !q || String(contact.full_name).toLowerCase().includes(q) || String(contact.email ?? '').toLowerCase().includes(q);
      return companyOk && searchOk;
    });
    const start = (input.page - 1) * input.pageSize;
    return {
      data: { rows: matching.slice(start, start + input.pageSize), total: matching.length },
      isPending: false,
      isError: false,
      isPlaceholderData: false,
      isFetching: false,
      refetch: h.refetch,
    };
  },
  useContactsTotal: () => ({ data: null, isPending: false, isError: false }),
  useContactsExportAll: () => ({ mutateAsync: h.exportAll, isPending: false }),
  useContactMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    logActivity: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useCompanyPartyMappings', () => ({
  useCompanyPartyMappings: () => ({ ids: ['co-1'], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({ data: h.companies, isPending: false, isError: false, refetch: vi.fn() }),
}));

import Contacts from './Contacts';

const companies = [
  { id: 'co-1', name: 'Cascade Port Authority', type: 'Client', org_id: 'org-1', archived_at: null },
  { id: 'co-2', name: 'Steelforge Fabrication', type: 'Vendor', org_id: 'org-1', archived_at: null },
];
const contacts = [
  { id: 'ct1', full_name: 'Jane Doe', company_id: 'co-1', title: 'Buyer', email: 'jane@cascade.test', phone: null, notes: null, org_id: 'org-1', archived_at: null, created_at: '2026-01-01T00:00:00Z' },
  { id: 'ct2', full_name: 'Marcus Webb', company_id: 'co-2', title: 'Procurement Lead', email: 'm@steelforge.test', phone: null, notes: null, org_id: 'org-1', archived_at: null, created_at: '2026-02-01T00:00:00Z' },
];

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const mount = (entry = '/contacts') => render(
  <ToastProvider>
    <MemoryRouter initialEntries={[entry]}>
      <LocationProbe />
      <Contacts />
    </MemoryRouter>
  </ToastProvider>,
);

const stubWideViewport = () => {
  // The assembled block switches to its compact toolbar below 1280px; a real desktop is assumed here.
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: true,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
};

beforeEach(() => {
    stubWideViewport();
  h.directory = [...contacts];
  h.companies = [...companies];
  h.lastInput = null;
  h.refetch.mockReset();
  h.exportAll.mockReset().mockResolvedValue(contacts);
  h.exportXlsx.mockReset();
  ownershipMock.override = null;
  clearOwnershipCache();
});

describe('a Project Manager runs the contacts directory', () => {
  it('finds a person by name and shows only one company’s contacts', async () => {
    mount();
    expect(await screen.findByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByText('Marcus Webb')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search contacts'), 'marcus');
    await waitFor(() => expect(h.lastInput?.search).toBe('marcus'));
    await waitFor(() => expect(screen.queryByText('Jane Doe')).not.toBeInTheDocument());

    await userEvent.clear(screen.getByLabelText('Search contacts'));
    await waitFor(() => expect(screen.getByText('Jane Doe')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('combobox', { name: /compan/i }));
    await userEvent.click(await screen.findByRole('option', { name: /Cascade Port Authority/i }));
    await waitFor(() => expect(h.lastInput?.companyId).toBe('co-1'));
    expect(screen.queryByText('Marcus Webb')).not.toBeInTheDocument();
  });

  it('takes the whole matching contact list away as a file', async () => {
    h.exportAll.mockResolvedValue(contacts);
    mount('/contacts?company=co-1');
    await screen.findByText('Jane Doe');
    // The block keeps ONE Export & import menu in the header.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [, columns, entity] = h.exportXlsx.mock.calls[0] as unknown as [unknown, Array<{ key: string }>, string];
    expect(entity).toBe('Contacts');
    // Phone stays a phone-only column; the file is name, company and email.
    expect(columns.map((column) => column.key)).not.toContain('phone');
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

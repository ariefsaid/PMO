import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * #3286 role-job test — Companies, job role Procurement Manager.
 *
 * Signs in as the buyer's own job role (real policy, not a mocked permission) and does the daily job on the
 * directory: find a company by name, show only suppliers, and take the directory away as a file.
 */

const h = vi.hoisted(() => ({
  directory: [] as Array<Record<string, unknown>>,
  lastInput: null as Record<string, unknown> | null,
  refetch: vi.fn(),
  exportAll: vi.fn(),
  exportXlsx: vi.fn(),
}));

vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'u-buyer', org_id: 'org-1', built_in_role: 'procurement_manager' },
    role: 'Project Manager',
  }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompaniesPage: (input: { type: string; search: string; page: number; pageSize: number }) => {
    if (input.pageSize !== 1) h.lastInput = input;
    const q = input.search.trim().toLowerCase();
    const matching = h.directory.filter((company) =>
      (input.type === 'All' || company.type === input.type)
      && (!q || String(company.name).toLowerCase().includes(q)),
    );
    const start = (input.page - 1) * input.pageSize;
    return {
      data: { rows: matching.slice(start, start + input.pageSize), total: matching.length },
      isPending: false,
      isError: false,
      isFetching: false,
      refetch: h.refetch,
    };
  },
  useCompanyDirectoryDetails: () => ({ data: undefined, isPending: false, isError: false }),
  useCompaniesTotal: () => ({ data: null, isPending: false, isError: false }),
  useCompaniesExportAll: () => ({ mutateAsync: h.exportAll, isPending: false }),
  useCompanyMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    setProjectNumberSegment: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));
vi.mock('@/src/components/import/ImportWizard', () => ({
  ImportWizard: ({ onClose }: { onClose: (didImport: boolean) => void }) => (
    <div role="dialog" aria-label="Import companies">
      <button type="button" onClick={() => onClose(true)}>Finish imported batch</button>
    </div>
  ),
}));

import Companies from './Companies';
import { ownershipMock } from '@/test/domainOwnershipMock';
import { clearOwnershipCache } from '@/src/lib/adapterSeam/ownershipCache';

const seed = [
  { id: 'c1', name: 'Atlas Energy', type: 'Client' },
  { id: 'c2', name: 'Beacon Plant Hire', type: 'Vendor' },
  { id: 'c3', name: 'PMS Internal', type: 'Internal' },
];

const mount = (entry = '/companies') => render(
  <ToastProvider>
    <MemoryRouter initialEntries={[entry]}>
      <Companies />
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
  h.directory = [...seed];
  h.lastInput = null;
  h.refetch.mockReset();
  h.exportAll.mockReset().mockResolvedValue(seed);
  h.exportXlsx.mockReset();
  ownershipMock.override = null;
  clearOwnershipCache();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a Procurement Manager runs the companies directory', () => {
  it('accounts for internal companies alongside clients and suppliers', async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId('list-page-count')).toHaveTextContent('3 companies, 1 client, 1 supplier, 1 internal'));
  });

  it('finds a company by name and shows only the suppliers', async () => {
    mount();
    expect(await screen.findByText('Atlas Energy')).toBeInTheDocument();
    expect(screen.getByText('Beacon Plant Hire')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search companies'), 'beacon');
    await waitFor(() => expect(h.lastInput?.search).toBe('beacon'));
    await waitFor(() => expect(screen.queryByText('Atlas Energy')).not.toBeInTheDocument());

    await userEvent.clear(screen.getByLabelText('Search companies'));
    await userEvent.click(screen.getByRole('tab', { name: 'Supplier' }));
    await waitFor(() => expect(h.lastInput?.type).toBe('Vendor'));
    expect(screen.getByText('Beacon Plant Hire')).toBeInTheDocument();
    expect(screen.queryByText('PMS Internal')).not.toBeInTheDocument();
  });

  it('takes the whole matching directory away as a file, not just the page on screen', async () => {
    const allClients = [
      { id: 'c1', name: 'Atlas Energy', type: 'Client' },
      { id: 'c4', name: 'Atlas Water', type: 'Client' },
    ];
    h.directory = [...allClients, seed[1], seed[2]];
    h.exportAll.mockResolvedValue(allClients);
    mount('/companies?type=Client&q=Atlas');
    await screen.findByText('Atlas Energy');

    // The block keeps ONE Export & import menu in the header.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(h.exportAll).toHaveBeenCalledWith({ type: 'Client', search: 'Atlas' }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [rows, , entity] = h.exportXlsx.mock.calls[0] as unknown as [Array<{ name: string }>, unknown, string];
    expect(rows.map((row) => row.name)).toEqual(['Atlas Energy', 'Atlas Water']);
    expect(entity).toBe('Companies');
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

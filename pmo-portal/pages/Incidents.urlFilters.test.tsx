import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * R2 (ux/1110): the incidents page number joins q/status in the URL, so paging to page 2 and
 * opening a record keeps the page on Back (and a refresh of ?page=2 reopens page 2).
 */

const { listState, mutations, pageCalls } = vi.hoisted(() => ({
  pageCalls: [] as Array<{ page: number; pageSize: number; status?: string; search?: string }>,
  listState: {
    data: [] as Array<Record<string, unknown>>,
    isPlaceholderData: false,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
  },
}));

vi.mock('@/src/hooks/useIncidents', () => ({
  useIncidentsPage: (args: { page: number; pageSize: number; status?: string; search?: string }) => {
    pageCalls.push(args);
    const all = listState.data;
    return {
      list: {
        data: { rows: all.slice((args.page - 1) * args.pageSize, args.page * args.pageSize), total: all.length },
        isPlaceholderData: listState.isPlaceholderData,
        isPending: listState.isPending,
        isError: listState.isError,
        refetch: listState.refetch,
      },
      allTotal: all.length,
    };
  },
  useIncidentsExportAll: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useIncidentMutations: () => mutations,
  useAssigneeOptions: () => ({ data: [] }),
  useIncidentEvidenceMutations: () => ({ upload: { mutateAsync: vi.fn(), isPending: false }, makeTask: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));


vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [] }),
}));

let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
import { removeBuilderFilter } from './__tests__/projectFilterBuilder.helpers';
import Incidents from './Incidents';

// 120 rows across three pages at INCIDENTS_PAGE_SIZE = 50: page 2 holds 51–100 and page 3 exists.
const seed = Array.from({ length: 120 }, (_, i) => ({
  id: `i${i + 1}`,
  org_id: 'org-1',
  incident_date: '2026-03-15',
  type: `Near Miss ${i + 1}`,
  severity: 'Low',
  location: 'Site B',
  description: 'Trip hazard',
  status: 'Open',
  reported_by: 'u1',
  created_at: '2026-03-15T00:00:00Z',
}));

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const renderPage = (initialPath = '/incidents') => {
  realRole = 'Admin';
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[initialPath]}>
        <LocationProbe />
        <Incidents />
      </MemoryRouter>
    </ToastProvider>,
  );
};

beforeEach(() => {
  listState.data = seed;
  listState.isPlaceholderData = false;
  listState.isPending = false;
  listState.isError = false;
  pageCalls.length = 0;
});

describe('R2 — incidents pagination lives in the URL', () => {
  it('keeps the requested page when the previous query returned no rows', () => {
    listState.data = [];
    listState.isPlaceholderData = true;
    renderPage('/incidents?page=2');
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?page=2');
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.getByText('Updating results…')).toBeInTheDocument();
  });

  it('keeps earlier rows visible without claiming their range for the new search', () => {
    listState.isPlaceholderData = true;
    renderPage('/incidents?q=North');
    expect(screen.getByText(seed[0].type)).toBeInTheDocument();
    expect(screen.queryByText(/^Showing /)).toBeNull();
    expect(screen.getByText('Updating results…')).toBeInTheDocument();
  });

  it('opens a project-scoped register and lets the user clear the project chip back to all issues', async () => {
    renderPage('/incidents?project=p1');
    expect(pageCalls.at(-1)).toMatchObject({ projectId: 'p1' });
    // The project scope is the chips builder's field now; its Clear all returns the whole list.
    await removeBuilderFilter(userEvent.setup(), 'Filter by project');
    await waitFor(() => expect(pageCalls.at(-1)).toMatchObject({ projectId: undefined }));
  });

  it('a refresh of ?page=2 reopens page 2 and asks the server for it', () => {
    renderPage('/incidents?page=2');
    // The visible window is rows 51–100 of 120, and the server read asked for page 2.
    expect(screen.getByText('Showing 51 to 100 of 120')).toBeInTheDocument();
    expect(pageCalls.at(-1)).toMatchObject({ page: 2 });
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?page=2');
  });

  it('stepping to the next page writes ?page= into the URL', async () => {
    const user = userEvent.setup();
    renderPage('/incidents?page=2');
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?page=3');
    expect(pageCalls.at(-1)).toMatchObject({ page: 3 });
  });

  it('page 1 stays out of the URL (the default is empty)', async () => {
    const user = userEvent.setup();
    renderPage('/incidents?page=2');
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '');
    expect(pageCalls.at(-1)).toMatchObject({ page: 1 });
  });
});

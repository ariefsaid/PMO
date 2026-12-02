import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { AuthContext } from '@/src/auth/AuthContext';

/**
 * #3249: the location is the page's one record read (`site_warehouse_id`), and the save must refresh that read.
 * The tests therefore run the REAL hooks (the section, the dsr-stock hooks, the record hook) over a mocked DAL
 * and record repository, and read what the select shows after the save — not what a mock onSuccess was handed.
 */
const dal = vi.hoisted(() => ({ getDsrStockSettings: vi.fn(), listSiteLocations: vi.fn(), setWorkOrderSiteLocation: vi.fn() }));
vi.mock('@/src/lib/db/dsrStockIssue', () => dal);
const repo = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { workOrder: { get: repo.get } } }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));

import { SiteLocationSection } from './SiteLocationSection';
import { useWorkOrder } from '@/src/hooks/useWorkOrderRecord';

const LOCATIONS = [{ id: 'l1', name: 'Site store' }];
const record = (siteWarehouseId: string | null) => ({ id: 'w1', project_id: 'p1', site_warehouse_id: siteWarehouseId });

/** The page's own wiring: the section's value is the record read's `site_warehouse_id` (WorkOrderDetail.tsx). */
const RecordBackedSection: React.FC = () => {
  const row = useWorkOrder('w1').data as { site_warehouse_id: string | null } | undefined;
  return <SiteLocationSection workOrderId="w1" projectId="p1" siteWarehouseId={row?.site_warehouse_id ?? null} />;
};

/** The app's own freshness window: within it a read only moves when something invalidates it. */
const renderSection = (siteWarehouseId: string | null) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000, refetchOnWindowFocus: false } } });
  client.setQueryData(['work-order', 'o1', 'w1'], record(siteWarehouseId));
  const view = render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ currentUser: { org_id: 'o1' } } as never}>
        <MemoryRouter><RecordBackedSection /></MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { view, client };
};

describe('SiteLocationSection', () => {
  beforeEach(() => {
    dal.getDsrStockSettings.mockResolvedValue({ enabled: true });
    dal.listSiteLocations.mockResolvedValue(LOCATIONS);
    dal.setWorkOrderSiteLocation.mockResolvedValue(undefined);
  });

  it('retries unavailable location options before showing an assigned site', async () => {
    dal.listSiteLocations.mockRejectedValueOnce(new Error('down'));
    repo.get.mockResolvedValue(record('l1'));
    const { view } = renderSection('l1');
    await screen.findByRole('button', { name: /retry|try again/i });
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(await screen.findByRole('combobox')).toHaveValue('l1');
    view.unmount();
  });

  it('confirms the save in words', async () => {
    repo.get.mockResolvedValue(record(null));
    const { view } = renderSection(null);
    await screen.findByRole('combobox');
    await userEvent.selectOptions(screen.getByRole('combobox'), await screen.findByRole('option', { name: 'Site store' }));
    expect(dal.setWorkOrderSiteLocation).toHaveBeenCalledWith('w1', 'l1');
    expect(await screen.findByTestId('wo-site-location-saved')).toHaveTextContent('Site location saved');
    view.unmount();
  });

  it('#3249 shows the value it just saved: the save refreshes the record read the select is bound to', async () => {
    let row = record(null);
    repo.get.mockImplementation(async () => row);
    // The write lands server-side; the refreshed record read then returns what was committed.
    dal.setWorkOrderSiteLocation.mockImplementation(async () => { row = record('l1'); });
    const { view, client } = renderSection(null);
    await screen.findByRole('combobox');
    const select = screen.getByRole('combobox');
    expect(select).toHaveValue(''); // the record read says: not set
    await userEvent.selectOptions(select, await screen.findByRole('option', { name: 'Site store' }));
    // The save succeeded; the record read is refreshed and the select shows the saved value instead of
    // snapping back to the previous one for the rest of the 45 s freshness window.
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('l1'));
    expect(repo.get).toHaveBeenCalledTimes(1); // exactly the invalidation refetch — the cache did not expire into it
    view.unmount();
    client.clear();
  });
});

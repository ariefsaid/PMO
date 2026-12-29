import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { pickOption } from '@/src/test/pickCombobox';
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
const gate = vi.hoisted(() => ({ may: (() => true) as (action: string, entity: string) => boolean }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => gate.may }));
const orgLists = vi.hoisted(() => ({ area: [] as object[], group: [] as object[] }));
vi.mock('@/src/lib/repositories/workOrderLists', () => ({ workOrderListRepository: { list: async (kind: 'area' | 'group') => orgLists[kind] } }));

import { SiteLocationSection } from './SiteLocationSection';
import { useWorkOrder } from '@/src/hooks/useWorkOrderRecord';

const LOCATIONS = [{ id: 'l1', code: 'SS-1', name: 'Site store' }];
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
    gate.may = () => true; orgLists.area = []; orgLists.group = [];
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
    expect(await screen.findByRole('combobox')).toHaveTextContent('Site store');
    view.unmount();
  });

  it('confirms the save in words', async () => {
    repo.get.mockResolvedValue(record(null));
    const { view } = renderSection(null);
    await screen.findByRole('combobox');
    await pickOption(screen.getByRole('combobox'), /Site store/);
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
    expect(select).toHaveTextContent('Not set'); // the record read says: not set
    await pickOption(select, /Site store/);
    // The save succeeded; the record read is refreshed and the select shows the saved value instead of
    // snapping back to the previous one for the rest of the 45 s freshness window.
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveTextContent('Site store'));
    expect(repo.get).toHaveBeenCalledTimes(1); // exactly the invalidation refetch — the cache did not expire into it
    view.unmount();
    client.clear();
  });

  describe('#3846 site and placement', () => {
    const AREAS = [{ id: 'a1', code: 'N', name: 'North yard', archived_at: null }];
    const GROUPS = [{ id: 'g1', code: 'S', name: 'Structural', archived_at: null }];
    const renderPlacement = (over: Partial<React.ComponentProps<typeof SiteLocationSection>> = {}) => render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={{ currentUser: { org_id: 'o1' } } as never}>
          <MemoryRouter><SiteLocationSection workOrderId="w1" projectId="p1" siteWarehouseId="l1" areaId="a1" groupId="g1" checkInRadius={150} status="Draft" {...over} /></MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );
    const rows = async () => {
      await screen.findByRole('heading', { name: 'Site and placement' });
      return screen.getAllByRole('term').map((term) => term.textContent);
    };
    const valueOf = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling;
    const EDIT = '/projects/p1/contract?wo=w1&action=edit&from=wo';

    it('shows the four places with a link to where each one is set', async () => {
      orgLists.area = AREAS; orgLists.group = GROUPS;
      renderPlacement();
      expect(await rows()).toEqual(['Area', 'Group', 'Site location', 'Check-in area']);
      expect(valueOf('Area')).toHaveTextContent('North yard');
      expect(valueOf('Group')).toHaveTextContent('Structural');
      expect(valueOf('Check-in area')).toHaveTextContent('Radius 150 m');
      expect(screen.getByRole('combobox')).toHaveTextContent('Site store');
      expect(screen.getByRole('link', { name: 'Change: Area' })).toHaveAttribute('href', EDIT);
      expect(screen.getByRole('link', { name: 'Change: Group' })).toHaveAttribute('href', EDIT);
      expect(screen.getByRole('link', { name: 'Change: Check-in area' })).toHaveAttribute('href', '/crews?view=roster');
    });

    it('says Not set, and offers to set it up', async () => {
      orgLists.area = AREAS; orgLists.group = GROUPS;
      renderPlacement({ areaId: null, groupId: null, checkInRadius: null });
      await rows();
      for (const label of ['Area', 'Group', 'Check-in area']) {
        expect(valueOf(label)).toHaveTextContent('Not set');
        expect(screen.getByRole('link', { name: `Set up: ${label}` })).toBeInTheDocument();
      }
    });

    it('shows the values without links to a role that may not set them', async () => {
      orgLists.area = AREAS; orgLists.group = GROUPS;
      gate.may = () => false;
      renderPlacement();
      expect(await rows()).toHaveLength(4);
      expect(valueOf('Check-in area')).toHaveTextContent('Radius 150 m');
      expect(screen.queryByRole('link')).toBeNull();
      expect(screen.queryByRole('combobox')).toBeNull();
    });

    it('keeps the check-in link when only the order itself may no longer be edited', async () => {
      orgLists.area = AREAS; orgLists.group = GROUPS;
      gate.may = (action) => action !== 'edit';
      renderPlacement({ status: 'Issued' });
      await rows();
      expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/crews?view=roster']);
    });

    it('keeps its old title and only the site location without an area or group list', async () => {
      renderPlacement({ areaId: null, groupId: null });
      expect(await screen.findByRole('heading', { name: 'Site location' })).toBeInTheDocument();
      await screen.findByRole('combobox');
      expect(screen.queryByText('Check-in area')).toBeNull();
      expect(screen.queryByRole('link')).toBeNull();
    });

    it('leaves out the site location row while the organisation has that setting off', async () => {
      orgLists.area = AREAS; orgLists.group = GROUPS;
      dal.getDsrStockSettings.mockResolvedValue({ enabled: false });
      renderPlacement();
      expect(await rows()).toEqual(['Area', 'Group', 'Check-in area']);
    });
  });
});

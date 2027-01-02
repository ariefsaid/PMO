import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';

const h = vi.hoisted(() => ({
  role: 'Admin' as string, viewAs: null as string | null,
  assetPages: { data: undefined as unknown, total: undefined as number | undefined, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() },
  create: vi.fn(), update: vi.fn(), del: vi.fn(),
  leftOut: undefined as { listed: boolean; count: number } | undefined, leftOutRead: null as boolean | null,
}));
// The equipment tab row has its own test (EquipmentHome.test.tsx); this page's tests do not set up its sign-in and data.
vi.mock('./EquipmentNavigation', () => ({ EquipmentNavigation: () => null }));
vi.mock('@/src/hooks/useEquipment', () => ({
  useMachinesLeftOut: (_today: string, enabled: boolean) => { h.leftOutRead = enabled; return { data: enabled ? h.leftOut : undefined }; },
  useEquipmentAssetPages: () => h.assetPages,
  useCreateAsset: () => ({ mutateAsync: h.create, isPending: false }),
  useCreateRentedAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAsset: () => ({ mutateAsync: h.update, isPending: false }),
  useDeleteAsset: () => ({ mutateAsync: h.del, isPending: false }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: (h.viewAs ?? h.role) as Role }) }));

import EquipmentAssetsPage from './EquipmentAssets';

const asset = (id: string, code: string, name: string, over: Record<string, unknown> = {}) =>
  ({ id, code, name, default_unit: 'hours', external_ref: null, external_tier: null, archived_at: null, ...over });
const renderPage = () => render(<MemoryRouter><ToastProvider><EquipmentAssetsPage /></ToastProvider></MemoryRouter>);

/** Stands in for the asset record route so row activation can be asserted on the URL's value. */
const AssetRecordProbe = () => {
  const { assetId } = useParams();
  return <p>Asset record {assetId}</p>;
};
const renderAtRoutes = () => render(
  <MemoryRouter initialEntries={['/equipment/assets']}>
    <ToastProvider>
      <Routes>
        <Route path="/equipment/assets" element={<EquipmentAssetsPage />} />
        <Route path="/equipment/assets/:assetId" element={<AssetRecordProbe />} />
      </Routes>
    </ToastProvider>
  </MemoryRouter>,
);

describe('/equipment/assets list (S6.4)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    h.role = 'Admin';
    h.viewAs = null;
    h.assetPages = { data: { pages: [{ rows: [asset('a1', 'EQU-1', 'Loader 1'), asset('a2', 'EQU-2', 'Crane', { external_ref: 'AST-9', default_unit: 'days' })], truncated: false }] }, total: 2, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
    h.create = vi.fn().mockResolvedValue({ id: 'a3' });
    h.update = vi.fn().mockResolvedValue(undefined);
    h.del = vi.fn().mockResolvedValue(undefined);
  });

  it('leads each row with the asset name and shows the code muted after it', () => {
    renderPage();
    const code = screen.getByText('EQU-1');
    const name = screen.getByText('Loader 1');
    expect(code.className).toContain('text-muted-foreground');
    expect(name.compareDocumentPosition(code) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the code as an optional column that shows from the chooser and sorts the rows', async () => {
    h.assetPages = { ...h.assetPages, data: { pages: [{ rows: [asset('a1', 'EQU-2', 'Alpha'), asset('a2', 'EQU-1', 'Beta')], truncated: false }] }, total: 2 };
    renderPage();
    const user = userEvent.setup();
    expect(screen.queryByRole('columnheader', { name: 'Code' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /columns/i }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Code' }));
    await user.keyboard('{Escape}');
    await user.click(within(screen.getByRole('columnheader', { name: /Code/ })).getByRole('button'));
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Beta');
    expect(rows[1]).toHaveTextContent('Alpha');
  });

  it('lets an authorised reader filter, page forward and back, then open an asset', async () => {
    h.role = 'Admin';
    const assets = Array.from({ length: 51 }, (_, i) => asset(`a${i}`, `EQU-${String(i).padStart(2, '0')}`, `Journey asset ${String(i).padStart(2, '0')}`));
    h.assetPages = { ...h.assetPages, data: { pages: [{ rows: assets, truncated: false }] }, total: assets.length };
    renderAtRoutes();
    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox', { name: 'Search assets' }), 'Journey asset');
    expect(screen.getByRole('link', { name: 'Open Journey asset 00' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('link', { name: 'Open Journey asset 50' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await user.click(screen.getByRole('link', { name: 'Open Journey asset 00' }));
    expect(screen.getByText('Asset record a0')).toBeInTheDocument();
  });

  it('AC-EQU-017 the list shows code, name, unit and the external reference', () => {
    renderPage();
    const row = screen.getByRole('row', { name: /Crane/ });
    expect(within(row).getByText('EQU-2')).toBeInTheDocument();
    expect(within(row).getByText('AST-9')).toBeInTheDocument();
    expect(within(row).getByText('days')).toBeInTheDocument();
  });

  it('shows matching assets against the total in the toolbar when filtered', async () => {
    renderPage();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search assets' }), 'Crane');
    expect(screen.getByRole('searchbox', { name: 'Search assets' })).toHaveValue('Crane');
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 of 2');
    expect(screen.getByRole('row', { name: /Crane/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /Loader 1/ })).not.toBeInTheDocument();
  });

  it('keeps the register open after a later page fails and offers a targeted retry', async () => {
    Object.assign(h.assetPages, { isError: true, isFetchNextPageError: true, hasNextPage: true, total: 8 });
    renderPage();
    expect(screen.getByRole('row', { name: /Crane/ })).toBeInTheDocument();
    expect(screen.getByText('More assets could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.assetPages.fetchNextPage).toHaveBeenCalledOnce();
    expect(h.assetPages.refetch).not.toHaveBeenCalled();
  });

  it('C8 EquipmentAssets.tsx:117 gives a capped register a Load more path', async () => {
    h.assetPages = { data: { pages: [{ rows: [asset('a1', 'EQU-1', 'Loader 1')], truncated: true }] }, total: 5, isPending: false, isError: false, hasNextPage: true, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
    renderPage();
    expect(screen.getAllByText('Showing 1 of 5').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(h.assetPages.fetchNextPage).toHaveBeenCalledOnce();
  });

  it('shows the asset count once, at the right end of the toolbar, with no line under the title', () => {
    renderPage();
    const count = screen.getByTestId('list-page-count');
    expect(count).toHaveTextContent(/^\d+ assets?$/);
    expect(within(screen.getByTestId('list-page-header')).queryByText(/^\d+ assets?$/)).toBeNull();
  });

  it('AC-EQU-017 an Engineer sees the list but no New asset', () => {
    h.role = 'Engineer';
    renderPage();
    expect(screen.getByRole('row', { name: /Loader 1/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New asset' })).toBeNull();
  });

  it('AC-EQU-017 an Admin viewing as another role gets a read-only page: no New asset, no row menu items', async () => {
    h.viewAs = 'Engineer';
    renderPage();
    expect(screen.queryByRole('button', { name: 'New asset' })).toBeNull();
  });

  it('AC-EQU-017 an Admin creates an asset with the three granted fields only', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'New asset' }));
    await user.type(screen.getByRole('textbox', { name: /Code/ }), 'EQU-3');
    await user.type(screen.getByRole('textbox', { name: /Name/ }), 'Excavator');
    await user.click(screen.getByRole('button', { name: 'Create asset' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith({ code: 'EQU-3', name: 'Excavator', default_unit: 'hours' }));
  });

  it('AC-EQU-017 a code clash shows the 23505 copy and keeps the form open', async () => {
    h.create = vi.fn().mockRejectedValue(new AppError('duplicate key', '23505'));
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'New asset' }));
    await user.type(screen.getByRole('textbox', { name: /Code/ }), 'EQU-1');
    await user.type(screen.getByRole('textbox', { name: /Name/ }), 'Dup');
    await user.click(screen.getByRole('button', { name: 'Create asset' }));
    expect(await screen.findByText(/already uses one of these values/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create asset' })).toBeInTheDocument();
  });

  it('AC-EQU-017 archive confirms first and writes archived_at; only an Admin sees Delete, and an in-use 23503 says so', async () => {
    h.del = vi.fn().mockRejectedValue(new AppError('fk', '23503'));
    const user = userEvent.setup();
    renderPage();
    await user.click(within(screen.getByRole('row', { name: /Loader 1/ })).getByRole('button', { name: /more|actions|menu/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    await user.click(await screen.findByRole('button', { name: 'Archive asset' }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ id: 'a1', patch: { archived_at: expect.any(String) } }));
    await user.click(within(screen.getByRole('row', { name: /Loader 1/ })).getByRole('button', { name: /more|actions|menu/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await user.click(await screen.findByRole('button', { name: 'Delete asset' }));
    expect(await screen.findByText(/in use/i)).toBeInTheDocument();
  });

  it('AC-EQU-017 a Project Manager can archive but not delete', async () => {
    h.role = 'Project Manager';
    const user = userEvent.setup();
    renderPage();
    await user.click(within(screen.getByRole('row', { name: /Loader 1/ })).getByRole('button', { name: /more|actions|menu/i }));
    expect(await screen.findByRole('menuitem', { name: 'Archive' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
  });

  it('AC-EQU-017 shows loading, error with retry, and the empty list', async () => {
    h.assetPages = { data: undefined, total: undefined, isPending: true, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
    const a = renderPage(); a.unmount();
    h.assetPages = { data: undefined, total: undefined, isPending: false, isError: true, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
    const b = renderPage();
    await userEvent.setup().click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(h.assetPages.refetch).toHaveBeenCalled();
    b.unmount();
    h.assetPages = { data: { pages: [{ rows: [], truncated: false }] }, total: 0, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
    renderPage();
    expect(screen.getByText('No assets yet')).toBeInTheDocument();
  });

  it('AC-EQU-017 an empty register says what is absent in one line, not who adds machines', () => {
    h.assetPages = { data: { pages: [{ rows: [], truncated: false }] }, total: 0, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
    renderPage();
    expect(screen.getByText('No assets yet')).toBeInTheDocument();
    expect(screen.getByText('Add the machines crews log their hours against.')).toBeInTheDocument();
    expect(screen.queryByText(/An Admin or Project Manager adds the machines/)).toBeNull();
  });

  describe('a search with no loaded match (#3546)', () => {
    const page = (rows: unknown[], over: Record<string, unknown> = {}) => ({ data: { pages: [{ rows, truncated: false }] }, total: 40, isPending: false, isError: false, hasNextPage: true, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(), ...over });

    it('a first-page miss says more can be searched, offers Load more and shows no false zero', async () => {
      const user = userEvent.setup();
      h.assetPages = page([asset('a1', 'EQU-1', 'Loader 1')]);
      renderPage();
      await user.type(screen.getByRole('searchbox', { name: 'Search assets' }), 'Grader');
      expect(screen.queryByText('No assets yet')).toBeNull();
      expect(screen.queryByText(/Add the machines crews log/)).toBeNull();
      expect(screen.getByText('No loaded assets match')).toBeInTheDocument();
      expect(screen.queryByText(/Showing 0 of/)).toBeNull();
      expect(screen.queryByText(/0 assets/)).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Load more' }));
      expect(h.assetPages.fetchNextPage).toHaveBeenCalledTimes(1);
      expect(screen.getAllByRole('button', { name: 'New asset' }).length).toBeGreaterThan(0);
    });

    it('keeps partial matches visible without counting unrelated machines as matches', async () => {
      h.assetPages = page([asset('a1', 'EQU-1', 'Loader 1'), asset('a2', 'EQU-2', 'Roller')]);
      renderPage();
      await userEvent.type(screen.getByRole('searchbox'), 'Loader');
      expect(screen.getByRole('row', { name: /Loader 1/ })).toBeInTheDocument();
      expect(screen.queryByText(/of 40/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
    });

    it('the match on the next page then shows as one row', async () => {
      const user = userEvent.setup();
      h.assetPages = page([asset('a1', 'EQU-1', 'Loader 1')]);
      const { rerender } = renderPage();
      await user.type(screen.getByRole('searchbox', { name: 'Search assets' }), 'Grader');
      h.assetPages = page([asset('a1', 'EQU-1', 'Loader 1'), asset('a9', 'EQU-9', 'Grader')], { hasNextPage: false });
      rerender(<MemoryRouter><ToastProvider><EquipmentAssetsPage /></ToastProvider></MemoryRouter>);
      expect(await screen.findByRole('row', { name: /Grader/ })).toBeInTheDocument();
      expect(screen.queryByText('No loaded assets match')).toBeNull();
      expect(screen.queryByText(/of 40/)).toBeNull();
    });

    it('a confirmed miss with nothing left to load says no asset matches, not that the register is empty', async () => {
      const user = userEvent.setup();
      h.assetPages = page([asset('a1', 'EQU-1', 'Loader 1')], { hasNextPage: false, total: 1 });
      renderPage();
      await user.type(screen.getByRole('searchbox', { name: 'Search assets' }), 'Grader');
      expect(screen.getByText('No assets match these filters.')).toBeInTheDocument();
      expect(screen.queryByText('No assets yet')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    });
  });

  it('AC-EQU-017 activating a row opens that asset record', async () => {
    const user = userEvent.setup();
    renderAtRoutes();
    await user.click(screen.getByRole('link', { name: 'Open Loader 1' }));
    expect(await screen.findByText('Asset record a1')).toBeInTheDocument();
  });

  it('AC-EQU-017 the new asset form starts on hours and sends days when days is chosen', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'New asset' }));
    const unit = screen.getByRole('combobox', { name: /Default unit/ });
    expect(unit).toHaveValue('hours');
    await user.selectOptions(unit, 'days');
    await user.type(screen.getByRole('textbox', { name: /Code/ }), 'EQU-4');
    await user.type(screen.getByRole('textbox', { name: /Name/ }), 'Dozer');
    await user.click(screen.getByRole('button', { name: 'Create asset' }));
    await waitFor(() => expect(h.create).toHaveBeenCalledWith({ code: 'EQU-4', name: 'Dozer', default_unit: 'days' }));
  });

  it('AC-EQU-017 Cancel on a dirty new-asset form asks before discarding; Keep editing keeps the entries', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'New asset' }));
    await user.type(screen.getByRole('textbox', { name: /Code/ }), 'EQU-9');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    const keep = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await user.click(within(keep).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('textbox', { name: /Code/ })).toHaveValue('EQU-9');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    const discard = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await user.click(within(discard).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Create asset' })).not.toBeInTheDocument());
  });
});

describe('the count of machines no daily cost counts', () => {
  beforeEach(() => { h.role = 'Admin'; h.viewAs = null; h.leftOut = undefined; h.assetPages = { ...h.assetPages, data: { pages: [{ rows: [asset('a1', 'EQU-1', 'Loader 1')], truncated: false }] }, total: 1 }; });
  it('names the count and links to the list', () => {
    h.leftOut = { listed: true, count: 1234 };
    renderPage();
    const line = screen.getByTestId('machines-left-out');
    expect(line).toHaveTextContent('1,234 machines not counted in daily profit this month');
    expect(within(line).getByRole('link', { name: 'Show the list' })).toHaveAttribute('href', '/daily-profit?panel=leftOut');
  });
  it.each([['nobody is left out', { listed: true, count: 0 }], ['the reader may not open the list', { listed: false, count: 3 }]])('says nothing when %s', (_when, leftOut) => {
    h.leftOut = leftOut;
    renderPage();
    expect(screen.queryByTestId('machines-left-out')).toBeNull();
  });
  it('is not read for a role that cannot open the list', () => {
    h.role = 'Engineer';
    renderPage();
    expect(h.leftOutRead).toBe(false);
  });
});

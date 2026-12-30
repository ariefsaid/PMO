/** AC-EAV-013 (unit layer): the bulk "set today's status" screen sends only the machines the user changed, and a field
 *  controller sees no rental check. AC-EAV-014 (unit layer): Finance sees the deduction and the day-by-day proof list. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { pickOption } from '@/src/test/pickCombobox';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  metrics: null as null | Record<string, unknown>,
  role: 'Engineer' as string,
  bulk: vi.fn(),
  saveTerm: vi.fn(),
  ownership: vi.fn(),
  changeRate: vi.fn(),
  workingHours: vi.fn(),
  proof: vi.fn(),
  assets: [] as unknown[],
  nextAssets: [] as unknown[],
  metricIds: [] as string[],
  statusRange: [] as string[],
  assetsError: false,
  continuationError: false,
  refreshError: false,
  refetchAssets: vi.fn(),
  hasNext: false,
  fetchNext: vi.fn(),
  statusError: false,
  orgToday: '',
  provenRows: [] as { asset_id: string; proven: boolean }[],
  statusRows: [] as { asset_id: string; status_date: string; status: string }[],
  latestRows: [] as { asset_id: string; status: string }[],
  flagRows: [] as { asset_id: string }[],
}));
// The equipment tab row has its own test (EquipmentHome.test.tsx); this page's tests do not set up its sign-in and data.
vi.mock('./EquipmentNavigation', () => ({ EquipmentNavigation: () => null }));
vi.mock('@/src/hooks/useEquipment', () => ({
  useEquipmentAssetPages: () => ({ data: { pages: [{ rows: h.assets, truncated: !!h.nextAssets.length }, ...(h.nextAssets.length ? [{ rows: h.nextAssets, truncated: false }] : [])] }, isPending: false, isError: h.assetsError || h.continuationError || h.refreshError, isFetchNextPageError: h.continuationError, refetch: h.refetchAssets, hasNextPage: h.hasNext, isFetchingNextPage: false, fetchNextPage: h.fetchNext }),
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => h.orgToday || new Date().toISOString().slice(0, 10) }));
vi.mock('@/src/hooks/useResolvedLocale', () => ({ useOrgBusinessTimezone: () => 'UTC' }));
vi.mock('./RentalInvoiceCheck', () => ({ default: ({assets, onOpenStatus}: {assets: {id: string}[]; onOpenStatus: (id: string) => void}) => <div>Rental invoice check{assets.map(a => <span key={a.id}>{a.id}</span>)}<button type="button" onClick={() => onOpenStatus('a29')}>open status a29</button></div> }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [{ id: 'v1', name: 'Vendor' }] }) }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({
  useLatestStatusDays: (_ids: string[], asOf: string) => { h.statusRange = [asOf]; return { data: [...h.latestRows, ...h.statusRows], isError: h.statusError }; },
  useEquipmentProofs: () => ({ data: h.provenRows }),
  useDowntimeFlags: () => ({ data: h.flagRows }),
  useEquipmentMetrics: (ids: string[]) => { h.metricIds = ids; return h.metrics ?? { data: [] }; },
  useSetStatusBulk: () => ({ mutateAsync: h.bulk, isPending: false }),
  useAttachProof: () => ({ mutateAsync: h.proof, isPending: false }),
  useEndRentalTerm: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRentalTerms: () => ({ mutateAsync: h.saveTerm, isPending: false }),
  useRentalTermHistory: (assetId: string) => ({ data: assetId === 'a3' ? [{ id: 'term1', rate: 100, currency: 'IDR', basis: 'day', rented_from: '2026-01-01', rented_to: null, vendor_id: 'v1' }] : [] }),
  useEquipmentOwnership: () => ({ mutateAsync: h.ownership, isPending: false }),
  useChangeRentalRate: () => ({ mutateAsync: h.changeRate, isPending: false }),
  useEquipmentWorkingHours: () => ({ mutateAsync: h.workingHours, isPending: false }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: h.role as Role }) }));

import EquipmentAvailabilityPage from './EquipmentAvailability';
import { EquipmentRentalTerms } from './EquipmentRentalTerms';

const asset = (id: string, code: string, ownership = 'owned') => ({ id, code, name: `Machine ${code}`, default_unit: 'hours', ownership, archived_at: null });
const renderPage = () => render(<MemoryRouter><ToastProvider><EquipmentAvailabilityPage /></ToastProvider></MemoryRouter>);
const dlg = () => within(screen.getByRole('dialog'));
const renderTerms = (id: string) => render(<ToastProvider><EquipmentRentalTerms key={id} asset={asset(id, 'EQU-' + id.slice(1), id === 'a3' ? 'rented' : 'owned')} /></ToastProvider>);

beforeEach(() => {
  h.metrics = null;
  h.role = 'Engineer';
  h.bulk = vi.fn().mockResolvedValue(2);
  h.saveTerm = vi.fn().mockResolvedValue(undefined);
  h.ownership = vi.fn().mockResolvedValue(undefined);
  h.changeRate = vi.fn().mockResolvedValue(undefined);
  h.workingHours = vi.fn().mockResolvedValue(undefined);
  h.proof = vi.fn().mockResolvedValue(undefined);
  h.nextAssets = []; h.continuationError = false; h.hasNext = false; h.fetchNext = vi.fn().mockResolvedValue({ data: undefined });
  h.refreshError = false; h.refetchAssets = vi.fn(); h.assetsError = false; h.statusError = false; h.statusRows = []; h.provenRows = []; h.latestRows = []; h.flagRows = [];
  h.assets = [asset('a1', 'EQU-1'), asset('a2', 'EQU-2'), asset('a3', 'EQU-3', 'rented')];
});

describe('Equipment availability screen', () => {
  it('#3862 opens the status view on the page that holds the checked machine', async () => {
    h.role = 'Finance';
    h.assets = Array.from({ length: 60 }, (_, i) => asset(`a${i < 29 ? i : i === 59 ? 29 : i + 1}`, `EQU-${i}`, 'rented'));
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Rental invoice check' }));
    expect(screen.queryByRole('table', { name: 'Equipment status' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'open status a29' }));
    expect(within(screen.getByRole('table', { name: 'Equipment status' })).getByRole('link', { name: 'EQU-59' })).toBeInTheDocument();
  });
  it('shows one pager for the externally paged equipment list', () => {
    renderPage();
    expect(screen.getAllByText('Rows per page')).toHaveLength(1);
  });
  it('lets the person change the page size of the equipment list', async () => {
    h.assets = Array.from({ length: 26 }, (_, i) => asset(`a${i}`, `EQU-${i}`));
    renderPage();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Rows per page' }), '25');
    expect(screen.getByText('Showing 1 to 25 of 26')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled();
  });
  it('shows an escalated machine before the others', () => {
    h.flagRows = [{ asset_id: 'a3' }];
    renderPage();
    const table = screen.getByRole('table', { name: 'Equipment status' });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('EQU-3');
  });
  it('shows the status legend and unrecorded days explanation in page help', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'About Availability' }));
    expect(await screen.findByText('What each status does to planning')).toBeInTheDocument();
    expect(screen.getByText(/Unrecorded days are days in service/)).toBeInTheDocument();
  });
  it('offers an accessible status selector and upload action without repeating the visible label', () => {
    h.statusRows = [{ asset_id: 'a1', status_date: new Date().toISOString().slice(0, 10), status: 'broken' }];
    renderPage();
    expect(screen.getByRole('combobox', { name: 'Status of EQU-1' })).toBeInTheDocument();
    expect(screen.getByText('Status of EQU-1')).toHaveClass('sr-only');
    expect(screen.getByRole('button', { name: 'Upload file for EQU-1' })).toBeInTheDocument();
    expect(screen.getByLabelText('Attach proof for EQU-1')).toHaveAttribute('tabindex', '-1');
  });

  it('links each asset to its record for rental setup', () => { h.role = 'Finance'; renderPage(); expect(screen.getByRole('link', { name: 'EQU-1' })).toHaveAttribute('href', '/equipment/assets/a1'); });

  it('AC-EAV-013 a field controller sets several machines and saves only the ones they changed', async () => {
    renderPage();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EQU-1' }), 'broken');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EQU-2' }), 'ready');
    await userEvent.click(screen.getByRole('button', { name: 'Save statuses' }));
    await waitFor(() => expect(h.bulk).toHaveBeenCalledTimes(1));
    const arg = h.bulk.mock.calls[0][0] as { items: { asset_id: string; status: string }[] };
    expect(arg.items).toEqual([{ asset_id: 'a1', status: 'broken' }, { asset_id: 'a2', status: 'ready' }]);
  });

  it('Finance can enter rental terms for an asset', async () => {
    h.role = 'Finance';
    renderTerms('a1');
    await userEvent.click(screen.getByRole('button', { name: 'Add rental terms' }));
    await pickOption(dlg().getByRole('combobox', { name: 'Vendor' }), /Vendor/);
    await userEvent.type(dlg().getByLabelText('Rate'), '100');
    await userEvent.type(dlg().getByLabelText('Rental start'), '2026-01-01');
    await userEvent.click(screen.getByRole('button', { name: 'Save rental terms' }));
    await waitFor(() => expect(h.saveTerm).toHaveBeenCalledWith(expect.objectContaining({ asset_id: 'a1', vendor_id: 'v1', rate: '100', rented_from: '2026-01-01' })));
  });

  it('a manager can choose the metric period and day breakdown', () => {
    h.role = 'Finance';
    renderPage();
    expect(screen.getByLabelText('Metric interval')).toBeInTheDocument();
    expect(screen.getByLabelText('Metric period from')).toBeInTheDocument();
  });

  it('E5 a date before the machine went into service is refused in words, not "Update failed"', async () => {
    const { AppError } = await import('@/src/lib/appError');
    h.bulk = vi.fn().mockRejectedValue(new AppError("the status date precedes the asset's in-service date", '22023'));
    renderPage();
    const date = screen.getByLabelText('Status date');
    await userEvent.clear(date);
    await userEvent.type(date, '2026-01-15');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EQU-1' }), 'broken');
    await userEvent.click(screen.getByRole('button', { name: 'Save statuses' }));
    expect(await screen.findByText('This date is before the machine went into service. Pick a date on or after its in-service date.')).toBeInTheDocument();
    expect(screen.queryByText('Update failed')).toBeNull();
  });

  it('lets a field controller record a past status with a note', async () => {
    renderPage();
    const date = screen.getByLabelText('Status date');
    await userEvent.clear(date);
    await userEvent.type(date, '2026-01-15');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EQU-1' }), 'broken');
    await userEvent.type(screen.getByLabelText('Note for EQU-1'), 'Hydraulic leak');
    await userEvent.click(screen.getByRole('button', { name: 'Save statuses' }));
    expect(h.bulk).toHaveBeenCalledWith({ date: '2026-01-15', items: [{ asset_id: 'a1', status: 'broken', note: 'Hydraulic leak' }] });
  });

  it('lets a controller reach machines on the next page', async () => {
    h.assets = Array.from({ length: 50 }, (_, i) => asset(`a${i}`, `EQU-${i}`));
    h.nextAssets = [asset('a51', 'EQU-51')];
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('combobox', { name: 'Status of EQU-51' })).toBeInTheDocument();
  });

  it('allows Finance to mark an asset owned', async () => {
    h.role = 'Finance'; renderTerms('a1');
    await userEvent.click(screen.getByRole('button', { name: 'Other asset actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Mark owned' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Mark this machine owned?' })).getByRole('button', { name: 'Mark owned' }));
    expect(h.ownership).toHaveBeenCalledWith({ assetId: 'a1', ownership: 'owned', inServiceOn: null });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Ownership saved'));
  });

  it('allows Finance to change a rental rate from an effective date', async () => {
    h.role = 'Finance'; renderTerms('a3');
    await userEvent.click(screen.getByRole('button', { name: 'Other asset actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Change rate from date' }));
    await userEvent.type(dlg().getByLabelText('Rate'), '120');
    await userEvent.type(dlg().getByLabelText('New rate from'), '2026-01-15');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Change rate from date' }));
    expect(h.changeRate).toHaveBeenCalledWith({ assetId: 'a3', date: '2026-01-15', rate: '120' });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Rate changed'));
  });

  it('limits metrics to the chosen assets', async () => {
    h.role = 'Finance'; renderPage();
    await userEvent.click(screen.getByText('Assets for metrics'));
    expect(screen.getByText('EQU-1 Machine EQU-1')).toBeVisible();
    await userEvent.click(screen.getByRole('checkbox', { name: 'EQU-1 Machine EQU-1' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'EQU-3 Machine EQU-3' }));
    expect(h.metricIds).toEqual(['a1', 'a3']);
  });

  it('does not show an empty register when loading assets fails', () => {
    h.assets = []; h.assetsError = true; renderPage();
    expect(screen.getByText('Equipment could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('No equipment yet')).not.toBeInTheDocument();
  });
  it('#3546 the figures say they are loading, never that there is nothing, while their read runs', () => {
    h.metrics = { data: undefined, isPending: true, isError: false, isFetching: true, refetch: vi.fn() }; h.role = 'Admin'; renderPage();
    const section = within(screen.getByRole('region', { name: 'This month' }));
    expect(section.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('Nothing here yet')).not.toBeInTheDocument();
    expect(screen.queryByText('No figures for this period')).not.toBeInTheDocument();
  });
  it('#3546 a failed read of the figures keeps their place and Retry reads the figures only', async () => {
    const refetch = vi.fn();
    h.metrics = { data: undefined, isPending: false, isError: true, isFetching: false, refetch }; h.role = 'Admin'; renderPage();
    const section = within(screen.getByRole('region', { name: 'This month' }));
    expect(section.getByText('Metrics for this period could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Nothing here yet')).not.toBeInTheDocument();
    await userEvent.click(section.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(h.refetchAssets).not.toHaveBeenCalled();
  });
  it('warns when status data could not be loaded', () => {
    h.statusError = true; renderPage();
    expect(screen.getByText('Statuses could not be loaded.')).toHaveAttribute('role', 'alert');
  });

  it('shows a rented machine’s existing rate and dates before a change', async () => {
    h.role = 'Finance'; renderTerms('a3');
    expect(screen.getByText(/IDR 100/)).toBeInTheDocument();
    expect(screen.getByText(/1 Jan 2026/)).toBeInTheDocument();
  });

  it('lets an admin set the hours used by utilisation', async () => {
    h.role = 'Admin'; renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Targets and hours' }));
    await userEvent.type(screen.getByLabelText('Working hours per day'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Save working hours' }));
    expect(h.workingHours).toHaveBeenCalledWith('10');
  });

  it('shows the selected day’s status to a read-only user', () => {
    h.role = 'Finance'; h.statusRows = [{ asset_id: 'a1', status_date: new Date().toISOString().slice(0, 10), status: 'broken' }];
    renderPage();
    // 'Broken' is also the heading of the what-each-status-does list, so read the machine's own status.
    expect(screen.getByTestId('today-status-EQU-1')).toHaveTextContent('Broken');
  });

  it('lets Finance record the in-service date of rented equipment', async () => {
    h.role = 'Finance'; renderTerms('a3');
    await userEvent.click(screen.getByRole('button', { name: 'Other asset actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Save in-service date' }));
    await userEvent.type(dlg().getByLabelText('In service from (optional)'), '2026-01-10');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save in-service date' }));
    expect(h.ownership).toHaveBeenCalledWith({ assetId: 'a3', ownership: 'rented', inServiceOn: '2026-01-10' });
  });

  it('follows the organisation date when it becomes available', () => {
    h.orgToday = '2026-01-01';
    const view = renderPage();
    h.orgToday = '2026-01-02';
    view.rerender(<MemoryRouter><ToastProvider><EquipmentAvailabilityPage /></ToastProvider></MemoryRouter>);
    expect(screen.getByLabelText('Status date')).toHaveValue('2 Jan 2026'); // the date field shows the day in the app's one date style
    h.orgToday = '';
  });

  it('does not query a malformed date while a date field is cleared', async () => {
    renderPage();
    await userEvent.clear(screen.getByLabelText('Status date'));
    expect(h.statusRange.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))).toBe(true);
    expect(screen.getByRole('button', { name: 'Save statuses' })).toBeDisabled();
  });

  it('clears incomplete terms when switching asset records', async () => { const view = renderTerms('a1'); await userEvent.click(screen.getByRole('button', { name: 'Add rental terms' })); await userEvent.type(dlg().getByLabelText('Rate'), '100'); view.rerender(<ToastProvider><EquipmentRentalTerms key="a3" asset={asset('a3', 'EQU-3', 'rented')} /></ToastProvider>); expect(screen.queryByRole('dialog')).toBeNull(); await userEvent.click(screen.getByRole('button', { name: 'Add rental terms' })); expect(dlg().getByLabelText('Rate')).toHaveValue(''); expect(screen.getByRole('button', { name: 'Save rental terms' })).toBeDisabled(); });

  it('shows that a saved down status still needs proof', () => {
    h.statusRows = [{ asset_id: 'a1', status_date: new Date().toISOString().slice(0, 10), status: 'broken' }];
    renderPage();
    expect(screen.getByText('No proof')).toBeInTheDocument();
  });

  it('shows a proven status after a successful evidence upload', async () => {
    h.statusRows = [{ asset_id: 'a1', status_date: new Date().toISOString().slice(0, 10), status: 'broken' }];
    renderPage();
    const file = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' });
    await userEvent.upload(screen.getByLabelText('Attach proof for EQU-1'), file);
    await waitFor(() => expect(screen.getByText('Proven')).toBeInTheDocument());
  });

  it('shows saved proof after the page is reopened', () => {
    h.statusRows = [{ asset_id: 'a1', status_date: new Date().toISOString().slice(0, 10), status: 'broken' }];
    h.provenRows = [{ asset_id: 'a1', proven: true }];
    renderPage();
    expect(screen.getByText('Proven')).toBeInTheDocument();
  });



  it('offers the rental check to Finance and not to a field controller', async () => {
    const engineer = renderPage();
    expect(screen.queryByText('Rental invoice check')).not.toBeInTheDocument();
    engineer.unmount();
    h.role = 'Finance'; renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Rental invoice check' }));
    expect(screen.getByText('Rental invoice check', { selector: 'div' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Equipment status' })).not.toBeInTheDocument();
  });

});

it("asks before changing the date with an unsaved status", async () => { renderPage(); await userEvent.selectOptions(screen.getByRole("combobox", {name: "Status of EQU-1"}), "broken"); const date = screen.getByLabelText("Status date"); await userEvent.clear(date); expect(screen.getByRole("button", {name: /keep editing/i})).toBeInTheDocument(); await userEvent.click(screen.getByRole("button", {name: /keep editing/i})); expect(screen.getByRole("combobox", {name: "Status of EQU-1"})).toHaveValue("broken"); });

it("offers a rented machine from a later loaded equipment page", async () => { h.assets = Array.from({length: 200}, (_, i) => asset(String(i), String(i), "owned")); h.role = "Finance"; h.nextAssets = [asset("later-rental", "EQU-300", "rented")]; renderPage(); await userEvent.click(screen.getByRole("button", {name: "Rental invoice check"})); expect(screen.getByText("later-rental")).toBeInTheDocument(); });

describe('Equipment availability next-page failure', () => {
  const failNext = () => { h.assets = Array.from({ length: 50 }, (_, i) => asset(`n${i}`, `EQU-N${i}`)); h.hasNext = true; h.continuationError = true; };
  it('keeps the loaded page usable and explains the interrupted continuation', () => {
    failNext(); renderPage();
    expect(screen.getByText('More assets could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'EQU-N0' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Status of EQU-N0' })).toBeInTheDocument();
  });
  it('retries the next page once on activation, ignores a repeat while it runs, and keeps focus on Retry', async () => {
    failNext(); let done: (v: unknown) => void = () => {};
    h.fetchNext = vi.fn(() => new Promise((r) => { done = r; }));
    renderPage(); h.fetchNext.mockClear();
    const retry = screen.getByRole('button', { name: 'Retry' });
    retry.focus(); await userEvent.click(retry); await userEvent.keyboard('{Enter}');
    expect(h.fetchNext).toHaveBeenCalledTimes(1);
    expect(retry).toHaveFocus();
    done({ data: undefined });
  });
  it('retries a failed refresh without requesting another page', async () => {
    h.refreshError = true;
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.refetchAssets).toHaveBeenCalledTimes(1);
    expect(h.fetchNext).not.toHaveBeenCalled();
  });
  it('finishes the requested page transition when a retry succeeds', async () => {
    failNext();
    h.continuationError = false;
    h.fetchNext = vi.fn().mockResolvedValueOnce({isError:true, data:{pages:[{rows:h.assets}]}});
    const view = renderPage();
    const rerender = () => view.rerender(<MemoryRouter><ToastProvider><EquipmentAvailabilityPage /></ToastProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    h.continuationError = true;
    rerender();
    const next = [asset('later', 'EQU-LATER')];
    h.fetchNext.mockResolvedValueOnce({isError:false, data:{pages:[{rows:h.assets},{rows:next}]}});
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    h.continuationError = false; h.nextAssets = next; h.hasNext = false;
    rerender();
    expect(screen.getByRole('link',{name:'EQU-LATER'})).toBeInTheDocument();
    expect(h.fetchNext).toHaveBeenCalledTimes(2);
  });
  it('does not retry by itself', () => { failNext(); renderPage(); expect(h.fetchNext).not.toHaveBeenCalled(); });
});

describe('E13 CF-EQ-1 and CF-EQ-2 job events', () => {
  type Tap = { event: string; properties: Record<string, unknown> };
  const tapWin = window as unknown as { __pmoAnalyticsTap?: Tap[] };
  const jobTap = () => (tapWin.__pmoAnalyticsTap ?? []).filter((e) => e.event.startsWith('user_job_')).map((e) => `${e.event}:${e.properties.job_id}`);
  beforeEach(async () => {
    (await import('@/src/lib/analytics/jobs')).__resetJobsForTests();
    tapWin.__pmoAnalyticsTap = [];
  });

  it('CF-EQ-1 starts at the first pick, once, and finishes when the bulk save resolves', async () => {
    renderPage();
    expect(jobTap()).toEqual(['user_job_started:CF-EQ-2']);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EQU-1' }), 'broken');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EQU-2' }), 'ready');
    expect(jobTap()).toEqual(['user_job_started:CF-EQ-2', 'user_job_started:CF-EQ-1']);
    await userEvent.click(screen.getByRole('button', { name: 'Save statuses' }));
    await waitFor(() => expect(jobTap()).toContain('user_job_done:CF-EQ-1'));
  });

  it('CF-EQ-1 a second save in the same mount starts and finishes again', async () => {
    renderPage();
    for (const status of ['broken', 'ready']) {
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EQU-1' }), status);
      await userEvent.click(screen.getByRole('button', { name: 'Save statuses' }));
      await waitFor(() => expect(jobTap().filter((e) => e === 'user_job_done:CF-EQ-1')).toHaveLength(status === 'broken' ? 1 : 2));
    }
    expect(jobTap().filter((e) => e === 'user_job_started:CF-EQ-1')).toHaveLength(2);
  });

  it('CF-EQ-1 sends no done when the bulk save rejects', async () => {
    h.bulk = vi.fn().mockRejectedValue(new Error('refused'));
    renderPage();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EQU-1' }), 'broken');
    await userEvent.click(screen.getByRole('button', { name: 'Save statuses' }));
    await waitFor(() => expect(h.bulk).toHaveBeenCalledTimes(1));
    expect(jobTap()).not.toContain('user_job_done:CF-EQ-1');
  });

  it('CF-EQ-2 (partly) finishes at the first change of the metric interval', async () => {
    h.role = 'Finance';
    renderPage();
    await userEvent.selectOptions(screen.getByLabelText('Metric interval'), 'week');
    expect(jobTap()).toEqual(['user_job_started:CF-EQ-2', 'user_job_done:CF-EQ-2']);
  });
});

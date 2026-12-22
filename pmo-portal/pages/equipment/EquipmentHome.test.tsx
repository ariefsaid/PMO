/** AC-EQM-001/004/006 (unit layer): /equipment opens on the machines with today's status, the hours log is one tap away, the
 *  monthly plan is one tap away for the roles that plan, and a status is saved with its note and photo in one step. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import enEquipment from '../../public/locales/en/equipment.json';
import idEquipment from '../../public/locales/id/equipment.json';

const h = vi.hoisted(() => ({
  role: 'Project Manager' as string,
  planFeature: true,
  planEnabled: true,
  bulk: vi.fn(),
  proof: vi.fn(),
  refetch: vi.fn(),
  flags: [] as { asset_id: string }[],
  proofError: false,
  documentsError: false,
  latestError: false,
  latestMissing: false,
  metricsMissing: false,
  metricsError: false,
  metrics: [] as { asset_id: string; availability_pct: number | null }[],
  statusRows: [] as { asset_id: string; status_date: string; status: string }[],
  assetRows: [
    { id: 'a1', code: 'EX-1', name: 'Excavator', default_unit: 'hours', ownership: 'owned', archived_at: null },
    { id: 'a2', code: 'CR-2', name: 'Crane', default_unit: 'hours', ownership: 'rented', archived_at: null },
  ],
}));
vi.mock('@/src/hooks/useEquipment', () => ({
  useEquipmentAssetPages: () => ({
    data: { pages: [{ rows: h.assetRows, truncated: false }] },
    isPending: false, isError: false, refetch: h.refetch, hasNextPage: false, total: h.assetRows.length,
  }),
  useCreateAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateRentedAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useDocumentExpiry', () => ({ useExpiringDocuments: () => ({ data: h.documentsError ? undefined : [], isError: h.documentsError, refetch: h.refetch }) }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-09-11' }));
vi.mock('@/src/hooks/useResolvedLocale', () => ({ useOrgBusinessTimezone: () => 'UTC' }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => h.planFeature }));
vi.mock('@/src/hooks/useEquipmentPlans', () => ({ useEquipmentPlanSettings: () => ({ data: { enabled: h.planEnabled } }) }));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({
  useLatestStatusDays: () => ({ data: h.latestError || h.latestMissing ? undefined : h.statusRows, isError: h.latestError, refetch: h.refetch }),
  useEquipmentMetrics: () => ({ data: h.metricsError || h.metricsMissing ? undefined : h.metrics, isError: h.metricsError, refetch: h.refetch }),
  useEquipmentProofs: () => ({ data: h.proofError ? undefined : [], isFetching: false, isError: h.proofError, refetch: h.refetch }),
  useDowntimeFlags: () => ({ data: h.flags }),
  useSetStatusBulk: () => ({ mutateAsync: h.bulk, isPending: false }),
  useAttachProof: () => ({ mutateAsync: h.proof, isPending: false }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: h.role as Role }) }));
vi.mock('./EquipmentAssetImport', () => ({ EquipmentAssetImport: ({ onImported }: { onImported: () => void }) => <button onClick={onImported}>Import</button> }));
vi.mock('./EquipmentUsage', () => ({ default: () => <div>Hours log page</div> }));

import EquipmentHome from './EquipmentHome';

const renderAt = (url = '/equipment') => render(<MemoryRouter initialEntries={[url]}><ToastProvider><EquipmentHome /></ToastProvider></MemoryRouter>);

beforeEach(() => {
  h.flags = []; h.proofError = false; h.documentsError = false; h.latestError = false; h.latestMissing = false; h.metricsError = false; h.metricsMissing = false; h.metrics = [];
  h.role = 'Project Manager'; h.planFeature = true; h.planEnabled = true;
  h.bulk = vi.fn().mockResolvedValue(1); h.proof = vi.fn().mockResolvedValue(undefined);
  h.statusRows = [{ asset_id: 'a1', status_date: '2026-09-11', status: 'ready' }];
});

describe('Equipment home', () => {
  it('names the machine figure in both languages without changing the navigation label', () => {
    expect(enEquipment.home.machineCount).toBe('Machines');
    expect(idEquipment.home.machineCount).toBe('Mesin');
    expect(enEquipment.home.machines).toBe("Machines and today's status");
    expect(idEquipment.home.machines).toBe('Mesin dan status hari ini');
  });
  it('keeps the empty equipment action and footer in the list frame', () => {
    const rows = h.assetRows;
    h.assetRows = [];
    try {
      renderAt();
      expect(screen.getByText('No machines registered')).toBeInTheDocument();
      expect(screen.getByText('Rows per page')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'New equipment' })).toHaveLength(2);
    } finally { h.assetRows = rows; }
  });
  it('AC-EQM-001 opens on the machines, each with today\'s status, not on the weekly hours log', async () => {
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: /Show ready machines/ }));
    expect(screen.getByRole('link', { name: 'EX-1' })).toBeInTheDocument();
    expect(screen.getByTestId('today-status-EX-1')).toHaveTextContent('Ready');
    expect(screen.getByText('Not recorded')).toBeInTheDocument(); // CR-2 has no status today
    expect(screen.queryByText('Hours log page')).not.toBeInTheDocument();
  });

  it('follows the hub order: waits, then the status grid under Off track, then Position, then the links last', async () => {
    h.statusRows = [
      { asset_id: 'a1', status_date: '2026-09-11', status: 'ready' },
      { asset_id: 'a2', status_date: '2026-09-11', status: 'broken' },
    ];
    renderAt();
    const waits = screen.getByTestId('equipment-waits');
    const offTrack = screen.getByTestId('group-label-off-track');
    const grid = screen.getByRole('heading', { name: 'Equipment status' });
    const position = screen.getByTestId('group-label-position');
    const figure = screen.getByTestId('equipment-machine-total');
    const links = screen.getByTestId('group-label-links');
    const nav = screen.getByRole('navigation', { name: 'Equipment pages' });
    const inOrder = [waits, offTrack, grid, position, figure, links, nav];
    inOrder.slice(1).forEach((el, i) => expect(inOrder[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    expect(waits.className).toContain('bg-waiting-surface');
    expect(within(waits).getByRole('heading', { name: 'Waits on you' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Show ready machines/ }));
    const machineLinks = screen.getAllByRole('link').filter((link) => ['EX-1', 'CR-2'].includes(link.textContent ?? ''));
    expect(machineLinks.map((link) => link.textContent)).toEqual(['CR-2', 'EX-1']);
  });

  it('draws only what waits: a zero count is not an alert line, and a clear day is one calm line', () => {
    renderAt();
    const waits = screen.getByTestId('equipment-waits');
    expect(waits.tagName).toBe('P');
    expect(waits).toHaveTextContent('Nothing waits on you.');
    expect(screen.queryByText(/Machines down more than/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Machines without proof/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Expiring equipment documents/)).not.toBeInTheDocument();
  });

  it('a down machine without proof is a counted row in the waiting block, linking to the grid', () => {
    h.statusRows = [{ asset_id: 'a2', status_date: '2026-09-11', status: 'broken' }];
    h.flags = [{ asset_id: 'a2' }];
    renderAt();
    const waits = screen.getByTestId('equipment-waits');
    expect(within(waits).getByRole('link', { name: /Machines down more than \d+ days/ })).toHaveTextContent('1');
    expect(within(waits).getByRole('link', { name: /Machines without proof/ })).toHaveTextContent('1');
    expect(within(waits).getByRole('link', { name: /Machines without proof/ })).toHaveAttribute('href', '/equipment#eav-status-h');
  });

  it('shows unknown proof and a retry for failed documents without hiding the grid', async () => {
    h.proofError = true; h.documentsError = true;
    renderAt();
    const waits = screen.getByTestId('equipment-waits');
    expect(within(waits).getByRole('link', { name: 'Machines without proof' })).toBeInTheDocument();
    expect(within(waits).getByRole('link', { name: 'Expiring equipment documents' })).toBeInTheDocument();
    expect(within(waits).getAllByRole('button', { name: 'Retry' })).toHaveLength(2);
    await userEvent.click(within(waits).getAllByRole('button', { name: 'Retry' })[1]);
    expect(h.refetch).toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Equipment status' })).toBeInTheDocument();
  });

  it('orders down, unrecorded and standby ahead of collapsed ready machines and retains drafts', async () => {
    h.assetRows = [
      { id: 'a1', code: 'EX-1', name: 'Excavator', default_unit: 'hours', ownership: 'owned', archived_at: null },
      { id: 'a2', code: 'CR-2', name: 'Crane', default_unit: 'hours', ownership: 'rented', archived_at: null },
      { id: 'a3', code: 'ST-3', name: 'Standby', default_unit: 'hours', ownership: 'owned', archived_at: null },
      { id: 'a4', code: 'DN-4', name: 'Down', default_unit: 'hours', ownership: 'owned', archived_at: null },
    ];
    h.statusRows = [{ asset_id: 'a1', status_date: '2026-09-11', status: 'ready' }, { asset_id: 'a3', status_date: '2026-09-11', status: 'standby' }, { asset_id: 'a4', status_date: '2026-09-11', status: 'broken' }];
    try {
      renderAt();
      expect(screen.queryByRole('link', { name: 'EX-1' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('link').map(x => x.textContent).filter(x => ['DN-4', 'CR-2', 'ST-3'].includes(x ?? ''))).toEqual(['DN-4', 'CR-2', 'ST-3']);
      await userEvent.click(screen.getByRole('button', { name: /Show ready machines/ }));
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EX-1' }), 'broken');
      await userEvent.type(screen.getByLabelText('Note for EX-1'), 'draft');
      await userEvent.click(screen.getByRole('button', { name: /Hide ready machines/ }));
      expect(screen.getByLabelText('Note for EX-1')).toHaveValue('draft');
    } finally { h.assetRows = h.assetRows.slice(0, 2); }
  });

  it('shows unknown for failed status and availability reads while retaining other sections', () => {
    h.latestError = true; h.metricsError = true;
    renderAt();
    expect(within(screen.getByTestId('equipment-waits')).getByRole('link', { name: 'Machines without proof' })).toBeInTheDocument();
    expect(screen.getByText(/Statuses could not be loaded/)).toBeInTheDocument();
    expect(screen.getByText(/Metrics for this period could not be loaded/)).toBeInTheDocument();
    expect(screen.getByTestId('equipment-machine-total')).toBeInTheDocument();
  });

  it('does not treat missing reads as empty results', () => {
    h.latestMissing = true; h.metricsMissing = true;
    renderAt();
    expect(screen.queryByText(/Machines without proof/)).not.toBeInTheDocument();
    expect(screen.queryByText('Not recorded')).not.toBeInTheDocument();
    expect(screen.getByText('Availability: unknown')).toBeInTheDocument();
  });

  it('does not expose availability figures to a role without metrics access', () => {
    h.role = 'Engineer'; h.metrics = [{ asset_id: 'a1', availability_pct: 75 }];
    renderAt();
    expect(screen.queryByRole('region', { name: 'Availability this month' })).not.toBeInTheDocument();
  });

  it('shows the existing per-machine availability figures without inventing a fleet average', () => {
    h.metrics = [{ asset_id: 'a1', availability_pct: 75 }];
    renderAt();
    const region = screen.getByRole('region', { name: 'Availability this month' });
    expect(within(region).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Machine', 'Availability', 'Target']);
    const row = within(region).getByRole('row', { name: /EX-1/ });
    expect(row).toHaveTextContent('75%');
  });

  it('shows the known machine total in the dashboard figure row', () => {
    renderAt();
    expect(screen.getByTestId('equipment-machine-total')).toHaveTextContent('2');
    expect(screen.getByTestId('equipment-machine-total')).toHaveTextContent('Machines');
    expect(screen.getByTestId('equipment-machine-total')).not.toHaveTextContent("Machines and today's status");
    expect(screen.getByTestId('list-page-header')).toHaveTextContent('11 Sep');
    expect(screen.getByTestId('list-page-header')).toHaveTextContent('2 machines');
    expect(screen.getByTestId('list-page-header').closest('[data-slot="card"]')).toBeNull();
  });

  it('AC-EQM-001 the hours log is one tap away, and its own deep links still open it', async () => {
    const first = renderAt();
    expect(screen.getByRole('link', { name: 'Hours log' })).toHaveAttribute('href', '/equipment?view=hours');
    first.unmount();
    renderAt('/equipment?view=hours');
    expect(screen.getByText('Hours log page')).toBeInTheDocument();
    renderAt('/equipment?tab=approvals&week=2026-09-07');
    expect(screen.getAllByText('Hours log page').length).toBe(2);
  });

  it('AC-EQM-001 availability and expiring documents are one tap away too', () => {
    renderAt();
    expect(screen.getByRole('link', { name: 'Availability' })).toHaveAttribute('href', '/equipment/availability');
    expect(screen.getByRole('link', { name: 'Expiring documents' })).toHaveAttribute('href', '/equipment/expiring');
  });

  it('AC-EQM-002 the equipment manager gets New equipment; a field controller does not', () => {
    const first = renderAt();
    expect(screen.getByRole('button', { name: 'New equipment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save statuses' })).toBeInTheDocument();
    first.unmount();
    h.role = 'Engineer';
    renderAt();
    expect(screen.queryByRole('button', { name: 'New equipment' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save statuses' })).toBeInTheDocument();
  });

  it('does not offer status saving to Finance', () => {
    h.role = 'Finance';
    renderAt();
    expect(screen.queryByRole('button', { name: 'Save statuses' })).not.toBeInTheDocument();
  });

  it('#3268 the equipment manager gets Import beside New equipment and the machines refresh after it; a field controller gets none', async () => {
    h.refetch.mockClear();
    const first = renderAt();
    const actions = screen.getByRole('button', { name: 'New equipment' }).parentElement as HTMLElement;
    await userEvent.click(within(actions).getByRole('button', { name: 'Import' }));
    expect(h.refetch).toHaveBeenCalledTimes(1);
    first.unmount();
    h.role = 'Engineer';
    renderAt();
    expect(screen.queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
  });

  it('AC-EQM-006 with the plan on, the monthly equipment plan is one tap away', () => {
    renderAt();
    expect(screen.getByRole('link', { name: 'Monthly equipment plan' })).toHaveAttribute('href', '/equipment-plans');
  });

  it('AC-EQM-006 with the plan off, only an Admin is shown where to turn it on, named for it', () => {
    h.planEnabled = false; h.role = 'Admin';
    const admin = renderAt();
    expect(screen.queryByRole('link', { name: 'Monthly equipment plan' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Turn on the monthly equipment plan' })).toHaveAttribute('href', '/equipment-plans/settings');
    admin.unmount();
    h.role = 'Project Manager';
    renderAt();
    expect(screen.queryByRole('link', { name: 'Turn on the monthly equipment plan' })).not.toBeInTheDocument();
  });

  it('AC-EQM-006 without the module the plan link is not offered', () => {
    h.planFeature = false;
    renderAt();
    expect(screen.queryByRole('link', { name: 'Monthly equipment plan' })).not.toBeInTheDocument();
  });

  it('AC-EQM-004 broken + note + photo are saved in one step, and the page says who is told', async () => {
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: /Show ready machines/ }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EX-1' }), 'broken');
    await userEvent.type(screen.getByLabelText('Note for EX-1'), 'hydraulic leak');
    const photo = new File(['x'], 'leak.jpg', { type: 'image/jpeg' });
    const input = screen.getByLabelText('Photo for EX-1');
    expect(input).toHaveAttribute('capture', 'environment'); // camera first on a phone
    await userEvent.upload(input, photo);
    await userEvent.click(screen.getByRole('button', { name: 'Save statuses' }));
    await waitFor(() => expect(h.bulk).toHaveBeenCalledWith({ date: '2026-09-11', items: [{ asset_id: 'a1', status: 'broken', note: 'hydraulic leak' }] }));
    await waitFor(() => expect(h.proof).toHaveBeenCalledWith({ assetId: 'a1', date: '2026-09-11', file: photo, note: 'hydraulic leak' }));
    const told = await screen.findByText(/Marked broken: EX-1\./);
    expect(told).toHaveTextContent('Admin and Project Manager users are told if it stays down more than 2 days');
  });

  it('AC-EQM-009 each status shows one line saying what it does to planning while it is being chosen', async () => {
    renderAt();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of CR-2' }), 'waiting_parts');
    const row = screen.getByRole('combobox', { name: 'Status of CR-2' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('Not available until the parts arrive. Counts as downtime.')).toBeInTheDocument();
  });

  it('AC-EQM-004 a photo that fails to upload does not undo the saved status and says so', async () => {
    h.proof = vi.fn().mockRejectedValue(new Error('too big'));
    renderAt();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of CR-2' }), 'at_vendor');
    await userEvent.upload(screen.getByLabelText('Photo for CR-2'), new File(['x'], 'p.jpg', { type: 'image/jpeg' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save statuses' }));
    expect(await screen.findByText(/Status saved, but the photo for CR-2 did not upload/)).toBeInTheDocument();
    expect(h.bulk).toHaveBeenCalled();
  });
});

describe('Equipment home availability', () => {
  it('writes Unknown once per machine row, with no dash before it', () => {
    h.metrics = [{ asset_id: 'a1', availability_pct: null }];
    renderAt();
    const row = within(screen.getByRole('region', { name: 'Availability this month' })).getByRole('row', { name: /EX-1/ });
    expect(row.textContent).toMatch(/Unknown/);
    expect(row.textContent).not.toContain('—');
    expect((row.textContent ?? '').match(/Unknown/g)).toHaveLength(1);
  });

  it('puts each group on the page background with its own card, not inside one frame', () => {
    renderAt();
    // The list page's outer card is bare (transparent, no border): the groups sit on the page background.
    expect(screen.getByTestId('equipment-waits').closest('[data-slot="card"]')?.className).toContain('bg-transparent');
    expect(screen.getByRole('heading', { name: 'Equipment status' }).closest('[data-slot="card"]')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Availability this month' }).closest('[data-slot="card"]')).not.toBeNull();
  });
});

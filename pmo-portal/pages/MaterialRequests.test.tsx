import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { addBuilderFilter } from './__tests__/projectFilterBuilder.helpers';

const h = vi.hoisted(() => ({
  headers: vi.fn(),
  detail: vi.fn(),
  workOrderRead: vi.fn(),
  allFilters: vi.fn(),
  waiting: [{ requestId: 'r2', stepPosition: 2, role: 'Finance', label: 'Billable change', actingFor: null, submittedAt: '2026-11-19T08:00:00Z' }] as unknown[],
  workOrders: [{ id: 'w', wo_number: 'WO-0042', title: 'Slab pour', project_id: 'p', project_name: 'Harbour Road' }],
}));
const row = (id: string, number: string) => ({ id, number, workOrderId: 'w', projectId: 'p', toWarehouseId: null, neededBy: '2026-11-25', note: null, status: 'pending', round: 1,
  createdBy: 'u', createdAt: '2026-11-19T07:00:00Z', submittedAt: '2026-11-19T07:30:00Z', transferDocumentId: null, transferCancelled: false });

vi.mock('@/src/hooks/useMaterialRequests', () => ({
  useMaterialRequest: (id?: string) => { h.detail(id); return ({ data: id === 'r99' ? row('r99', 'MRQ-0099') : undefined }); },
  useMaterialRequestHeaders: (ids: string[]) => { h.headers(ids); return { data: ids.map(id => ({ ...row(id, id === 'r99' ? 'MRQ-0099' : 'MRQ-0002'), workOrder: { wo_number: 'WO-0042', title: 'Slab pour' } })) }; },
  useMaterialRequestPages: (filter: unknown) => { h.allFilters(filter); return { data: { rows: [row('r1', 'MRQ-0001'), row('r2', 'MRQ-0002')].map((r) => ({ ...r, workOrder: { wo_number: 'WO-0042', title: 'Slab pour' } })), nextCursor: null }, total: 2, isPending: false, isError: false, refetch: vi.fn() }; },
  useWaitingForMe: () => ({ data: h.waiting, isPending: false, isError: false, refetch: vi.fn() }),
  useMaterialRequests: () => ({ data: { rows: [row('r1', 'MRQ-0001'), row('r2', 'MRQ-0002')].map((r) => ({ ...r, workOrder: { wo_number: 'WO-0042', title: 'Slab pour' } })), nextCursor: null }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: (id?: string) => { h.workOrderRead(id); return { data: { id: 'w', wo_number: 'WO-0042', title: 'Slab pour' } }; } }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [{ id: 'p', name: 'Harbour Road', short_name: null, code: null }] }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useAllWorkOrders: () => ({ data: h.workOrders, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));

import MaterialRequestsPage from './MaterialRequests';

const Loc = () => <span data-testid="loc">{useLocation().pathname}</span>;
const renderPage = (url = '/material-requests') => render(<MemoryRouter initialEntries={[url]}><ToastProvider><MaterialRequestsPage /><Loc /></ToastProvider></MemoryRouter>);

describe('material requests list', () => {
  it('keeps the settings destination available from the list', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'Approval settings' })).toHaveAttribute('href', '/material-requests/settings');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('batches 60 waiting headers without request detail reads', () => {
    h.headers.mockClear(); h.detail.mockClear();
    h.waiting = Array.from({ length: 60 }, (_, n) => ({ requestId: `r${n}`, stepPosition: 1, label: `Step ${n}` }));
    renderPage();
    expect(h.headers).toHaveBeenCalledWith(Array.from({ length: 60 }, (_, n) => `r${n}`));
    expect(h.detail).not.toHaveBeenCalled();
    h.waiting = [{ requestId: 'r2', stepPosition: 2, label: 'Billable change' }];
  });
  it('AC-MRQ-013 "Waiting for me" lists only the caller\'s open steps', () => {
    renderPage();
    const table = screen.getByRole('table');
    expect(table).toHaveTextContent('MRQ-0002');
    expect(table).toHaveTextContent('Step 2: Billable change');
    expect(table).not.toHaveTextContent('MRQ-0001');
  });

  it('FR-MRQ-017 a waiting request beyond the first page of the list still shows its number', () => {
    h.waiting = [{ requestId: 'r99', stepPosition: 1, role: 'Finance', label: 'Stock', actingFor: null, submittedAt: '2026-11-01T08:00:00Z' }];
    renderPage();
    expect(screen.getByRole('table')).toHaveTextContent('MRQ-0099');
  });

  it('#2609 shows the work order, linked, and the project on each waiting row', () => {
    h.waiting = [{ requestId: 'r2', stepPosition: 2, role: 'Finance', label: 'Billable change', actingFor: null, submittedAt: '2026-11-19T08:00:00Z' }];
    renderPage();
    expect(screen.getByRole('link', { name: 'WO-0042' })).toHaveAttribute('href', '/work-orders/w');
    expect(screen.getByRole('table')).toHaveTextContent('WO-0042 · Slab pour');
    expect(screen.getByRole('table')).toHaveTextContent('Harbour Road');
  });

  it('JOB-W3 clicking a row opens the request; only the work-order number opens the work order', async () => {
    renderPage('/material-requests?view=all');
    const user = userEvent.setup();
    const link = screen.getAllByRole('link', { name: 'WO-0042' })[0];
    expect(link).toHaveTextContent(/^WO-0042$/); // the title is plain text, so the link never spans the cell
    const rowEl = link.closest('tr') as HTMLElement;
    await user.click(within(rowEl).getByText(/· Slab pour/));
    expect(screen.getByTestId('loc')).toHaveTextContent('/material-requests/r1');
    await user.click(screen.getAllByRole('link', { name: 'WO-0042' })[0]);
    expect(screen.getByTestId('loc')).toHaveTextContent('/work-orders/w');
  });

  it('#3403 on a phone a tap on the card opens the request, never the work order', async () => {
    // The card branch (phone): matchMedia reports below the md breakpoint.
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: false, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    renderPage('/material-requests?view=all');
    const user = userEvent.setup();
    const card = screen.getAllByText('MRQ-0001')[0].closest('[data-record-row]') as HTMLElement;
    // The card's centre is plain field area: tapping it opens the request.
    await user.click(card.querySelector('dl dd') as HTMLElement);
    expect(screen.getByTestId('loc')).toHaveTextContent('/material-requests/r1');
  });

  it('#3403 the work-order link is a bounded line at the card foot, off the centre, and still opens the work order', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: false, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    renderPage('/material-requests?view=all');
    const user = userEvent.setup();
    const card = screen.getAllByText('MRQ-0001')[0].closest('[data-record-row]') as HTMLElement;
    // Off the centre: a bounded line at the card's foot, outside the label/value grid.
    const foot = card.querySelector('[data-card-foot="workOrder"]') as HTMLElement;
    expect(foot).not.toBeNull();
    expect(foot.className).toContain('border-t');
    expect(Array.from(card.querySelectorAll('dt')).map((dt) => dt.textContent)).not.toContain('Work order');
    expect(card.querySelector('dl')!.nextElementSibling).toBe(foot);
    await user.click(within(foot).getByRole('link', { name: 'WO-0042' }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/work-orders/w');
  });

  it('empty queue says nothing is waiting', () => {
    h.waiting = [];
    renderPage();
    const empty = screen.getByText('Nothing is waiting for you').parentElement!;
    expect(within(empty).getByRole('button', { name: /New request/ })).toBeInTheDocument();
    expect(screen.queryByText('Rows per page')).not.toBeInTheDocument();
  });

  it('every member can raise a request (FR-MRQ-016)', () => {
    renderPage();
    expect(screen.getByRole('button', { name: /New request/ })).toBeInTheDocument();
  });

  it('AC-1128-002 the All view shows each work order from the list read and reads no work order per row', async () => {
    renderPage('/material-requests?view=all');
    expect(screen.getAllByRole('link', { name: 'WO-0042' })).toHaveLength(2);
    expect(h.workOrderRead.mock.calls.filter(([id]) => id !== undefined)).toEqual([]);
  });

  it('All requests marks the ones waiting for me', async () => {
    h.waiting = [{ requestId: 'r2', stepPosition: 1, role: 'Finance', label: 'x', actingFor: null, submittedAt: '2026-11-19T08:00:00Z' }];
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /All requests/ }));
    expect(screen.getByText('Waiting for you')).toBeInTheDocument();
  });

  it('AC-MRQ-013 an Engineer filters all material requests by status through the shared list filter', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('tab', { name: /All requests/ }));

    await addBuilderFilter(user, 'Status', { value: 'Waiting for approval' });

    expect(h.allFilters).toHaveBeenLastCalledWith(expect.objectContaining({ statuses: ['pending'] }));
  });

  it('AC-3287 an Engineer filters all requests by work order through the shared list filter', async () => {
    const user = userEvent.setup();
    renderPage('/material-requests?view=all');

    await addBuilderFilter(user, 'Work order', { value: 'WO-0042 · Slab pour' });

    expect(h.allFilters).toHaveBeenLastCalledWith(expect.objectContaining({ workOrderId: 'w' }));
  });

  it('AC-3287 an Engineer filters all requests by needed date through the shared list filter', async () => {
    const user = userEvent.setup();
    renderPage('/material-requests?view=all');

    await user.click(screen.getByRole('button', { name: /^Add filter$/i }));
    await user.click(await screen.findByRole('option', { name: 'Needed from' }));
    await user.click(await screen.findByRole('option', { name: 'is on or after' }));
    const date = await screen.findByLabelText('Needed from');
    await user.type(date, '2026-11-20');
    await user.keyboard('{Enter}');

    expect(h.allFilters).toHaveBeenLastCalledWith(expect.objectContaining({ neededFrom: '2026-11-20' }));
  });

  it('AC-3287 an Engineer groups all requests by the project name', async () => {
    const user = userEvent.setup();
    renderPage('/material-requests?view=all');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'project');

    expect(screen.getByRole('button', { name: /^Harbour Road/ })).toHaveAttribute('aria-expanded', 'true');
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { optionNames, pickOption } from '@/src/test/pickCombobox';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';

type TestPo = { po_id: string; po_number: string | null; title: string; project_id: string | null; vendor_id: string | null; work_order_id: string | null; currency: string };

/** #2584 the certificate list and rate card: what each role is offered, states, bounded paging (FR-SPC-018/019, AC-SPC-017/019). */
const h = vi.hoisted(() => ({
  rows: [] as unknown[], hasMore: false, isError: false, realRole: 'Finance', rates: [] as unknown[],
  setRate: { mutate: vi.fn(), isPending: false }, prepare: { mutate: vi.fn(), isPending: false },
  currentUser: { id: 'u-finance', org_id: 'o1' } as { id: string; org_id?: string } | null,
  projects: [{ id: 'p1', name: 'Project 1', project_manager_id: 'pm-1' }] as unknown[],
  projectsPending: false,
  projectsError: false,
  pos: [{ po_id: 'po1', po_number: 'PO-1', title: 'Earthworks', project_id: 'p1', vendor_id: 'v1', work_order_id: 'w1', currency: 'IDR' }] as TestPo[],
  posPending: false,
  posError: false,
  searchSubcontractPos: vi.fn(),
  getSubcontractPoById: vi.fn(),
  getPoPosition: vi.fn(),
}));
vi.mock('@/src/hooks/useSubcontractCertificates', () => ({
  useCertificates: () => ({ data: h.isError ? undefined : { rows: h.rows, hasMore: h.hasMore }, isPending: false, isError: h.isError, refetch: vi.fn() }),
  useRateLines: () => ({ data: h.rates, isPending: false, isError: false, refetch: vi.fn() }),
  useSubcontractPos: () => ({ data: h.posError ? undefined : h.pos, isPending: h.posPending, isError: h.posError, refetch: vi.fn() }),
  useCertificateMutations: () => ({ prepare: h.prepare, setRate: h.setRate }),
}));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    subcontractCertificates: {
      searchSubcontractPos: h.searchSubcontractPos,
      getSubcontractPoById: h.getSubcontractPoById,
    },
    subcontracts: { getPoPosition: h.getPoPosition },
  },
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: () => ({ data: h.projectsError ? undefined : h.projects, isPending: h.projectsPending, isError: h.projectsError, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => ({ data: [{ value: 'v1', label: 'Vendor One' }] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: h.currentUser }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await import('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never, ctx?: object) => can(action, entity, { realRole: h.realRole as never, ...ctx }) };
});

import SubcontractCertificatesPage from './SubcontractCertificates';

const row = (id: string, status: string, gross: number | null) => ({
  id, po_id: 'po1', procurement_id: 'pr1', project_id: 'p1', work_order_id: 'w1', vendor_company_id: 'v1', currency: 'IDR',
  period_start: '2026-03-01', period_end: '2026-03-31', status, prepared_by: 'u', submitted_by: null, approved_by: null, gross,
  backcharge_total: gross === null ? null : 38.3, net: gross === null ? null : gross - 38.3, invoice_id: null, bill_refusal: null,
  acceptance_id: null, returned_reason: null, cancel_reason: null, created_at: '2026-03-31T00:00:00Z',
});
const renderPage = (url = '/subcontract-certificates') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}><ToastProvider><SubcontractCertificatesPage /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);

async function setRateFlow(typed: string, save = true) {
  h.rates = [];
  h.setRate.mutate.mockReset();
  h.getPoPosition.mockResolvedValue([
    { boq_item_id: 'b1', item_code: 'A.1', description: 'Excavation', unit: 'm3', rate: 10, po_qty: 5, revision: 1, verified: 0, verified_not_on_po: 0, verified_at: null, disputed: 0, billed: null, payable: null },
  ]);
  renderPage('/subcontract-certificates?view=rates');
  await userEvent.click(screen.getAllByRole('button', { name: 'Set a rate' })[0]);
  const modal = within(await screen.findByRole('dialog', { name: 'Set a rate' }));
  await pickOption(modal.getByRole('combobox', { name: /Subcontract purchase order/ }), /PO-1 · Earthworks/);
  await pickOption(modal.getByRole('combobox', { name: /Contract item/ }), /A\.1 · Excavation/);
  await userEvent.type(modal.getByLabelText(/^Rate/), typed);
  await userEvent.type(modal.getByLabelText(/From month/), '2026-03');
  if (save) await userEvent.click(modal.getByRole('button', { name: 'Save rate' }));
  return modal;
}

beforeEach(() => {
  h.rows = [];
  h.hasMore = false;
  h.isError = false;
  h.realRole = 'Finance';
  h.rates = [];
  h.currentUser = { id: 'u-finance', org_id: 'o1' };
  h.projects = [{ id: 'p1', name: 'Project 1', project_manager_id: 'pm-1' }];
  h.projectsPending = false;
  h.projectsError = false;
  h.pos = [{ po_id: 'po1', po_number: 'PO-1', title: 'Earthworks', project_id: 'p1', vendor_id: 'v1', work_order_id: 'w1', currency: 'IDR' }];
  h.posPending = false;
  h.posError = false;
  h.prepare.mutate.mockClear();
  h.setRate.mutate.mockClear();
  h.searchSubcontractPos.mockReset();
  h.getSubcontractPoById.mockReset();
  h.getPoPosition.mockReset().mockResolvedValue([]);
  h.getSubcontractPoById.mockImplementation(async (id: string) => h.pos.find((p) => p.po_id === id) ?? null);
  h.searchSubcontractPos.mockImplementation(async (input: { query: string; offset: number; projectIds?: readonly string[] }) => {
    if (h.posError) throw new Error('down');
    if (h.posPending) return new Promise(() => undefined);
    if (input.projectIds && input.projectIds.length === 0) return { rows: [], hasMore: false };
    const term = input.query.trim().toLowerCase();
    const matching = h.pos.filter((p) =>
      (!input.projectIds || input.projectIds.includes(p.project_id ?? ''))
      && (!term || `${p.po_number ?? ''} ${p.title}`.toLowerCase().includes(term)));
    const page = matching.slice(input.offset, input.offset + 25);
    return { rows: page, hasMore: matching.length > input.offset + 25 };
  });
});

describe('subcontract certificate list', () => {
  it('FR-SPC-018 lists certificates with the exact payable; a draft shows no figure rather than zero', () => {
    h.rows = [row('c1', 'billed', 538.3), row('c2', 'draft', null)];
    renderPage();
    expect(screen.getAllByRole('link', { name: 'Mar 2026' })).toHaveLength(2);
    expect(screen.getAllByText('IDR 500.00')).toHaveLength(2); // the row and the list total
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText('Billed').length).toBeGreaterThan(0);
  });
  it('shows the payable total of the list, one line per currency, labelled as partial when more pages exist', () => {
    h.rows = [row('c1', 'billed', 538.3), row('c2', 'billed', 238.3), row('c3', 'draft', null)];
    const { unmount } = renderPage();
    expect(screen.getByTestId('spc-totals')).toHaveTextContent('Total payable IDR 700.00');
    unmount();
    h.hasMore = true;
    renderPage();
    expect(screen.getByTestId('spc-totals')).toHaveTextContent('Total payable on this page');
  });
  it('the rate card names the contract item, not an id prefix', async () => {
    h.rates = [{ id: 'r1', vendor_company_id: 'v1', boq_item_id: 'abcdef12-0000', unit: 'm3', rate: 10, currency: 'IDR', effective_from: '2026-03-01', effective_to: null, version: 1, boq_items: { item_code: 'A.1', description: 'Excavation' } }];
    renderPage('/subcontract-certificates?view=rates');
    expect(await screen.findByText('A.1 · Excavation')).toBeInTheDocument();
    expect(screen.queryByText('abcdef12')).not.toBeInTheDocument();
  });
  it('FR-SPC-018 offers the next page only when the server says there is more', () => {
    h.rows = [row('c1', 'draft', null)];
    h.hasMore = true;
    renderPage();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 to 1 · 1 loaded, more available/)).toBeInTheDocument();
  });
  it('AC-SPC-019 empty: says so and offers the preparer a New certificate', () => {
    renderPage();
    expect(screen.getByText('No certificates yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New certificate' }).length).toBeGreaterThan(0);
  });
  it('AC-SPC-019 a project manager without an eligible order gets the purchase order remedy', async () => {
    h.realRole = 'Project Manager';
    h.currentUser = { id: 'pm-1', org_id: 'o1' };
    h.pos = [];
    renderPage();
    expect(await screen.findByText(/Certificates are prepared from subcontract purchase orders/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open subcontract purchase orders' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New certificate' })).not.toBeInTheDocument();
  });
  it('AC-SPC-019 error: a failed read is an error state, not an empty list', () => {
    h.isError = true;
    renderPage();
    expect(screen.getByText('Certificates could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('No certificates yet')).not.toBeInTheDocument();
  });
  it('AC-SPC-017 an Executive reads the list and the rate card but is offered no write', async () => {
    h.realRole = 'Executive';
    h.rates = [{ id: 'r1', vendor_company_id: 'v1', boq_item_id: 'abcdef12-0000', unit: 'm3', rate: 10, currency: 'IDR', effective_from: '2026-03-01', effective_to: null, version: 1 }];
    renderPage('/subcontract-certificates?view=rates');
    expect(await screen.findByText('IDR 10.00 / m3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set a rate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New certificate' })).not.toBeInTheDocument();
  });
  it('FR-SPC-003 an Engineer is offered neither the rate card nor any write', () => {
    h.realRole = 'Engineer';
    renderPage('/subcontract-certificates?view=rates');
    expect(screen.queryByRole('tab', { name: 'Rate card' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New certificate' })).not.toBeInTheDocument();
  });
  it('FR-SPC-001 Finance keeps the card: the month field and the rate come from the purchase order, the server decides the window', async () => {
    h.rates = [];
    renderPage('/subcontract-certificates?view=rates');
    await userEvent.click(screen.getAllByRole('button', { name: 'Set a rate' })[0]);
    expect(await screen.findByRole('dialog', { name: 'Set a rate' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/From month/), { target: { value: '2026-03' } });
    fireEvent.blur(screen.getByLabelText(/From month/));
    expect(screen.getByLabelText(/From month/)).toHaveValue('March 2026');
  });

  it('FR-SPC-001 RateModal offers all subcontract POs and takes the vendor and currency from the chosen PO row', async () => {
    h.rates = [];
    h.getPoPosition.mockResolvedValue([
      { boq_item_id: 'b1', item_code: 'A.1', description: 'Excavation', unit: 'm3', rate: 10, po_qty: 5, revision: 1, verified: 0, verified_not_on_po: 0, verified_at: null, disputed: 0, billed: null, payable: null },
    ]);
    renderPage('/subcontract-certificates?view=rates');
    await userEvent.click(screen.getAllByRole('button', { name: 'Set a rate' })[0]);
    const dialog = await screen.findByRole('dialog', { name: 'Set a rate' });
    const modal = within(dialog);
    await pickOption(modal.getByRole('combobox', { name: /Subcontract purchase order/ }), /PO-1 · Earthworks/);
    for (const [arg] of h.searchSubcontractPos.mock.calls as Array<[{ projectIds?: readonly string[] }]>) expect(arg.projectIds).toBeUndefined();
    await pickOption(modal.getByRole('combobox', { name: /Contract item/ }), /A\.1 · Excavation/);
    await userEvent.type(modal.getByLabelText(/^Rate/), '12.5');
    await userEvent.type(modal.getByLabelText(/From month/), '2026-03');
    await userEvent.click(modal.getByRole('button', { name: 'Save rate' }));
    await waitFor(() => expect(h.setRate.mutate).toHaveBeenCalledWith(
      { vendorId: 'v1', boqItemId: 'b1', unit: 'm3', rate: 12.5, currency: 'IDR', effectiveFrom: '2026-03-01' },
      expect.any(Object),
    ));
  });

  it.each([
    ['id-ID', '85.000', 85000], ['id-ID', '85.000,50', 85000.5], ['en-US', '85,000.50', 85000.5], ['en-US', '85,000', 85000],
  ])('saves a rate typed in %s as "%s" for %d', async (numberLocale, typed, rate) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    try { await setRateFlow(typed); } finally { resetActiveLocale(); }
    await waitFor(() => expect(h.setRate.mutate).toHaveBeenCalledWith(expect.objectContaining({ rate }), expect.any(Object)));
  });

  it.each([['en-US', '1e5'], ['en-US', '0x10'], ['id-ID', '85,000.50']])('shows a message at the rate field for %s typed as "%s"', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    try {
      const modal = await setRateFlow(typed, false);
      const field = modal.getByLabelText(/^Rate/);
      expect(field).toHaveAccessibleDescription(/Enter a rate/); // typing the month after it left the rate field
    } finally { resetActiveLocale(); }
  });

  it.each([['id-ID', '85,000.50'], ['id-ID', '85.5'], ['en-US', '85.000,50']])('does not allow a rate typed in %s as "%s"', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    try {
      const modal = await setRateFlow(typed, false);
      expect(modal.getByRole('button', { name: 'Save rate' })).toBeDisabled();
      expect(h.setRate.mutate).not.toHaveBeenCalled();
    } finally { resetActiveLocale(); }
  });

  it('offers a Project Manager who manages an eligible project the New certificate action and lawful PO selection', async () => {
    h.realRole = 'Project Manager';
    h.currentUser = { id: 'pm-1', org_id: 'o1' };
    h.projects = [
      { id: 'p1', name: 'Managed Project', project_manager_id: 'pm-1' },
      { id: 'p2', name: 'Foreign Project', project_manager_id: 'pm-2' },
    ];
    h.pos = [
      { po_id: 'po1', po_number: 'PO-1', title: 'Earthworks', project_id: 'p1', vendor_id: 'v1', work_order_id: 'w1', currency: 'IDR' },
      { po_id: 'po2', po_number: 'PO-2', title: 'Concrete', project_id: 'p2', vendor_id: 'v1', work_order_id: 'w2', currency: 'IDR' },
    ];
    renderPage();

    const newBtn = (await screen.findAllByRole('button', { name: 'New certificate' }))[0];
    await userEvent.click(newBtn);

    expect(await screen.findByRole('dialog', { name: 'New certificate' })).toBeInTheDocument();
    expect(await optionNames(screen.getByRole('combobox', { name: /Subcontract purchase order/ }))).toEqual(['PO-1 · Earthworks']);
    expect(h.searchSubcontractPos).toHaveBeenCalledWith(expect.objectContaining({ projectIds: ['p1'] }));
  });

  it('denies New certificate action to a Project Manager who only has foreign projects', async () => {
    h.realRole = 'Project Manager';
    h.currentUser = { id: 'pm-foreign', org_id: 'o1' };
    h.projects = [{ id: 'p1', name: 'Other Project', project_manager_id: 'pm-1' }];
    h.pos = [{ po_id: 'po1', po_number: 'PO-1', title: 'Earthworks', project_id: 'p1', vendor_id: 'v1', work_order_id: 'w1', currency: 'IDR' }];
    renderPage();

    await waitFor(() => expect(screen.queryByRole('button', { name: 'New certificate' })).not.toBeInTheDocument());
  });

  it('a Project Manager with no managed projects gets no PO search results and no New certificate action', async () => {
    h.realRole = 'Project Manager';
    h.currentUser = { id: 'pm-none', org_id: 'o1' };
    h.projects = [];
    h.pos = [{ po_id: 'po1', po_number: 'PO-1', title: 'Earthworks', project_id: 'p1', vendor_id: 'v1', work_order_id: 'w1', currency: 'IDR' }];
    renderPage();

    await waitFor(() => expect(screen.queryByRole('button', { name: 'New certificate' })).not.toBeInTheDocument());
    expect(h.searchSubcontractPos).not.toHaveBeenCalled();
  });

  it('does not offer New certificate action to a PM when subcontract POs are pending', async () => {
    h.realRole = 'Project Manager';
    h.currentUser = { id: 'pm-1', org_id: 'o1' };
    h.projects = [{ id: 'p1', name: 'Project 1', project_manager_id: 'pm-1' }];
    h.posPending = true;
    renderPage();

    await waitFor(() => expect(h.searchSubcontractPos).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'New certificate' })).not.toBeInTheDocument();
  });

  it('does not offer New certificate action to a PM when the PO probe fails', async () => {
    h.realRole = 'Project Manager';
    h.currentUser = { id: 'pm-1', org_id: 'o1' };
    h.projects = [{ id: 'p1', name: 'Project 1', project_manager_id: 'pm-1' }];
    h.posError = true;
    renderPage();

    await waitFor(() => expect(h.searchSubcontractPos).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'New certificate' })).not.toBeInTheDocument());
  });

  it('does not offer New certificate action to a PM when projects query is in error', async () => {
    h.realRole = 'Project Manager';
    h.currentUser = { id: 'pm-1', org_id: 'o1' };
    h.projectsError = true;
    renderPage();

    expect(screen.queryByRole('button', { name: 'New certificate' })).not.toBeInTheDocument();
  });

  it('keeps chosen-project gate enabled only for lawful PO and submits prepared certificate', async () => {
    h.realRole = 'Project Manager';
    h.currentUser = { id: 'pm-1', org_id: 'o1' };
    h.projects = [{ id: 'p1', name: 'Managed Project', project_manager_id: 'pm-1' }];
    h.pos = [{ po_id: 'po1', po_number: 'PO-1', title: 'Earthworks', project_id: 'p1', vendor_id: 'v1', work_order_id: 'w1', currency: 'IDR' }];
    renderPage();

    await userEvent.click((await screen.findAllByRole('button', { name: 'New certificate' }))[0]);
    const prepareBtn = screen.getByRole('button', { name: 'Prepare certificate' });
    expect(prepareBtn).toBeDisabled();

    await pickOption(screen.getByRole('combobox', { name: /Subcontract purchase order/ }), /PO-1/);
    await userEvent.type(screen.getByLabelText(/Month/), '2026-03');
    expect(prepareBtn).toBeEnabled();

    await userEvent.click(prepareBtn);
    expect(h.prepare.mutate).toHaveBeenCalledWith(
      { poId: 'po1', periodStart: '2026-03-01' },
      expect.any(Object),
    );
  });

  it('finds a purchase order beyond the first page by typing its number, chooses it and prepares the certificate', async () => {
    h.pos = Array.from({ length: 30 }, (_, i) => ({
      po_id: `po-${i + 1}`, po_number: `PO-${String(i + 1).padStart(3, '0')}`, title: `Work ${i + 1}`,
      project_id: 'p1', vendor_id: 'v1', work_order_id: `wo-${i + 1}`, currency: 'IDR',
    }));
    h.pos[29] = { po_id: 'po-deep', po_number: 'PO-999', title: 'Deep Order', project_id: 'p1', vendor_id: 'v1', work_order_id: 'wo-9', currency: 'IDR' };
    renderPage();

    await userEvent.click(screen.getAllByRole('button', { name: 'New certificate' })[0]);
    const poField = screen.getByRole('combobox', { name: /Subcontract purchase order/ });
    await userEvent.click(poField);
    const searchBox = await screen.findByRole('combobox', { name: /^Search purchase orders/i });
    await screen.findAllByRole('option');
    expect(screen.queryByRole('option', { name: /PO-999/ })).not.toBeInTheDocument();

    await userEvent.type(searchBox, 'PO-999');
    const option = await screen.findByRole('option', { name: /PO-999 · Deep Order/ });
    expect(option).toBeInTheDocument();
    await waitFor(() => expect(h.searchSubcontractPos).toHaveBeenCalledWith(expect.objectContaining({ query: 'PO-999', offset: 0 })));
    await userEvent.click(option);
    expect(screen.getByRole('combobox', { name: /Subcontract purchase order/ })).toHaveTextContent('PO-999 · Deep Order');

    await userEvent.type(screen.getByLabelText(/Month/), '2026-03');
    await userEvent.click(screen.getByRole('button', { name: 'Prepare certificate' }));
    expect(h.prepare.mutate).toHaveBeenCalledWith(
      { poId: 'po-deep', periodStart: '2026-03-01' },
      expect.any(Object),
    );
  });

  it('a Project Manager search is limited to the managed project ids', async () => {
    h.realRole = 'Project Manager';
    h.currentUser = { id: 'pm-1', org_id: 'o1' };
    h.projects = [
      { id: 'p1', name: 'Managed Project', project_manager_id: 'pm-1' },
      { id: 'p2', name: 'Foreign Project', project_manager_id: 'pm-2' },
      { id: 'p3', name: 'Other Managed Project', project_manager_id: 'pm-1' },
    ];
    h.pos = [
      { po_id: 'po1', po_number: 'PO-1', title: 'Earthworks', project_id: 'p1', vendor_id: 'v1', work_order_id: 'w1', currency: 'IDR' },
      { po_id: 'po2', po_number: 'PO-2', title: 'Concrete', project_id: 'p2', vendor_id: 'v1', work_order_id: 'w2', currency: 'IDR' },
      { po_id: 'po3', po_number: 'PO-3', title: 'Steel', project_id: 'p3', vendor_id: 'v1', work_order_id: 'w3', currency: 'IDR' },
    ];
    renderPage();

    await userEvent.click((await screen.findAllByRole('button', { name: 'New certificate' }))[0]);
    const names = await optionNames(screen.getByRole('combobox', { name: /Subcontract purchase order/ }));
    expect(names).toEqual(['PO-1 · Earthworks', 'PO-3 · Steel']);
    expect(names).not.toContain('PO-2 · Concrete');
    expect(h.searchSubcontractPos).toHaveBeenCalledWith(expect.objectContaining({ projectIds: ['p1', 'p3'] }));
  });

  it('a read error shows the picker error state with Retry, never no results', async () => {
    h.posError = true;
    renderPage();

    await userEvent.click(screen.getAllByRole('button', { name: 'New certificate' })[0]);
    await userEvent.click(screen.getByRole('combobox', { name: /Subcontract purchase order/ }));

    expect(await screen.findByText("Couldn't load purchase orders.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText(/No purchase order matches/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing is available to select/)).not.toBeInTheDocument();

    h.posError = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('option', { name: /PO-1 · Earthworks/ })).toBeInTheDocument();
  });
});

it('explains that bulk decisions are unavailable, only when the list has rows', () => {
  h.rows = [row('c1', 'billed', 538.3)];
  renderPage();
  expect(screen.getByText('Bulk decisions are unavailable. Review each item separately.')).toBeInTheDocument();
});

it('shows no bulk decision line on the empty list', () => {
  renderPage();
  expect(screen.getByText('No certificates yet')).toBeInTheDocument();
  expect(screen.queryByText('Bulk decisions are unavailable. Review each item separately.')).not.toBeInTheDocument();
});

it('keeps the title and the Certificates and Rate card tabs inside the list card', () => {
  renderPage();
  const card = screen.getByRole('heading', { name: 'Progress certificates' }).closest('[data-slot="card"]');
  expect(card).not.toBeNull();
  expect(card!).toContainElement(screen.getByRole('tab', { name: 'Certificates' }));
});

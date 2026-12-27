import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

// ── The single-company hook + mutations + the company-contacts read are mocked; the page is the unit. ──
const { detailState, mutations, contactsState } = vi.hoisted(() => ({
  detailState: {
    data: undefined as Record<string, unknown> | null | undefined,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    archive: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    remove: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    setProjectNumberSegment: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
  },
  contactsState: {
    data: [] as Record<string, unknown>[] | undefined,
    isPending: false,
    isError: false,
  },
}));

const partyMappings = vi.hoisted(() => ({ ids: [] as string[], isPending: false, isError: false }));
vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));

vi.mock('@/src/hooks/useCompanyPartyMappings', () => ({ useCompanyPartyMappings: () => partyMappings }));

vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyTaxNumber: () => ({ query: { data: undefined, isSuccess: false }, save: vi.fn() }),
  useCompany: () => detailState,
  useCompanyMutations: () => mutations,
  // AC-IFW-COMPANY-01 hooks — default to empty/idle so existing tests are unaffected.
  useProjectsByClient: () => ({ data: [], isPending: false, isError: false }),
  useProcurementsByVendor: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useContacts', () => ({
  useContactsByCompany: () => contactsState,
  // T17/T14: account-level hooks — default to empty/idle so existing tests are unaffected.
  useCompanyActivities: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useContactMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    logActivity: { mutateAsync: vi.fn(), isPending: false },
    updateActivity: { mutateAsync: vi.fn(), isPending: false },
    deleteActivity: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useCompanyCollections', () => ({
  useCompanyCollections: () => ({ isEnabled: false }),
}));

let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

import CompanyDetail from './CompanyDetail';
import { clearOwnershipCache, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';
import { ownershipMock } from '@/test/domainOwnershipMock';

// list-working-set-return (#683): reads the URL a Companies-index Route landed on, so a return
// test can tell "the bare index" apart from "the SAME filtered/searched URL".
const CompaniesIndexProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="companies-index-probe">Companies index{location.search}</div>;
};

const company = {
  id: 'co1',
  org_id: 'org-1',
  name: 'Cascade Port Authority',
  type: 'Client' as const,
  archived_at: null,
  created_at: '2026-01-01T00:00:00Z',
};

const renderPage = (role: Role = 'Admin', entry = '/companies/co1') => {
  realRole = role;
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/companies/:companyId/:tab" element={<CompanyDetail />} />
          <Route path="/companies/:companyId" element={<CompanyDetail />} />
          <Route path="/companies" element={<CompaniesIndexProbe />} />
          <Route path="/contacts/:contactId" element={<div>Contact page</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
};

// list-working-set-return (#683, AC-LRC-006): the record was opened FROM a narrowed Companies
// list (captured in router state), so Back must return to that filtered URL, not the bare index.
const renderPageWithReturnContext = (role: Role = 'Admin') => {
  realRole = role;
  return render(
    <ToastProvider>
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/companies/co1',
            state: { pmoListReturn: { list: 'companies', path: '/companies?type=Vendor' } },
          },
        ]}
      >
        <Routes>
          <Route path="/companies/:companyId/:tab" element={<CompanyDetail />} />
          <Route path="/companies/:companyId" element={<CompanyDetail />} />
          <Route path="/companies" element={<CompaniesIndexProbe />} />
          <Route path="/contacts/:contactId" element={<div>Contact page</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
};

beforeEach(() => {
  ownershipMock.override = null;
  ownershipMock.retry.mockClear();
  clearOwnershipCache();
  partyMappings.ids = [];
  detailState.data = company;
  detailState.isPending = false;
  detailState.isError = false;
  contactsState.data = [];
  contactsState.isPending = false;
  contactsState.isError = false;
  mutations.update.mutateAsync.mockClear().mockResolvedValue(undefined);
  mutations.setProjectNumberSegment.mutateAsync.mockClear().mockResolvedValue(undefined);
  mutations.archive.mutateAsync.mockClear().mockResolvedValue(undefined);
  realRole = 'Admin';
});

describe('CompanyDetail', () => {
  it('labels the record as a company while keeping its contact link', () => {
    contactsState.data = [{ id: 'c1', full_name: 'Alex Example', archived_at: null }];
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Company')).toBeInTheDocument();
    expect(within(header).getByRole('link', { name: 'Alex Example' })).toHaveAttribute('href', '/contacts/c1');
  });
  it('holds company detail actions when ownership fails', async () => {
    ownershipMock.override = 'error';
    renderPage('Admin');
    expect(screen.getByText(/ownership could not be loaded/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^retry$/i }));
    expect(ownershipMock.retry).toHaveBeenCalled();
  });

  it('requires an ERP party mapping before offering contact creation', () => {
    setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]);
    // Contact creation lives in the record's Contacts section (map #3277 rule 6).
    renderPage('Admin', '/companies/co1/contacts');
    expect(screen.queryAllByRole('button', { name: /add contact/i })).toHaveLength(0);
    expect(screen.getByText(/map this company/i)).toBeInTheDocument();
  });

  it('offers contact creation for an ERP-mapped company', () => {
    setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]);
    partyMappings.ids = ['co1'];
    renderPage();
    expect(screen.getAllByRole('button', { name: /add contact/i }).length).toBeGreaterThan(0);
  });

  it('CW-4b: renders the shared RecordHeader with the company name + type pill, and its fields', () => {
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Cascade Port Authority')).toBeInTheDocument();
    // The categorical company-type pill surfaces in the header.
    expect(within(header).getByText('Client')).toBeInTheDocument();
  });

  it('shows key facts in the header from the lists the page already reads: active contacts and projects', () => {
    contactsState.data = [{ id: 'c1', archived_at: null }, { id: 'c2', archived_at: null }, { id: 'c3', archived_at: '2026-02-01T00:00:00Z' }];
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Active contacts').nextElementSibling).toHaveTextContent('2');
    expect(within(header).getByText('Projects').nextElementSibling).toHaveTextContent('0');
  });

  it('opens the change history from the header, and keeps no History card on the page', () => {
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByRole('button', { name: 'History' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^History$/ })).toHaveLength(1);
  });

  it('keeps a company fact as loading, never a zero, while its list is read', () => {
    contactsState.data = undefined;
    contactsState.isPending = true;
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Active contacts').nextElementSibling).toHaveTextContent('Loading');
  });

  it('CW-4b: shows the loading skeleton while the record is pending', () => {
    detailState.data = undefined;
    detailState.isPending = true;
    renderPage();
    expect(screen.getByTestId('company-loading')).toBeInTheDocument();
  });

  it('CW-4b: shows a calm not-found state when the record is absent', () => {
    detailState.data = null;
    detailState.isPending = false;
    renderPage();
    expect(screen.getByTestId('company-not-found')).toBeInTheDocument();
  });

  it('CW-4b: a transient load error offers Retry', async () => {
    detailState.data = undefined;
    detailState.isError = true;
    renderPage();
    const retry = screen.getByRole('button', { name: /retry|try again/i });
    await userEvent.click(retry);
    expect(detailState.refetch).toHaveBeenCalled();
  });

  it.each([
    ['loading', { data: undefined, isPending: true, isError: false }],
    ['not-found', { data: null, isPending: false, isError: false }],
    ['error', { data: undefined, isPending: false, isError: true }],
  ])('#707: the %s state shows the Back bar only at phone width (hidden on desktop)', (_n, s) => {
    Object.assign(detailState, s);
    renderPage();
    const bar = screen.getByRole('button', { name: /back to companies/i }).parentElement!;
    expect(bar.className).toContain('hidden');
    expect(bar.className).toContain('max-[1100px]:flex');
  });

  it('CW-4b: Back returns to the Companies list', async () => {
    renderPage();
    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    expect(screen.getByText('Companies index')).toBeInTheDocument();
  });

  it('CW-4b: renders the Contacts section (FR-CRM-008) — empty state when none', () => {
    contactsState.data = [];
    renderPage('Admin', '/companies/co1/contacts');
    expect(screen.getByText(/no contacts yet/i)).toBeInTheDocument();
  });

  it('CW-4b: renders the company contacts list (FR-CRM-008) when present', () => {
    contactsState.data = [
      { id: 'ct1', full_name: 'Jane Doe', title: 'Procurement Lead' },
      { id: 'ct2', full_name: 'John Roe', title: null },
    ];
    renderPage('Admin', '/companies/co1/contacts');
    // T18: Jane Doe may appear twice — once as Primary Contact link and once in the
    // contacts list. Use getAllByText and assert at least one occurrence.
    expect(screen.getAllByText('Jane Doe').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('John Roe').length).toBeGreaterThanOrEqual(1);
  });

  it('CW-4b: a contact in the Contacts section navigates to its routable /contacts/:id page (the master-data graph is navigable)', async () => {
    contactsState.data = [{ id: 'ct1', full_name: 'Jane Doe', title: 'Procurement Lead' }];
    renderPage('Admin', '/companies/co1/contacts');
    await userEvent.click(screen.getByRole('link', { name: /open jane doe/i }));
    expect(screen.getByText('Contact page')).toBeInTheDocument();
  });

  it('CW-4b: the Contacts section shows a loading state while contacts are fetching', () => {
    contactsState.isPending = true;
    contactsState.data = [];
    renderPage('Admin', '/companies/co1/contacts');
    expect(screen.getByRole('status', { name: /loading contacts/i })).toBeInTheDocument();
  });

  it('CW-4b: a manager can open the edit modal from the header and save an update', async () => {
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /^edit$/i }));
    const dialog = await screen.findByRole('dialog', { name: /edit company/i });
    const nameField = within(dialog).getByLabelText(/company name/i);
    await userEvent.clear(nameField);
    await userEvent.type(nameField, 'Cascade Holdings');
    await userEvent.click(within(dialog).getByRole('button', { name: /save company/i }));
    expect(mutations.update.mutateAsync).toHaveBeenCalledWith({
      id: 'co1',
      input: expect.objectContaining({ name: 'Cascade Holdings' }),
      opened: expect.objectContaining({ id: 'co1' }),
    });
  });

  it('CW-4b: a manager can archive from the header (confirm-before-write)', async () => {
    renderPage('Admin');
    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /^archive$/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /archive company/i }));
    expect(mutations.archive.mutateAsync).toHaveBeenCalledWith('co1');
  });

  it('CW-4b: an Engineer (no company access) sees the access-denied surface, not the record', () => {
    renderPage('Engineer');
    expect(screen.getByText(/don't have access to companies/i)).toBeInTheDocument();
    expect(screen.queryByTestId('record-header')).toBeNull();
  });
});

// list-working-set-return (#683, AC-LRC-006): the mobile BackBar honours a validated captured
// Companies context and falls back to the bare index for a direct/copied link.
describe('CompanyDetail — list-return context (AC-LRC-006)', () => {
  it('AC-LRC-010: a direct/copied link (no captured context) Back returns to the bare Companies index', async () => {
    renderPage();
    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    expect(screen.getByTestId('companies-index-probe')).toHaveTextContent('Companies index');
    expect(screen.getByTestId('companies-index-probe').textContent).toBe('Companies index');
  });

  it('AC-LRC-006: a record opened from a narrowed Companies list returns to that SAME filtered URL', async () => {
    renderPageWithReturnContext();
    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    expect(screen.getByTestId('companies-index-probe')).toHaveTextContent(
      'Companies index?type=Vendor',
    );
  });

  it('AC-LRC-006: archive-success also returns to the SAME filtered list context, not a bare reset', async () => {
    renderPageWithReturnContext();
    await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /^archive$/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /archive company/i }));
    await screen.findByTestId('companies-index-probe');
    expect(screen.getByTestId('companies-index-probe')).toHaveTextContent(
      'Companies index?type=Vendor',
    );
  });

  it('AC-LRC-010: a captured context belonging to a DIFFERENT list is ignored — Back falls back to the index', async () => {
    render(
      <ToastProvider>
        <MemoryRouter
          initialEntries={[
            {
              pathname: '/companies/co1',
              state: { pmoListReturn: { list: 'contacts', path: '/contacts?company=co9' } },
            },
          ]}
        >
          <Routes>
            <Route path="/companies/:companyId/:tab" element={<CompanyDetail />} />
          <Route path="/companies/:companyId" element={<CompanyDetail />} />
            <Route path="/companies" element={<CompaniesIndexProbe />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    expect(screen.getByTestId('companies-index-probe').textContent).toBe('Companies index');
  });
});


it('company detail edits the local short name while legal identity stays read-only on an external company', async () => {
  setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]);
  renderPage();
  await userEvent.click(screen.getByRole('button', { name: /^edit$/i }));
  const dialog = await screen.findByRole('dialog', { name: /edit company/i });
  expect(within(dialog).getByLabelText(/company name/i)).toBeDisabled();
  await userEvent.type(within(dialog).getByLabelText(/short name/i), 'Example');
  await userEvent.click(within(dialog).getByRole('button', { name: /save company/i }));
  expect(mutations.update.mutateAsync).toHaveBeenCalledWith({ id: company.id, input: { name: company.name, type: 'Client', short_name: 'Example' }, opened: expect.objectContaining({ id: company.id }) });
});

it('preserves the stored legal name when saving an external company nickname', async () => {
  const original = { ...company, name: `  ${company.name}  ` };
  detailState.data = original;
  setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]);
  renderPage();
  await userEvent.click(screen.getByRole('button', { name: /^edit$/i }));
  const dialog = await screen.findByRole('dialog', { name: /edit company/i });
  await userEvent.type(within(dialog).getByLabelText(/short name/i), 'Example');
  await userEvent.click(within(dialog).getByRole('button', { name: /save company/i }));
  expect(mutations.update.mutateAsync).toHaveBeenCalledWith({ id: original.id, input: { name: original.name, type: 'Client', short_name: 'Example' }, opened: expect.objectContaining({ id: original.id }) });
  await waitFor(() => expect(mutations.setProjectNumberSegment.mutateAsync).toHaveBeenCalledWith({ id: original.id, segment: null }));
});

it('keeps an Internal company editable without offering a type conversion under external ownership', async () => {
  detailState.data = { ...company, type: 'Internal' };
  setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]);
  renderPage();
  await userEvent.click(screen.getByRole('button', { name: /^edit$/i }));
  const dialog = await screen.findByRole('dialog', { name: /edit company/i });
  expect(within(dialog).getByLabelText(/company name/i)).toBeEnabled();
  expect(within(dialog).getByLabelText(/^type/i, { selector: 'input, select, textarea' })).toBeDisabled();
});

it('holds a pending type conversion if ownership changes while editing', async () => {
  detailState.data = { ...company, type: 'Internal' };
  renderPage();
  await userEvent.click(screen.getByRole('button', { name: /^edit$/i }));
  const dialog = await screen.findByRole('dialog', { name: /edit company/i });
  await userEvent.selectOptions(within(dialog).getByLabelText(/^type/i, { selector: 'input, select, textarea' }), 'Vendor');
  act(() => setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]));
  expect(within(dialog).getByRole('button', { name: /save company/i })).toBeDisabled();
});

it('holds a pending legal-name edit if ownership changes while editing', async () => {
  renderPage();
  await userEvent.click(screen.getByRole('button', { name: /^edit$/i }));
  const dialog = await screen.findByRole('dialog', { name: /edit company/i });
  await userEvent.type(within(dialog).getByLabelText(/company name/i), ' Revised');
  act(() => setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]));
  expect(within(dialog).getByRole('button', { name: /save company/i })).toBeDisabled();
});

// Role-job (owner 2026-11-24): the job, in the customer's words — "open the client and see who there is
// to talk to". Signed in as the Project Manager who does it, on the screen, not as an Admin proving a rule.
describe('JOB-COMPANY-RECORD a Project Manager works the company record', () => {
  it('opens the client, finds its person and follows that person to their contact record', async () => {
    contactsState.data = [{ id: 'ct1', full_name: 'Rina Example', title: 'Procurement lead', email: 'rina@example.com', phone: null, company_id: 'co1', archived_at: null }];
    renderPage('Project Manager');

    // The trail names the record and the tab carries its count.
    expect(screen.getAllByText('Cascade Port Authority').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('tab', { name: /Contacts/ }));
    // The name is also the header's primary-contact fact, so assert at least one.
    expect(screen.getAllByText('Rina Example').length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('link', { name: 'Open Rina Example' }));
    expect(screen.getByText('Contact page')).toBeInTheDocument();
  });
});

// #3546: a tab count is a claim about the collection. It shows only once the read answered; a pending,
// failed or disabled read shows no count, while a confirmed empty read still reads zero.
describe('CompanyDetail tab counts answer only known reads (#3546)', () => {
  it('shows no Contacts count while the contacts read is pending', () => {
    contactsState.data = undefined;
    contactsState.isPending = true;
    renderPage();
    expect(screen.getByRole('tab', { name: /^Contacts$/ })).toBeInTheDocument();
  });

  it('shows no Contacts count when the contacts read failed', () => {
    contactsState.data = undefined;
    contactsState.isPending = false;
    contactsState.isError = true;
    renderPage();
    expect(screen.getByRole('tab', { name: /^Contacts$/ })).toBeInTheDocument();
  });

  it('shows zero Contacts for a confirmed empty answer', () => {
    contactsState.data = [];
    renderPage();
    expect(screen.getByRole('tab', { name: 'Contacts 0' })).toBeInTheDocument();
  });

  it('counts only active contacts, leaving archived ones out', () => {
    contactsState.data = [
      { id: 'ct1', full_name: 'Rina Example', company_id: 'co1', archived_at: null },
      { id: 'ct2', full_name: 'Old Contact', company_id: 'co1', archived_at: '2026-02-01T00:00:00Z' },
    ];
    renderPage();
    expect(screen.getByRole('tab', { name: 'Contacts 1' })).toBeInTheDocument();
  });

  it('counts every active contact when the read is populated', () => {
    contactsState.data = [
      { id: 'ct1', full_name: 'Rina Example', company_id: 'co1', archived_at: null },
      { id: 'ct3', full_name: 'Budi Example', company_id: 'co1', archived_at: null },
    ];
    renderPage();
    expect(screen.getByRole('tab', { name: 'Contacts 2' })).toBeInTheDocument();
  });
});

it('shows four company facts and keeps the remaining details available', () => {
  detailState.data = { ...company, short_name: 'Cascade', client_number_segment: '123', vendor_code: 'V1', payment_terms_days: 30, address: 'Harbour Road' };
  renderPage();
  const header = within(screen.getByTestId('record-header'));
  expect(header.getByText('30')).toBeVisible();
  expect(header.getByText(/Harbour Road/)).toBeVisible();
  expect(header.queryByRole('button', { name: /show details/i })).not.toBeInTheDocument();
});

describe('CompanyDetail record header', () => {
  it('shows the short name, client number segment, vendor code and payment terms as key facts', () => {
    detailState.data = { ...company, short_name: 'Cascade', client_number_segment: '123', vendor_code: 'V1', payment_terms_days: 30 };
    renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.getByText('Short name')).toBeVisible();
    expect(within(header.getByText('Short name').parentElement!).getByText('Cascade')).toBeVisible();
    expect(header.getByText('Client number segment')).toBeVisible();
    expect(header.getByText('Vendor code')).toBeVisible();
    expect(header.getByText('Payment terms (days)')).toBeVisible();
  });

  it('keeps a real zero for payment terms instead of leaving the fact out', () => {
    detailState.data = { ...company, short_name: null, client_number_segment: null, vendor_code: null, payment_terms_days: 0 };
    renderPage();
    const fact = within(screen.getByTestId('record-header')).getByText('Payment terms (days)').parentElement!;
    expect(within(fact).getByText('0')).toBeVisible();
  });

  it('leaves out the held line because a company has no holder, and the hidden-figure line because it has no figure to hide', () => {
    renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.queryByTestId('record-holder-line')).toBeNull();
    expect(header.queryByTestId('record-header-hidden-line')).toBeNull();
  });
});

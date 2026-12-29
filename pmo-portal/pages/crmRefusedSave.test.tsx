/**
 * #3833: a refused company or contact save shows its reason once, in the form, and `save_failed` is recorded once.
 * Every page that opens one of the two shared forms is covered, because each page passes its own `onError`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import { AppError } from '@/src/lib/appError';

const m = vi.hoisted(() => {
  const read = <T,>(data: T) => ({ data, isPending: false, isError: false, isSuccess: true, isFetching: false, refetch: vi.fn() });
  const mutation = () => ({ mutateAsync: vi.fn(), isPending: false });
  return {
    read,
    toast: vi.fn(),
    trackSaveFailed: vi.fn(),
    companies: { create: mutation(), update: mutation(), archive: mutation(), remove: mutation(), setProjectNumberSegment: mutation() },
    contacts: {
      create: mutation(), update: mutation(), archive: mutation(), remove: mutation(),
      logActivity: mutation(), updateActivity: mutation(), deleteActivity: mutation(),
    },
    company: { id: 'co1', org_id: 'org-1', name: 'Harbor Works', type: 'Client', archived_at: null, created_at: '2026-01-01T00:00:00Z' },
    contact: {
      id: 'ct1', org_id: 'org-1', company_id: 'co1', full_name: 'Jane Doe', title: null, email: null, phone: null, notes: null,
      archived_at: null, created_at: '2026-01-01T00:00:00Z',
    },
  };
});

vi.mock('@/src/components/blocks/Toast', async (original) => ({
  ...(await original<typeof import('@/src/components/blocks/Toast')>()),
  useToast: () => ({ toast: m.toast }),
}));
vi.mock('@/src/lib/analytics', async (original) => ({
  ...(await original<typeof import('@/src/lib/analytics')>()),
  trackSaveFailed: m.trackSaveFailed,
}));
vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/hooks/useCompanyPartyMappings', () => ({ useCompanyPartyMappings: () => ({ ids: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useCompanyCollections', () => ({ useCompanyCollections: () => ({ isEnabled: false }) }));
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompaniesPage: () => m.read({ rows: [m.company], total: 1 }),
  useCompanyDirectoryDetails: () => m.read(undefined),
  useCompaniesTotal: () => m.read(1),
  useCompaniesExportAll: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCompanyOptions: () => m.read([m.company]),
  useCompany: () => m.read(m.company),
  useCompanyTaxNumber: () => ({ query: { data: undefined, isSuccess: false }, save: vi.fn() }),
  useProjectsByClient: () => m.read([]),
  useProcurementsByVendor: () => m.read([]),
  useCompanyMutations: () => m.companies,
}));
vi.mock('@/src/hooks/useContacts', () => ({
  useContactsPage: () => m.read({ rows: [m.contact], total: 1 }),
  useContactsTotal: () => m.read(1),
  useContactsExportAll: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useContactsByCompany: () => m.read([m.contact]),
  useCompanyActivities: () => m.read([]),
  useContact: () => m.read(m.contact),
  useContactActivities: () => m.read([]),
  useContactMeetings: () => m.read([]),
  useContactMutations: () => m.contacts,
}));

import Companies from './Companies';
import CompanyDetail from './CompanyDetail';
import ContactDetail from './ContactDetail';
import Contacts from './Contacts';

const show = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/companies" element={<Companies />} />
        <Route path="/companies/:companyId/:tab?" element={<CompanyDetail />} />
        <Route path="/contacts" element={<Contacts />} />
        <Route path="/contacts/:contactId/:tab?" element={<ContactDetail />} />
      </Routes>
    </MemoryRouter>,
  );

const refusal = new AppError('Only the account owner can change this record.', '42501');

/** The reason is in the form once, no pop-up repeats it, the form stays open, and one event is recorded. */
async function expectOneMessage(dialog: HTMLElement) {
  expect(await within(dialog).findByText(refusal.message)).toBeInTheDocument();
  expect(screen.getAllByText(refusal.message)).toHaveLength(1);
  expect(m.toast).not.toHaveBeenCalled();
  expect(dialog).toBeInTheDocument();
  expect(m.trackSaveFailed).toHaveBeenCalledTimes(1);
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const save of [m.companies.create, m.companies.update, m.contacts.create, m.contacts.update]) {
    save.mutateAsync.mockRejectedValue(refusal);
  }
});

describe('#3833: a refused company save shows its reason once', () => {
  it('in the directory', async () => {
    const user = userEvent.setup();
    show('/companies');
    await user.click(screen.getByRole('button', { name: /new company/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/company name/i), 'Westvale');
    await user.click(within(dialog).getByRole('button', { name: /^create company$/i }));
    await expectOneMessage(dialog);
  });

  it('on the company record', async () => {
    const user = userEvent.setup();
    show('/companies/co1');
    await user.click(screen.getByRole('button', { name: /^edit$/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^save company$/i }));
    await expectOneMessage(dialog);
  });

  it('when only the client number is refused', async () => {
    m.companies.update.mutateAsync.mockResolvedValue(undefined);
    m.companies.setProjectNumberSegment.mutateAsync.mockRejectedValue(refusal);
    const user = userEvent.setup();
    show('/companies/co1');
    await user.click(screen.getByRole('button', { name: /^edit$/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^save company$/i }));
    expect(await within(dialog).findByTestId('company-partial-save')).toHaveTextContent(refusal.message);
    expect(m.toast).not.toHaveBeenCalled();
    expect(m.trackSaveFailed).toHaveBeenCalledTimes(1);
  });
});

describe('#3833: a refused contact save shows its reason once', () => {
  it('in the directory', async () => {
    const user = userEvent.setup();
    show('/contacts');
    await user.click(within(screen.getByText('Jane Doe').closest('tr')!).getByRole('button', { name: /row actions/i }));
    await user.click(screen.getByRole('menuitem', { name: /edit/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^save contact$/i }));
    await expectOneMessage(dialog);
  });

  it('on the contact record', async () => {
    const user = userEvent.setup();
    show('/contacts/ct1');
    await user.click(screen.getByRole('button', { name: /actions/i }));
    await user.click(await screen.findByRole('menuitem', { name: /^edit$/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^save contact$/i }));
    await expectOneMessage(dialog);
  });

  it('when it is added from a company record', async () => {
    const user = userEvent.setup();
    show('/companies/co1/contacts');
    await user.click(screen.getAllByRole('button', { name: /add contact/i })[0]);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/full name/i), 'Sam Lee');
    await user.click(within(dialog).getByRole('button', { name: /^create contact$/i }));
    await expectOneMessage(dialog);
  });
});

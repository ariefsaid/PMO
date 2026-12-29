import { clearOwnershipCache, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';
import { pickOption } from '@/src/test/pickCombobox';
import { ownershipMock } from '@/test/domainOwnershipMock';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { firstInstantOfZonedCalendarDay, formatDay } from '@/src/lib/format';

// ── The single-contact hook + activities + mutations + the companies list are mocked. ──
const { detailState, meetingsState, activitiesState, mutations, companiesState, companyRefState } = vi.hoisted(() => ({
  meetingsState: {
    hasNextPage: false, isFetchNextPageError: false, fetchNextPage: vi.fn(),
    isFetched: false, isFetching: false,
    data: [] as { id: string; title: string; occurred_at: string }[] | undefined,
    isPending: false,
    isError: false,
    refetch: vi.fn(() => new Promise<unknown>(() => {})),
  },
  detailState: {
    data: undefined as Record<string, unknown> | null | undefined,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  activitiesState: {
    data: [] as Record<string, unknown>[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    archive: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    remove: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    logActivity: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    updateActivity: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    deleteActivity: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
  },
  companiesState: {
    data: [{ id: 'co1', name: 'Cascade Port Authority', type: 'Client' }],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  companyRefState: {
    data: undefined as Record<string, unknown> | null | undefined,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));
const companyReads = vi.hoisted(() => ({ options: [] as Array<boolean | undefined>, byId: [] as Array<string | undefined> }));
const permissionOverrides = vi.hoisted(() => ({
  contactView: null as boolean | null,
  contactActivityCreate: null as boolean | null,
}));

vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));
vi.mock('@/src/auth/usePermission', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/auth/usePermission')>();
  return {
    ...actual,
    usePermission: () => {
      const may = actual.usePermission();
      return (action: Parameters<typeof may>[0], entity: Parameters<typeof may>[1], context?: Parameters<typeof may>[2]) => {
        if (action === 'view' && entity === 'contact' && permissionOverrides.contactView !== null) {
          return permissionOverrides.contactView;
        }
        if (action === 'create' && entity === 'contactActivity' && permissionOverrides.contactActivityCreate !== null) {
          return permissionOverrides.contactActivityCreate;
        }
        return may(action, entity, context);
      };
    },
  };
});

vi.mock('@/src/hooks/useContacts', () => ({
  useContact: () => detailState,
  useContactActivities: () => activitiesState,
  // DD-MTG-6 (I7): the timeline's meetings half — empty by default; a describe block sets it per case.
  useContactMeetings: () => meetingsState,
  useContactMutations: () => mutations,
}));
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: (opts?: { enabled?: boolean }) => { companyReads.options.push(opts?.enabled); return companiesState; },
  useCompany: (id?: string) => { companyReads.byId.push(id); return companyRefState; },
}));

let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));

import ContactDetail from './ContactDetail';

const contact = {
  id: 'ct1',
  org_id: 'org-1',
  company_id: 'co1',
  full_name: 'Jane Doe',
  title: 'Procurement Lead',
  email: 'jane@example.com',
  phone: '+1 555 010 0000',
  notes: 'Key contact',
  archived_at: null,
  created_at: '2026-01-01T00:00:00Z',
};

// list-working-set-return (#683): reads the URL + router state a Contacts/Companies-index Route
// landed on. `data-state` (not visible text) so existing exact-text assertions stay unaffected.
const IndexProbe: React.FC<{ label: string }> = ({ label }) => {
  const location = useLocation();
  return (
    <div data-testid={`${label}-probe`} data-state={JSON.stringify(location.state ?? null)}>
      {label}
      {location.search}
    </div>
  );
};

const renderPage = (role: Role = 'Admin') => {
  realRole = role;
  const page = () => (
    <ToastProvider>
      <MemoryRouter initialEntries={['/contacts/ct1']}>
        <Routes>
          <Route path="/contacts/:contactId/:tab" element={<ContactDetail />} />
          <Route path="/contacts/:contactId" element={<ContactDetail />} />
          <Route path="/contacts" element={<IndexProbe label="Contacts index" />} />
          <Route path="/companies/:companyId" element={<IndexProbe label="Company record" />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>
  );
  const view = render(page());
  return { ...view, refresh: () => view.rerender(page()) };
};

// AC-LRC-007: the record was opened FROM a narrowed Contacts list (captured in router state).
const renderPageWithReturnContext = (role: Role = 'Admin') => {
  realRole = role;
  return render(
    <ToastProvider>
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/contacts/ct1',
            state: {
              pmoListReturn: {
                list: 'contacts',
                path: '/contacts?company=22222222-2222-4222-8222-222222222222',
              },
            },
          },
        ]}
      >
        <Routes>
          <Route path="/contacts/:contactId/:tab" element={<ContactDetail />} />
          <Route path="/contacts/:contactId" element={<ContactDetail />} />
          <Route path="/contacts" element={<IndexProbe label="Contacts index" />} />
          <Route path="/companies/:companyId" element={<IndexProbe label="Company record" />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
};

const openRecordActions = async () => {
  await userEvent.click(screen.getByRole('button', { name: /more actions/i }));
};

beforeEach(() => {
  permissionOverrides.contactView = null;
  permissionOverrides.contactActivityCreate = null;
  ownershipMock.override = null;
  ownershipMock.retry.mockClear();
  clearOwnershipCache();
  detailState.data = contact;
  detailState.isPending = false;
  detailState.isError = false;
  companiesState.data = [{ id: 'co1', name: 'Cascade Port Authority', type: 'Client' }];
  companiesState.isPending = false;
  companiesState.isError = false;
  companiesState.refetch.mockClear();
  companyRefState.data = { id: 'co1', name: 'Cascade Port Authority', type: 'Client', archived_at: null };
  companyReads.options.length = 0;
  companyReads.byId.length = 0;
  companyRefState.isPending = false;
  companyRefState.isError = false;
  activitiesState.data = [];
  activitiesState.isPending = false;
  activitiesState.isError = false;
  activitiesState.refetch.mockClear();
  meetingsState.data = [];
  meetingsState.isPending = false;
  meetingsState.isError = false;
  meetingsState.isFetched = false; meetingsState.isFetching = false;
  meetingsState.hasNextPage = false; meetingsState.isFetchNextPageError = false;
  meetingsState.fetchNextPage.mockClear();
  meetingsState.refetch.mockClear();
  mutations.update.mutateAsync.mockClear().mockResolvedValue(undefined);
  mutations.archive.mutateAsync.mockClear().mockResolvedValue(undefined);
  mutations.logActivity.mutateAsync.mockClear().mockResolvedValue(undefined);
  realRole = 'Admin';
});

describe('ContactDetail meetings history', () => {
  const meeting = { id: 'm1', title: 'Site walk', occurred_at: '2026-03-02T09:00:00Z' };

  it('shows the Meetings tab without a count while the history is pending', async () => {
    meetingsState.data = undefined;
    meetingsState.isPending = true;
    renderPage('Admin');
    await userEvent.click(screen.getByRole('tab', { name: 'Meetings' }));
    expect(screen.getByRole('tab', { name: 'Meetings' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows the Meetings tab without a count when the history failed', () => {
    meetingsState.data = undefined;
    meetingsState.isError = true;
    renderPage('Admin');
    expect(screen.getByRole('tab', { name: 'Meetings' })).toBeInTheDocument();
  });

  it('retries only the meeting history and ignores a second retry while it runs', async () => {
    meetingsState.data = undefined;
    meetingsState.isError = true;
    const view = renderPage('Admin');
    await userEvent.click(screen.getByRole('tab', { name: 'Meetings' }));
    expect(screen.getAllByText('Minuted meetings could not be loaded.').length).toBeGreaterThan(0);
    const retry = screen.getByRole('button', { name: /^retry$/i });
    await userEvent.click(retry);
    Object.assign(meetingsState, { isError: false, isFetched: true, isFetching: true, isPending: true });
    view.refresh();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    expect(meetingsState.refetch).toHaveBeenCalledTimes(1);
    expect(retry).toHaveFocus();
  });

  it('offers the next page without claiming that the first page is the full history', async () => {
    meetingsState.data = [meeting];
    meetingsState.hasNextPage = true;
    const view = renderPage();
    await userEvent.click(screen.getByRole('tab', { name: 'Meetings' }));
    await userEvent.click(screen.getByRole('button', { name: 'Load more meetings' }));
    expect(meetingsState.fetchNextPage).toHaveBeenCalledTimes(1);
    meetingsState.isError = true;
    meetingsState.isFetchNextPageError = true;
    view.refresh();
    expect(screen.getAllByRole('link', { name: 'Site walk' }).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: /^retry$/i }));
    expect(meetingsState.fetchNextPage).toHaveBeenCalledTimes(2);
    expect(meetingsState.refetch).not.toHaveBeenCalled();
  });

  it('keeps the search while looking beyond the first page of meetings', async () => {
    meetingsState.data = [meeting];
    meetingsState.hasNextPage = true;
    const view = renderPage();
    await userEvent.click(screen.getByRole('tab', { name: 'Meetings' }));
    const search = screen.getByLabelText('Search this list');
    await userEvent.type(search, 'Design');
    expect(await screen.findByText('No matches in the meetings loaded so far')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more meetings' }));
    meetingsState.data = [meeting, { ...meeting, id: 'm2', title: 'Design review' }];
    meetingsState.hasNextPage = false;
    view.refresh();
    expect(search).toHaveValue('Design');
    expect(screen.getAllByRole('link', { name: 'Design review' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'Meetings 2' })).toBeInTheDocument();
  });

  it('reports zero for a confirmed empty history', () => {
    meetingsState.data = [];
    renderPage('Admin');
    expect(screen.getByRole('tab', { name: 'Meetings 0' })).toBeInTheDocument();
  });

  it('counts and lists the meetings once the history is known', async () => {
    meetingsState.data = [meeting, { ...meeting, id: 'm2', title: 'Design review' }];
    renderPage('Admin');
    expect(screen.getByRole('tab', { name: 'Meetings 2' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Meetings 2' }));
    expect(screen.getAllByRole('link', { name: 'Site walk' }).length).toBeGreaterThan(0);
  });
});

describe('ContactDetail', () => {
  it('opens the activity form from the Meetings tab', async () => {
    renderPage('Admin');
    await userEvent.click(screen.getByRole('tab', { name: /meetings/i }));
    await userEvent.click(screen.getByTestId('contact-log-activity'));
    expect(await screen.findByLabelText(/subject/i)).toBeInTheDocument();
  });
  it('holds contact detail actions when ownership fails', async () => {
    ownershipMock.override = 'error';
    renderPage('Admin');
    expect(screen.getByText(/ownership could not be loaded/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^retry$/i }));
    expect(ownershipMock.retry).toHaveBeenCalled();
  });

  it('renders the contact name and all key contact facts in the record header', () => {
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Jane Doe')).toBeInTheDocument();
    expect(within(header).queryByText('Contact')).not.toBeInTheDocument();
    expect(within(header).getByText('Procurement Lead')).toBeInTheDocument();
    expect(screen.getAllByText('Procurement Lead')).toHaveLength(1);
    expect(within(header).getByText('Company')).toBeInTheDocument();
    expect(within(header).getByText('Email')).toBeInTheDocument();
    expect(within(header).getByText('Phone')).toBeInTheDocument();
    expect(within(header).getByRole('link', { name: 'Cascade Port Authority' })).toBeInTheDocument();
    expect(within(header).getByRole('link', { name: 'jane@example.com' })).toHaveAttribute('href', 'mailto:jane@example.com');
    expect(within(header).getByRole('link', { name: '+1 555 010 0000' })).toHaveAttribute('href', 'tel:+15550100000');
    expect(screen.getByText('Key contact')).toBeInTheDocument();
  });

  it('keeps the title fact visible when the contact has no title value', () => {
    detailState.data = { ...contact, title: null };
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByText('—')).toBeInTheDocument();
  });

  it('B4 keeps Log activity primary and Edit and Archive in the action menu', async () => {
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByRole('button', { name: /log activity/i })).toBeInTheDocument();
    await openRecordActions();
    expect(screen.getByRole('menuitem', { name: /^archive$/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^edit$/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: /^archive$/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Archive Jane Doe?' });
    expect(dialog).toHaveTextContent(
      'They will be hidden from the default list. Existing activity stays intact. You can restore them any time.',
    );
  });

  it('hides Log activity when the viewer may see contacts but cannot create contact activities', () => {
    permissionOverrides.contactView = true;
    permissionOverrides.contactActivityCreate = false;
    renderPage('Engineer');
    expect(screen.getByRole('heading', { name: 'Jane Doe' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /log activity/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/subject/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /^archive$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /more actions/i })).not.toBeInTheDocument();
  });

  it('B5 Admin sees Edit, Archive in the action menu, and Log activity under the real policy', async () => {
    renderPage('Admin');
    const header = screen.getByTestId('record-header');
    expect(within(header).getByRole('button', { name: /log activity/i })).toBeInTheDocument();
    await openRecordActions();
    expect(screen.getByRole('menuitem', { name: /^edit$/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^archive$/i })).toBeInTheDocument();
  });

  it('B5 Project Manager sees Edit and Log activity but no Archive under the real policy', async () => {
    renderPage('Project Manager');
    const header = screen.getByTestId('record-header');
    expect(within(header).getByRole('button', { name: /log activity/i })).toBeInTheDocument();
    await openRecordActions();
    expect(screen.getByRole('menuitem', { name: /^edit$/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /^archive$/i })).not.toBeInTheDocument();
  });

  it('explains an unavailable company in visible text', () => {
    detailState.data = { ...contact, company_id: 'co-missing' };
    companyRefState.data = null;
    renderPage();
    expect(screen.getByText('This company is not in your company directory.')).toBeVisible();
  });

  it('#3757: names the company by id and reads the directory only once the edit form opens', async () => {
    companyRefState.data = { id: 'co1', name: 'Cascade Port Authority', type: 'Client', archived_at: null };
    renderPage('Admin');
    expect(screen.getByRole('link', { name: 'Cascade Port Authority' })).toBeVisible();
    expect(companyReads.byId).toContain('co1');
    expect(companyReads.options.every((enabled) => enabled === false)).toBe(true);
    await openRecordActions();
    await userEvent.click(screen.getByRole('menuitem', { name: /^edit$/i }));
    await screen.findByRole('dialog', { name: /edit contact/i });
    expect(companyReads.options.at(-1)).toBe(true);
  });

  it('#3757: shows a loading hint and a retry while the company name read is pending or failed', async () => {
    companyRefState.isPending = true;
    const { unmount } = renderPage();
    expect(screen.getByText('Loading companies…')).toBeVisible();
    unmount();
    companyRefState.isPending = false;
    companyRefState.isError = true;
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /^retry$/i }));
    expect(companyRefState.refetch).toHaveBeenCalled();
  });

  it('#3757: labels an archived company as archived', () => {
    companyRefState.data = { id: 'co1', name: 'Old Co', type: 'Client', archived_at: '2026-01-01T00:00:00Z' };
    renderPage();
    expect(screen.getByText('Archived', { selector: 'span.text-control' })).toBeVisible();
  });

  it('CW-4b: shows the loading skeleton while the record is pending', () => {
    detailState.data = undefined;
    detailState.isPending = true;
    renderPage();
    expect(screen.getByTestId('contact-loading')).toBeInTheDocument();
  });

  it('CW-4b: shows a calm not-found state when the record is absent', () => {
    detailState.data = null;
    detailState.isPending = false;
    renderPage();
    expect(screen.getByTestId('contact-not-found')).toBeInTheDocument();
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
    const bar = screen.getByRole('button', { name: /back to contacts/i }).parentElement!;
    expect(bar.className).toContain('hidden');
    expect(bar.className).toContain('max-[1100px]:flex');
  });

  it('CW-4b: Back returns to the Contacts list', async () => {
    renderPage();
    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    expect(screen.getByText('Contacts index')).toBeInTheDocument();
  });

  it('CW-4b: renders the activity timeline section (moved off the retired drawer) — empty state when none', () => {
    activitiesState.data = [];
    renderPage();
    expect(screen.getByText(/no activity logged yet/i)).toBeInTheDocument();
  });

  it('CW-4b: renders logged activity in the timeline when present', () => {
    activitiesState.data = [
      { id: 'a1', kind: 'Call', subject: 'Kickoff call', body: 'Discussed scope', occurred_at: '2026-03-15T00:00:00Z' },
    ];
    renderPage();
    const timeline = screen.getByTestId('activity-timeline');
    expect(within(timeline).getByText('Kickoff call')).toBeInTheDocument();
    expect(within(timeline).getByText('Discussed scope')).toBeInTheDocument();
  });

  it('CW-4b: the activity timeline shows a loading skeleton while activities are pending', () => {
    activitiesState.isPending = true;
    activitiesState.data = [];
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });

  it('CW-4b: an activity load error offers Retry', async () => {
    activitiesState.isPending = false;
    activitiesState.isError = true;
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(activitiesState.refetch).toHaveBeenCalled();
  });

  it('opens the activity form from the header and logs it on the selected date', async () => {
    renderPage('Admin');
    expect(screen.queryByLabelText(/subject/i)).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: /log activity/i }));
    const date = '2026-06-14';
    const dateField = screen.getByLabelText(/^date$/i);
    fireEvent.change(dateField, { target: { value: date } });
    await userEvent.selectOptions(screen.getByLabelText(/activity type/i), 'Email');
    const subject = screen.getByLabelText(/subject/i);
    await userEvent.type(subject, 'Followup');
    await userEvent.type(screen.getByLabelText(/^notes$/i), 'Discussed next steps');
    const form = subject.closest('form')!;
    await userEvent.click(within(form).getByRole('button', { name: /log activity/i }));
    const input = mutations.logActivity.mutateAsync.mock.calls[0][0];
    expect(input).toEqual(expect.objectContaining({
      contact_id: 'ct1',
      kind: 'Email',
      subject: 'Followup',
      body: 'Discussed next steps',
      occurred_at: firstInstantOfZonedCalendarDay(date)?.toISOString(),
    }));
    expect(formatDay(input.occurred_at)).toBe(formatDay(date));
    expect(screen.queryByLabelText(/subject/i)).not.toBeInTheDocument();
  });

  it('CW-4b: a manager can open the edit modal from the header and save an update', async () => {
    companiesState.data = [
      { id: 'co1', name: 'Cascade Port Authority', type: 'Client' },
      { id: 'co2', name: 'Keystone Systems', type: 'Client' },
    ];
    renderPage('Admin');
    await openRecordActions();
    await userEvent.click(screen.getByRole('menuitem', { name: /^edit$/i }));
    const dialog = await screen.findByRole('dialog', { name: /edit contact/i });
    const nameField = within(dialog).getByLabelText(/full name/i);
    await userEvent.clear(nameField);
    await userEvent.type(nameField, 'Jane Smith');
    await pickOption(within(dialog).getByRole('combobox', { name: /^company$/i }), /Keystone Systems/);
    const titleField = within(dialog).getByLabelText(/^title$/i);
    await userEvent.clear(titleField);
    await userEvent.type(titleField, 'Account Lead');
    const emailField = within(dialog).getByLabelText(/^email$/i);
    await userEvent.clear(emailField);
    await userEvent.type(emailField, 'jane.smith@example.com');
    const phoneField = within(dialog).getByLabelText(/^phone$/i);
    await userEvent.clear(phoneField);
    await userEvent.type(phoneField, '+1 555 010 1234');
    const notesField = within(dialog).getByLabelText(/^notes$/i);
    await userEvent.clear(notesField);
    await userEvent.type(notesField, 'Updated contact notes');
    await userEvent.click(within(dialog).getByRole('button', { name: /save contact/i }));
    expect(mutations.update.mutateAsync).toHaveBeenCalledWith({
      id: 'ct1',
      input: {
        full_name: 'Jane Smith',
        company_id: 'co2',
        title: 'Account Lead',
        email: 'jane.smith@example.com',
        phone: '+1 555 010 1234',
        notes: 'Updated contact notes',
      },
      opened: expect.objectContaining({ id: 'ct1' }),
    });
  });

  it('retries company options from the edit form after the company directory fails', async () => {
    companiesState.data = [];
    companiesState.isError = true;
    renderPage('Admin');
    await openRecordActions();
    await userEvent.click(screen.getByRole('menuitem', { name: /^edit$/i }));
    const dialog = await screen.findByRole('dialog', { name: /edit contact/i });
    await userEvent.click(within(dialog).getByRole('button', { name: /^retry$/i }));
    expect(companiesState.refetch).toHaveBeenCalled();
  });

  it('keeps mirrored contact details read-only and enhancements editable', async () => {
    setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]);
    renderPage('Admin');
    await openRecordActions();
    await userEvent.click(screen.getByRole('menuitem', { name: /^edit$/i }));
    const dialog = await screen.findByRole('dialog', { name: /edit contact/i });
    for (const label of [/full name/i, /^company/i, /^email/i, /^phone/i]) {
      expect(within(dialog).getByLabelText(label)).toBeDisabled();
    }
    expect(within(dialog).getByLabelText(/^title/i)).toBeEnabled();
    expect(within(dialog).getByLabelText(/^notes/i)).toBeEnabled();
    clearOwnershipCache();
  });

  it('preserves unsaved contact identity edits when ownership changes', async () => {
    renderPage('Admin');
    await openRecordActions();
    await userEvent.click(screen.getByRole('menuitem', { name: /^edit$/i }));
    const dialog = await screen.findByRole('dialog', { name: /edit contact/i });
    const name = within(dialog).getByLabelText(/full name/i);
    await userEvent.clear(name);
    await userEvent.type(name, 'Jane Reyes');
    act(() => setTaskOwnership([{ domain: 'companies', externalTier: 'erpnext' }]));
    expect(within(dialog).getByRole('button', { name: /save contact/i })).toBeDisabled();
  });

  it('CW-4b: a manager can archive from the header (confirm-before-write)', async () => {
    renderPage('Admin');
    await openRecordActions();
    await userEvent.click(screen.getByTestId('contact-archive'));
    const dialog = await screen.findByRole('dialog', { name: 'Archive Jane Doe?' });
    await userEvent.click(within(dialog).getByRole('button', { name: /archive contact/i }));
    expect(mutations.archive.mutateAsync).toHaveBeenCalledWith('ct1');
  });

  it('CW-4b: an Engineer (no contact access) sees the access-denied surface, not the record', () => {
    renderPage('Engineer');
    expect(screen.getByText(/don't have access to contacts/i)).toBeInTheDocument();
    expect(screen.queryByTestId('record-header')).toBeNull();
  });
});

// list-working-set-return (#683, AC-LRC-007): the mobile BackBar honours a validated captured
// Contacts context and falls back to the bare index for a direct/copied link.
describe('ContactDetail — list-return context (AC-LRC-007)', () => {
  it('AC-LRC-007: a record opened from a narrowed Contacts list returns to that SAME filtered URL', async () => {
    renderPageWithReturnContext();
    fireEvent.click(screen.getByTestId('mobile-back-bar').querySelector('button')!);
    expect(screen.getByTestId('Contacts index-probe')).toHaveTextContent(
      'Contacts index?company=22222222-2222-4222-8222-222222222222',
    );
  });

  it('AC-LRC-007: archive-success also returns to the SAME filtered list context, not a bare reset', async () => {
    renderPageWithReturnContext();
    await openRecordActions();
    await userEvent.click(screen.getByTestId('contact-archive'));
    const dialog = await screen.findByRole('dialog', { name: 'Archive Jane Doe?' });
    await userEvent.click(within(dialog).getByRole('button', { name: /archive contact/i }));
    await screen.findByTestId('Contacts index-probe');
    expect(screen.getByTestId('Contacts index-probe')).toHaveTextContent(
      'Contacts index?company=22222222-2222-4222-8222-222222222222',
    );
  });

  it('FR-LRC-004: the Contact→Company related link is a plain Link: it never carries the Contacts return context', async () => {
    renderPageWithReturnContext();
    await userEvent.click(screen.getByRole('link', { name: /Cascade Port Authority/i }));
    // Lands on the company record with NO location.state carrying the Contacts return context.
    const probe = screen.getByTestId('Company record-probe');
    const state = JSON.parse(probe.dataset.state || 'null');
    expect(state?.pmoListReturn?.list).not.toBe('contacts');
  });
});

// C13 (DS contact-record #1): an archived contact's record must not look exactly like an active one.
describe('ContactDetail — C13 known fact shown', () => {
  it('says an archived contact is archived, in place of the categorical pill', () => {
    detailState.data = { ...contact, archived_at: '2026-03-01T00:00:00Z' };
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Archived')).toBeInTheDocument();
    expect(within(header).queryByText('Contact')).not.toBeInTheDocument();
  });
});

// Role-job (owner 2026-11-24): the job — "read where this person stands, then log what just happened" —
// signed in as the Project Manager who keeps the relationship, on the record itself.
describe('JOB-CONTACT-RECORD a Project Manager works the contact record', () => {
  it('reads the last activity and opens the log-activity form ready to record the next one', async () => {
    activitiesState.data = [
      { id: 'a1', kind: 'Call', subject: 'Kickoff call', body: 'Discussed scope', occurred_at: '2026-03-15T00:00:00Z' },
    ];
    renderPage('Project Manager');

    expect(screen.getByText('Kickoff call')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('contact-log-activity'));
    expect(await screen.findByLabelText('Subject')).toBeInTheDocument();
  });
});

it('keeps contact edit in the menu when logging is the primary action', async () => {
  renderPage();
  const header = within(screen.getByTestId('record-header'));
  expect(header.getByTestId('contact-log-activity')).toBeInTheDocument();
  expect(header.queryByTestId('contact-edit')).not.toBeInTheDocument();
  await userEvent.click(header.getByRole('button', { name: /more actions/i }));
  expect(await screen.findByTestId('contact-edit')).toBeVisible();
});

it('offers edit as primary when logging activity is unavailable', () => {
  permissionOverrides.contactActivityCreate = false;
  renderPage('Admin');
  const header = within(screen.getByTestId('record-header'));
  expect(header.getByTestId('contact-edit')).toBeVisible();
  expect(header.queryByTestId('contact-log-activity')).not.toBeInTheDocument();
});

describe('ContactDetail record header', () => {
  it('keeps the company, email and phone as key facts, with a dash where a value is missing', () => {
    detailState.data = { ...contact, email: null, phone: null };
    renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.getByRole('link', { name: 'Cascade Port Authority' })).toBeVisible();
    expect(within(header.getByText('Email').parentElement!).getByText('—')).toBeVisible();
    expect(within(header.getByText('Phone').parentElement!).getByText('—')).toBeVisible();
  });

  it('leaves out the held line because a contact has no holder, and the hidden-figure line because it has no figure to hide', () => {
    renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.queryByTestId('record-holder-line')).toBeNull();
    expect(header.queryByTestId('record-header-hidden-line')).toBeNull();
  });
});

describe('ContactDetail unsaved activity (#2080)', () => {
  const back = () => userEvent.click(screen.getByRole('button', { name: /back to contacts/i, hidden: true }));

  it('asks before Back drops a typed activity; Keep editing keeps it, Discard leaves', async () => {
    renderPage();
    await userEvent.click(screen.getByTestId('contact-log-activity'));
    const notes = screen.getByRole('textbox', { name: 'Notes' });
    await userEvent.type(notes, 'Agreed the date');
    await back();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(notes).toHaveValue('Agreed the date');

    await back();
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByTestId('Contacts index-probe')).toBeInTheDocument();
  });

  it('leaves an untouched activity form without a question', async () => {
    renderPage();
    await userEvent.click(screen.getByTestId('contact-log-activity'));
    await back();
    expect(await screen.findByTestId('Contacts index-probe')).toBeInTheDocument();
  });

  it('leaves without a question after the activity is saved', async () => {
    renderPage();
    await userEvent.click(screen.getByTestId('contact-log-activity'));
    const notes = screen.getByRole('textbox', { name: 'Notes' });
    await userEvent.type(notes, 'Agreed the date');
    await userEvent.click(within(notes.closest('form')!).getByRole('button', { name: 'Log activity' }));
    await vi.waitFor(() => expect(screen.queryByRole('textbox', { name: 'Notes' })).not.toBeInTheDocument());
    await back();
    expect(await screen.findByTestId('Contacts index-probe')).toBeInTheDocument();
  });
});

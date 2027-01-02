import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { Role } from '@/src/auth/AuthContext';

/**
 * #3275 role job — the HR officer opens HR › People.
 *
 * People stopped being a section buried in Administration: it is the first destination of the HR
 * group. The job here is arrival — the officer finds the register on its own page, with the staff
 * views that keep former staff out of the way. Marking a person as left stays with an Admin
 * (`person.archive`), as today's rights say; the Admin journey is covered by AC-PCP-001.
 */
const h = vi.hoisted(() => ({
  role: 'Project Manager' as Role,
  builtInRole: 'hr_officer' as string | null,
  may: (_action: string, _entity: string): boolean => true,
  rows: [] as unknown[],
  profiles: [] as Array<{ id: string; full_name: string; email: string; status: string }>,
  state: 'ok' as 'ok' | 'pending' | 'error',
  listProps: [] as CapturedListProps[],
  descriptor: null as { fields: Array<{ key: string }>; serverRows?: unknown } | null,
  leftOut: undefined as { listed: boolean; count: number } | undefined, leftOutRead: null as boolean | null,
}));

type CapturedListProps = import('@/src/components/templates/ListPage').ListPageProps;
vi.mock('@/src/components/templates/ListPage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/templates/ListPage')>();
  return {
    ...actual,
    ListPage: (props: CapturedListProps) => {
      h.listProps.push(props);
      return React.createElement(actual.ListPage, props);
    },
  };
});

vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => h.may, useBuiltInRoleKey: () => h.builtInRole, CanWrite: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/src/hooks/usePeople', () => ({
  usePeopleLeftOut: (_today: string, enabled: boolean) => { h.leftOutRead = enabled; return { data: enabled ? h.leftOut : undefined }; },
  usePeople: (status: string = 'active') => ({
    data: h.state === 'ok' ? h.rows.filter((r) => status === 'all' || (status === 'former') === Boolean((r as { archived_at: unknown }).archived_at)) : undefined,
    isPending: h.state === 'pending', isError: h.state === 'error', refetch: vi.fn(),
  }),
  usePeopleMutations: () => ({ create: { mutateAsync: vi.fn() }, update: { mutateAsync: vi.fn() }, markLeft: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useOrgProfilesLoader', () => {
  const loadProfiles = async () => h.profiles;
  return { useOrgProfilesLoader: () => loadProfiles };
});
vi.mock('@/pages/admin/PersonDocumentImport', () => ({ PersonDocumentImport: () => null }));
vi.mock('@/pages/admin/MarkLeftDialog', () => ({ MarkLeftDialog: () => null }));
vi.mock('@/src/components/import', () => ({ ImportButton: (p: { descriptor: typeof h.descriptor }) => { h.descriptor = p.descriptor; return null; } }));

import PeoplePage from '@/pages/people/People';
import { ALL_ITEMS } from '@/src/components/shell/Rail';

const person = { id: 'p1', code: 'P-0001', name: 'Budi Santoso', job_title: 'Welder', profile_id: null, archived_at: null };

const renderPage = (url = '/people') => render(
  <MemoryRouter initialEntries={[url]}>
    <ToastProvider><PeoplePage /></ToastProvider>
  </MemoryRouter>,
);

beforeEach(() => {
  h.role = 'Project Manager';
  h.builtInRole = 'hr_officer';
  h.rows = [person];
  h.profiles = [];
  h.state = 'ok';
  h.listProps = [];
  h.leftOut = undefined;
  h.may = () => true;
});

describe('JOB-HR-PEOPLE: the HR officer opens HR › People', () => {
  it('People is the HR group entry, not an Administration section', () => {
    const people = ALL_ITEMS.find((i) => i.to === '/people');
    expect(people?.group).toBe('HR');
    expect(ALL_ITEMS.some((i) => i.to === '/administration/people')).toBe(false);
  });

  it('the register opens on its own page with the staff-status views', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { level: 1, name: 'People' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Staff status' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Budi Santoso' })).toHaveAttribute('href', '/people/p1');
  });

  it('#3278 groups the register by staff status from the toolbar Group control', async () => {
    h.rows = [person, { ...person, id: 'p2', code: 'P-0002', name: 'Ayu Lestari', archived_at: '2026-10-01T00:00:00Z' }];
    renderPage('/people?staff=all');
    await screen.findByRole('link', { name: 'Budi Santoso' });
    expect(within(screen.getByTestId('people-filters')).getByRole('button', { name: /add filter/i })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/group by/i), 'staff');
    // Group headers render as collapsible buttons; a row's status pill is not one, so the header is present.
    expect((await screen.findAllByRole('button', { name: /Former staff/ })).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /^Active/ }).length).toBeGreaterThan(0);
  });

  it('the HR officer who may not archive people gets no Mark as left in the row menu', async () => {
    // `person.archive` is Admin-only today (src/auth/policy.ts; policy.jobRoleRights.test.ts).
    h.may = (action) => action === 'edit';
    renderPage();
    await screen.findByRole('link', { name: 'Budi Santoso' });
    const row = screen.getByRole('row', { name: /Budi Santoso/ });
    const menu = within(row).queryByRole('button', { name: /row actions/i });
    if (menu) {
      await userEvent.click(menu);
      expect(screen.queryByRole('menuitem', { name: 'Mark as left' })).toBeNull();
    }
    expect(screen.queryByRole('menuitem', { name: 'Mark as left' })).toBeNull();
  });

  it('an Admin finds Mark as left in the row menu on the same page', async () => {
    h.role = 'Admin';
    h.may = () => true;
    renderPage();
    const row = await screen.findByRole('row', { name: /Budi Santoso/ });
    await userEvent.click(within(row).getByRole('button', { name: /row actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Mark as left' })).toBeInTheDocument();
  });

  it('#3486 shows the email of a saved nameless app user in the register and reopened form', async () => {
    const email = 'historical.pm@example.test';
    h.role = 'Admin';
    h.rows = [{ ...person, profile_id: 'u1' }];
    h.profiles = [{ id: 'u1', full_name: '', email, status: 'active' }];
    const user = userEvent.setup();
    renderPage();

    const row = await screen.findByRole('row', { name: /Budi Santoso/ });
    await user.click(within(row).getByRole('button', { name: 'Row actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));

    expect(await within(row).findByText(email)).toBeInTheDocument();
    const dialog = within(screen.getByRole('dialog', { name: 'Edit person' }));
    expect(dialog.getByRole('combobox', { name: /App user/ })).toHaveTextContent(email);
  });
});

describe('#3546 list counts wait for the people answer', () => {
  const lastListProps = () => h.listProps[h.listProps.length - 1];

  it('withholds the count, the showing range and the search result count while the read is pending', () => {
    h.state = 'pending';
    renderPage();
    expect(lastListProps()).toMatchObject({ count: undefined, showing: undefined, searchConfig: { resultCount: undefined } });
    expect(screen.queryByText(/Showing 0 of 0/)).toBeNull();
  });

  it('withholds the same figures when the read fails', () => {
    h.state = 'error';
    renderPage();
    expect(lastListProps()).toMatchObject({ count: undefined, showing: undefined, searchConfig: { resultCount: undefined } });
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('reports a successful empty answer as a numeric zero', () => {
    h.rows = [];
    renderPage();
    expect(lastListProps()).toMatchObject({ count: 0, showing: { shown: 0, total: 0 }, searchConfig: { resultCount: 0 } });
  });

  it('reports the loaded total once the read succeeds', () => {
    renderPage();
    expect(lastListProps()).toMatchObject({ count: 1, showing: { shown: 1, total: 1 }, searchConfig: { resultCount: 1 } });
  });
});

describe('the count of people no daily cost counts', () => {
  it('names the count and links to the list', () => {
    h.leftOut = { listed: true, count: 1234 };
    renderPage();
    const line = screen.getByTestId('people-left-out');
    expect(line).toHaveTextContent('1,234 people not counted in daily profit this month');
    expect(within(line).getByRole('link', { name: 'Show the list' })).toHaveAttribute('href', '/daily-profit?panel=leftOut');
  });
  it.each([['nobody is left out', { listed: true, count: 0 }], ['the reader may not open the list', { listed: false, count: 3 }]])('says nothing when %s', (_when, leftOut) => {
    h.leftOut = leftOut;
    renderPage();
    expect(screen.queryByTestId('people-left-out')).toBeNull();
  });
  it('is not read for a role that cannot open the list', () => {
    h.may = (action, entity) => !(entity === 'person' && action === 'archive') && entity !== 'labourCost';
    renderPage();
    expect(h.leftOutRead).toBe(false);
  });
});

describe('the home project columns of the import', () => {
  it.each([
    ['a member of the people team', true, () => { h.may = (action, entity) => entity === 'person'; }],
    ['Finance, who may save labour cost', true, () => { h.role = 'Finance'; h.may = (action, entity) => (entity === 'person' ? action !== 'archive' : entity === 'labourCost'); }],
    ['a Project Manager', false, () => { h.may = (action, entity) => entity === 'person' && action !== 'archive'; }],
  ])('%s: offered is %s', (_who, offered, set) => {
    set();
    renderPage();
    render(<>{h.listProps.at(-1)!.exportImport!.content}</>);
    expect(h.descriptor?.fields.some((f) => f.key === 'homeProject')).toBe(offered);
    expect(Boolean(h.descriptor?.serverRows)).toBe(offered);
  });
});

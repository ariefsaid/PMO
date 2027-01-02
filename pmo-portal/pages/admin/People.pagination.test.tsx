import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { Role } from '@/src/auth/AuthContext';

/**
 * #3257 — the People register is a SERVER-PAGED list. On a large organisation it holds 3,220 people;
 * rendering every row took 53 s on CI and over two minutes on a laptop, so the read-budget walk on
 * /administration/people timed out. The job: an Admin still finds anyone — by paging, or by searching
 * the whole register — and the list says how many people there are.
 */
const person = (i: number) => ({
  id: `p${i}`, code: `P-${String(i).padStart(4, '0')}`, name: `Person ${i}`, job_title: 'Welder',
  profile_id: null, manager_id: null, archived_at: null,
});

const h = vi.hoisted(() => ({
  role: 'Admin' as string,
  calls: [] as Array<{ status: string; page: number; pageSize: number; search: string }>,
  page: { rows: [] as unknown[], total: 0 },
  isPending: false,
  placeholder: false,
  refetch: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  markLeft: vi.fn(),
  locate: vi.fn(),
}));

vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: h.role as Role }) }));
vi.mock('@/src/hooks/usePeople', () => ({
  usePeopleLeftOut: () => ({ data: undefined }),
  usePeoplePage: (input: { status: string; page: number; pageSize: number; search: string }) => {
    h.calls.push(input);
    return { data: h.page, isPlaceholderData: h.placeholder, isPending: h.isPending, isError: false, refetch: h.refetch };
  },
  usePeopleMutations: () => ({
    create: { mutateAsync: h.create }, update: { mutateAsync: h.update },
    markLeft: { mutateAsync: h.markLeft, isPending: false },
  }),
  locatePersonPage: (...args: unknown[]) => h.locate(...args),
}));
// The real loader keeps its identity until the org changes, and the page reloads profiles when it changes:
// a fresh function per render would reload them on every render and starve the debounced URL write.
const loadNoProfiles = () => Promise.resolve([]);
vi.mock('@/src/hooks/useOrgProfilesLoader', () => ({ useOrgProfilesLoader: () => loadNoProfiles }));
// The document import has its own test (PersonDocumentImport.test.tsx); this file is about the register.
vi.mock('./PersonDocumentImport', () => ({ PersonDocumentImport: () => null }));

import People from './People';

const LocationProbe = () => <span data-testid="search">{useLocation().search}</span>;
const renderPage = (url = '/administration/people') => render(
  <MemoryRouter initialEntries={[url]}><ToastProvider><People /><LocationProbe /></ToastProvider></MemoryRouter>,
);

describe('People register paging (#3257)', () => {
  beforeEach(() => {
    h.role = 'Admin';
    h.calls = [];
    h.isPending = false;
    h.placeholder = false;
    h.page = { rows: Array.from({ length: 50 }, (_, i) => person(i + 1)), total: 3220 };
    h.refetch = vi.fn();
    h.locate = vi.fn().mockResolvedValue(1);
    h.create.mockReset().mockResolvedValue(person(3221));
    h.update.mockReset().mockResolvedValue(undefined);
    h.markLeft.mockReset().mockResolvedValue(undefined);
  });

  it('keeps the requested staff page when the previous search had no matches', () => {
    h.page = { rows: [], total: 0 };
    h.placeholder = true;
    renderPage('/administration/people?page=2');
    expect(screen.getByTestId('search')).toHaveTextContent('?page=2');
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.getByLabelText('Search people')).toBeEnabled();
  });

  it('keeps earlier staff visible while withholding their range during a search', () => {
    h.placeholder = true;
    renderPage('/administration/people?q=Lee');
    expect(screen.getByText('Person 1')).toBeInTheDocument();
    expect(screen.queryByText(/^Showing /)).toBeNull();
    expect(screen.getByText('Updating results…')).toBeInTheDocument();
  });

  it('AC-PPL-012 reads ONE page of 50 and says how many people there are', () => {
    renderPage();
    expect(h.calls.at(-1)).toEqual({ status: 'active', page: 1, pageSize: 50, search: '' });
    expect(screen.getByText('Showing 1 to 50 of 3,220')).toBeInTheDocument();
    // Exactly one page is drawn: the register never mounts every person.
    expect(screen.getAllByRole('row').length).toBeLessThanOrEqual(51);
    expect(screen.queryByText('Person 51')).toBeNull();
  });

  it('AC-PPL-012 Next reads the next server page and keeps it in the address', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(h.calls.at(-1)).toMatchObject({ page: 2 });
    expect(screen.getByTestId('search')).toHaveTextContent('?page=2');
  });

  it('AC-PPL-012 Previous is a dead end on the first page', () => {
    renderPage();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  });

  it('AC-PPL-013 a search reads the whole register on the SERVER and returns to page one', async () => {
    const user = userEvent.setup();
    renderPage('/administration/people?page=4');
    await user.type(screen.getByRole('searchbox', { name: 'Search people' }), 'Budi');
    await waitFor(() => expect(h.calls.at(-1)).toMatchObject({ search: 'Budi', page: 1 }));
    await waitFor(() => expect(screen.getByTestId('search')).toHaveTextContent('q=Budi'));
    expect(screen.getByTestId('search')).not.toHaveTextContent('page=4');
  });

  it('AC-PPL-013 a search with no match says so, and never claims the register is empty', async () => {
    h.page = { rows: [], total: 0 };
    renderPage('/administration/people?q=nobody');
    expect(screen.getByText('No people match your search')).toBeInTheDocument();
    expect(screen.queryByText(/No people yet/)).toBeNull();
  });

  it('AC-PPL-012 a page past the last page falls back to the last page', async () => {
    h.page = { rows: [], total: 120 };
    renderPage('/administration/people?page=99');
    await waitFor(() => expect(h.calls.at(-1)).toMatchObject({ page: 3 }));
    expect(screen.getByTestId('search')).toHaveTextContent('?page=3');
  });

  it('AC-PPL-013 the staff view resets to the first page', async () => {
    const user = userEvent.setup();
    renderPage('/administration/people?page=4');
    await user.click(screen.getByRole('button', { name: 'Former staff' }));
    expect(h.calls.at(-1)).toMatchObject({ status: 'former', page: 1 });
    expect(screen.getByTestId('search')).toHaveTextContent('?staff=former');
  });

  it('AC-PPL-013 a just-added person is shown: the register moves to the page that holds them', async () => {
    const user = userEvent.setup();
    h.locate.mockResolvedValue(65);
    renderPage('/administration/people?q=zzz&page=2');
    await user.click(screen.getByRole('button', { name: 'Add person' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(/^Name/), 'New Person');
    await user.click(screen.getByRole('button', { name: 'Save person' }));

    expect(h.locate).toHaveBeenCalledWith({ id: 'p3221', code: 'P-3221', pageSize: 50 });
    await waitFor(() => expect(h.calls.at(-1)).toMatchObject({ status: 'active', page: 65, search: '' }));
    await waitFor(() => expect(screen.getByTestId('search')).toHaveTextContent('?page=65'));
  });

  it('a failed page lookup leaves the register where it was — the person is still saved', async () => {
    const user = userEvent.setup();
    h.locate.mockRejectedValue(new Error('count failed'));
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Add person' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByLabelText(/^Name/), 'New Person');
    await user.click(screen.getByRole('button', { name: 'Save person' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(h.calls.at(-1)).toMatchObject({ page: 1 });
  });
});

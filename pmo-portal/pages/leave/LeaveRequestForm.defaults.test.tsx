import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';

/** fix/walk-people item 5: "request leave or report sick" never starts on someone; with a choice to make, the person is picked. */
const h = vi.hoisted(() => ({ people: [] as Array<{ id: string; name: string; is_self: boolean }>, submit: vi.fn(), pending: false, peopleError: false, typesError: false, retry: vi.fn(), search: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1', id: 'u1', role: 'Project Manager' } }) }));
vi.mock('@/src/hooks/useLeave', () => ({
  useLeaveSettings: () => ({ data: { enabled: true, approver_role: null } }),
  useLeaveTypes: () => ({ data: h.typesError ? undefined : [{ id: 't1', name: 'Type A', archived_at: null }], isError: h.typesError, refetch: h.retry }),
  useLeaveMutations: () => ({ submit: { mutateAsync: h.submit, isPending: false } }),
}));
vi.mock('@/src/lib/db/leaveRequestablePeople', () => ({
  listRequestablePeople: vi.fn(),
  searchRequestablePeople: h.search,
}));
vi.mock('@tanstack/react-query', async (orig) => {
  const m = await orig<typeof import('@tanstack/react-query')>();
  return { ...m, useQuery: () => ({ data: h.peopleError ? undefined : h.people, isPending: h.pending, isError: h.peopleError, refetch: h.retry }) };
});
import { LeaveRequestForm } from './LeaveRequestForm';

const renderForm = () => <ToastProvider><LeaveRequestForm onClose={() => {}} /></ToastProvider>;
const mount = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(renderForm(), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
};

describe('LeaveRequestForm person default', () => {
  it.each(['peopleError', 'typesError'] as const)('retries %s before offering the leave form', async (key) => {
    h.people = [{ id: 'p1', name: 'Own', is_self: true }]; h[key] = true;
    try {
      const view = mount();
      expect(screen.queryByTestId('leave-no-types')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
      expect(h.retry).toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
      h[key] = false;
      view.rerender(renderForm());
      expect(screen.getByLabelText(/^Type/)).toBeInTheDocument();
    } finally { h[key] = false; }
  });
  it('explains the person-record manager route and promises the result', () => {
    h.people = [{ id: 'p9', name: 'Own', is_self: true }];
    mount();
    expect(screen.getByText(/Your person record manager decides/)).toBeInTheDocument();
    expect(screen.getByText(/The person who enters the request cannot decide it/)).toBeInTheDocument();
  });

  beforeEach(() => {
    h.submit.mockReset().mockResolvedValue('r1');
    h.search.mockImplementation(async (query: string, offset: number) => {
      const matching = h.people.filter((person) => person.name.toLowerCase().includes(query.toLowerCase()));
      return { rows: matching.slice(offset, offset + 25), hasMore: matching.length > offset + 25 };
    });
  });

  it('starts with no person chosen when several can be requested for, and will not send until one is', async () => {
    h.people = [{ id: 'p1', name: 'Ayu', is_self: false }, { id: 'p2', name: 'Budi', is_self: true }];
    const user = userEvent.setup();
    mount();
    const person = screen.getByRole('combobox', { name: /^Person/ });
    expect(person).toHaveTextContent('Choose a person');
    await user.selectOptions(screen.getByLabelText(/^Type/), 't1');
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    await pickOption(person, 'Ayu');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(h.submit).toHaveBeenCalledWith(expect.objectContaining({ person_id: 'p1', leave_type_id: 't1' }));
  });

  it('searches the requestable people beyond the first page and submits the chosen person record', async () => {
    h.people = Array.from({ length: 30 }, (_, index) => ({ id: `p-${index}`, name: `Person ${index}`, is_self: false }));
    mount();
    const user = userEvent.setup();
    const person = screen.getByRole('combobox', { name: /^Person/ });
    await user.click(person);
    expect(await screen.findByRole('button', { name: 'Show more people' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Person 29' })).toBeNull();
    await user.type(screen.getByRole('combobox', { name: /^search/i }), 'Person 29');
    await user.click(await screen.findByRole('option', { name: 'Person 29' }));
    expect(person).toHaveTextContent('Person 29');
    await user.selectOptions(screen.getByLabelText(/^Type/), 't1');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(h.submit).toHaveBeenCalledWith(expect.objectContaining({ person_id: 'p-29' }));
  });

  it('a last day before the first day: the press is not stopped by the browser, the message is at the field, focus is there and nothing is sent', async () => {
    h.people = [{ id: 'p-1', name: 'Person 1', is_self: true }];
    h.submit.mockClear();
    mount();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText(/^Type/), 't1');
    const last = screen.getByLabelText(/^Last day/);
    await user.type(last, '2000-01-01');
    const send = screen.getByRole('button', { name: 'Send request' });
    expect(send.closest('form')).toHaveAttribute('novalidate');
    await user.click(send);
    expect(last).toHaveAccessibleDescription(/Choose a date on or after/);
    await waitFor(() => expect(last).toHaveFocus());
    expect(h.submit).not.toHaveBeenCalled();
  });

  it('a login that can file leave for no one says so, instead of a form that cannot be sent', () => {
    h.people = []; h.pending = false;
    mount();
    expect(screen.getByText(/You can file leave only for yourself and the people you manage/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Type/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
  });

  it('says nothing about who can be filed for while the list is still loading', () => {
    h.people = []; h.pending = true;
    mount();
    expect(screen.queryByText(/You can file leave only/)).toBeNull();
    h.pending = false;
  });

  it('#1126 the start date starts on the organisation\'s day, not the browser\'s', async () => {
    const user = userEvent.setup();
    h.people = [{ id: 'p9', name: 'Own', is_self: true }];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T18:00:00Z'));
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    try {
      mount();
      await user.selectOptions(screen.getByLabelText(/^Type/), 't1');
      await user.click(screen.getByRole('button', { name: 'Send request' }));
      expect(h.submit).toHaveBeenCalledWith(expect.objectContaining({ person_id: 'p9', start_date: '2026-12-01', end_date: '2026-12-01' }));
    } finally {
      resetActiveLocale();
      vi.useRealTimers();
    }
  });

  it('a person who can request only for themselves needs no pick', async () => {
    h.people = [{ id: 'p9', name: 'Own', is_self: true }];
    const user = userEvent.setup();
    mount();
    expect(screen.queryByLabelText(/^Person/)).toBeNull();
    await user.selectOptions(screen.getByLabelText(/^Type/), 't1');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(h.submit).toHaveBeenCalledWith(expect.objectContaining({ person_id: 'p9' }));
  });
});

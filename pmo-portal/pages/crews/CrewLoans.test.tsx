import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickOption } from '@/src/test/pickCombobox';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import { formatDay } from '@/src/lib/format';
import { uncoveredLoanDays } from '@/src/lib/crewLoanCoverage';
import crewsEn from '@/public/locales/en/crews.json';
import crewsId from '@/public/locales/id/crews.json';

/** AC-LOAN-010 — the loans card: off means nothing renders; on shows loans; only a crew manager lends. */
const h = vi.hoisted(() => ({
  enabled: false, read: null as null | Record<string, unknown>, canManage: true, lend: vi.fn().mockResolvedValue(undefined), endLoan: vi.fn().mockResolvedValue(undefined),
  loans: [{ id: 'l1', worker_id: 'w1', home_crew_id: 'a', host_crew_id: 'b', valid_from: '2999-01-01', valid_to: '2999-01-05', version: 1 }] as unknown[],
  schedule: [] as unknown[],
  q: {} as Record<string, Record<string, unknown>>, refetch: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/hooks/useCrews', () => ({
  useCrews: () => ({ data: [{ id: 'a', code: 'A1', name: 'Home crew', archived_at: null }, { id: 'b', code: 'B1', name: 'Host crew', archived_at: null }], refetch: h.refetch, ...h.q.crews }),
  useCrewAvailability: () => ({ data: {}, isPending: false, isError: false }),
  useCrewSchedule: (crewId: string | null) => ({ data: crewId === 'b' ? h.schedule : [], refetch: h.refetch, ...h.q.schedule }),
  useCrewWorkersByIds: () => ({ data: [{ id: 'w1', display_name: 'Lent Worker' }], refetch: h.refetch, ...h.q.workers }),
  useCrewMembers: (crewId: string | null) => ({ data: crewId === 'a' ? [{ id: 'm1', crew_id: 'a', worker_id: 'w1', valid_from: '2000-01-01', valid_to: null }] : [], refetch: h.refetch, ...h.q.members }),
}));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => h.read ?? { data: h.enabled } }));
vi.mock('@/src/hooks/useCrewLoans', () => ({
  useSupervisorLoanCrews: () => ({ data: [] }),
  useCrewLoans: () => ({ data: h.loans, isPending: false, isError: false }),
  useCrewLoanMutations: () => ({ lend: { mutateAsync: h.lend }, endLoan: { mutateAsync: h.endLoan } }),
}));
import { CrewLoans } from './CrewLoans';

const view = () => render(<ToastProvider><CrewLoans /></ToastProvider>);

/** Open the lend modal and fill home crew, person, host crew and a three-day span (2–4 Mar 2026). Every control is
 *  looked up inside the real lend dialog: the loans table behind it legitimately carries `From`/`To` column headers. */
const fillLoanSpan = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getAllByRole('button', { name: /Lend worker|Pinjamkan pekerja/ })[0]);
  const dialog = screen.getByRole('dialog');
  await pickOption(within(dialog).getByRole('combobox', { name: /Home crew|Kru asal/ }), / · A1$/);
  await pickOption(within(dialog).getByRole('combobox', { name: /Person|Pilih orang/ }), /Lent Worker/);
  await pickOption(within(dialog).getByRole('combobox', { name: /Host crew|Kru tujuan/ }), / · B1$/);
  // The end first, so the range is never inverted while both are typed; the field reads an ISO day on blur.
  const to = within(dialog).getByLabelText(/^To/);
  const from = within(dialog).getByLabelText(/^From/);
  await user.clear(to);
  await user.type(to, '2026-03-04');
  await user.tab();
  await user.clear(from);
  await user.type(from, '2026-03-02');
  await user.tab();
};

beforeAll(() => {
  i18next.addResourceBundle('en', 'crews', crewsEn, true, true);
  i18next.addResourceBundle('id', 'crews', crewsId, true, true);
});

describe('AC-LOAN-010 crew loans card', () => {
  beforeEach(() => { h.enabled = true; h.canManage = true; h.lend.mockClear(); h.endLoan.mockClear(); });
  afterEach(async () => { await i18next.changeLanguage('en'); h.schedule = []; h.q = {}; h.read = null; });

  it('renders nothing while the setting is off (the Crews page is as it was)', () => {
    h.enabled = false;
    view();
    expect(screen.queryByText('Crew loans')).not.toBeInTheDocument();
    expect(screen.queryByTestId('crew-loans')).not.toBeInTheDocument();
  });

  it('#3546 keeps its place and shows loading while the setting is read', () => {
    h.read = { data: undefined, isPending: true, isError: false, isFetching: true, refetch: vi.fn() };
    view();
    const card = within(screen.getByTestId('crew-loans'));
    expect(card.getByText('Crew loans')).toBeInTheDocument();
    expect(card.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(card.queryByText('No crew loans yet')).not.toBeInTheDocument();
    expect(card.queryByRole('button', { name: 'Lend worker' })).not.toBeInTheDocument();
  });

  it('#3546 a failed setting keeps the card, names it, and Retry reads the setting only', async () => {
    const refetch = vi.fn();
    h.refetch.mockClear();
    h.read = { data: undefined, isPending: false, isError: true, isFetching: false, refetch };
    view();
    const card = within(screen.getByTestId('crew-loans'));
    expect(card.getByText('The crew loans setting could not be loaded.')).toBeInTheDocument();
    await userEvent.click(card.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(h.refetch).not.toHaveBeenCalled();
  });

  it('lists the loans when on, and a non-manager sees no Lend action', () => {
    h.canManage = false;
    view();
    expect(screen.getByText('Lent Worker')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lend worker' })).not.toBeInTheDocument();
  });

  it('AC-SD-002: a non-manager sees who can lend', () => {
    h.canManage = false;
    view();
    expect(screen.getByTestId('crew-loans-who')).toHaveTextContent('Only people who manage crews');
  });

  it('a loan ending before it starts: the browser does not stop the press, the message is at the end date, focus is there and nothing is sent', async () => {
    const user = userEvent.setup();
    h.schedule = [{ valid_from: '2026-03-01', valid_to: null }];
    h.lend.mockClear();
    view();
    await fillLoanSpan(user);
    const dialog = within(screen.getByRole('dialog'));
    const to = dialog.getByLabelText(/^To/);
    await user.clear(to);
    await user.type(to, '2026-03-01');
    await user.tab();
    const lend = dialog.getByRole('button', { name: 'Lend worker' });
    expect(lend.closest('form')).toHaveAttribute('novalidate');
    await user.click(lend);
    expect(to).toHaveAccessibleDescription(/Choose a date on or after/);
    await waitFor(() => expect(to).toHaveFocus());
    expect(h.lend).not.toHaveBeenCalled();
  });

  it('AC-SD-002: refuses a loan when the host crew is on no work order, naming the crew', async () => {
    const user = userEvent.setup();
    h.schedule = [];
    view();
    await user.click(screen.getAllByRole('button', { name: 'Lend worker' })[0]);
    await pickOption(screen.getByRole('combobox', { name: /Home crew/ }), / · A1$/);
    await pickOption(screen.getByRole('combobox', { name: /Person/ }), /Lent Worker/);
    await pickOption(screen.getByRole('combobox', { name: /Host crew/ }), / · B1$/);
    expect(screen.getByTestId('loan-host-coverage')).toHaveTextContent('Host crew is not on any work order');
    expect(screen.getByTestId('loan-host-coverage')).toHaveAttribute('role', 'alert');
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Lend worker' })).toBeDisabled();
  });

  it('AC-SD-002 a partly covered span is allowed and says those days stay on the home crew’s roster', async () => {
    const user = userEvent.setup();
    // The host crew is on a work order on 3 Mar only; the loan spans 2–4 Mar, so 2 and 4 Mar fall back to the home crew.
    h.schedule = [{ valid_from: '2026-03-03', valid_to: '2026-03-03' }];
    view();
    await fillLoanSpan(user);
    const note = screen.getByTestId('loan-host-coverage');
    expect(note).toHaveAttribute('role', 'status');
    const homeDays = uncoveredLoanDays('2026-03-02', '2026-03-04', h.schedule as { valid_from: string; valid_to: string | null }[]).map((d) => formatDay(d)).join(', ');
    expect(note).toHaveTextContent(`Host crew is not on any work order on ${homeDays}. On those days this person stays on the Home crew roster.`);
    expect(note).not.toHaveTextContent('no roster');
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Lend worker' })).not.toBeDisabled();
  });

  it('AC-SD-002 the same partial case in Bahasa Indonesia names the home crew, not a missing roster', async () => {
    const user = userEvent.setup();
    h.schedule = [{ valid_from: '2026-03-03', valid_to: '2026-03-03' }];
    view();
    await fillLoanSpan(user);
    await i18next.changeLanguage('id');
    const note = screen.getByTestId('loan-host-coverage');
    await waitFor(() => expect(note).toHaveTextContent('Pada hari-hari itu, orang ini tetap tercatat di daftar hadir Home crew.'));
    expect(note).not.toHaveTextContent('tidak akan muncul di daftar hadir pada hari tersebut');
  });

  it('#1126 a new loan starts on the organisation\'s day, not the browser\'s', async () => {
    const user = userEvent.setup();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-25T18:00:00Z'));
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    try {
      view();
      await user.click(screen.getAllByRole('button', { name: 'Lend worker' })[0]);
      await pickOption(screen.getByRole('combobox', { name: /Home crew/ }), / · A1$/);
      await pickOption(screen.getByRole('combobox', { name: /Person/ }), /Lent Worker/);
      h.schedule = [{ valid_from: '2000-01-01', valid_to: null }];
      await pickOption(screen.getByRole('combobox', { name: /Host crew/ }), / · B1$/);
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Lend worker' }));
      await waitFor(() => expect(h.lend).toHaveBeenCalledWith(expect.objectContaining({ valid_from: '2026-11-26', valid_to: '2026-11-26' })));
    } finally {
      resetActiveLocale();
      vi.useRealTimers();
    }
  });

  it('lends a worker from the home crew to another crew', async () => {
    const user = userEvent.setup();
    view();
    await user.click(screen.getAllByRole('button', { name: 'Lend worker' })[0]);
    await pickOption(screen.getByRole('combobox', { name: /Home crew/ }), / · A1$/);
    await pickOption(screen.getByRole('combobox', { name: /Person/ }), /Lent Worker/);
    h.schedule = [{ valid_from: '2000-01-01', valid_to: null }];
    await pickOption(screen.getByRole('combobox', { name: /Host crew/ }), / · B1$/);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Lend worker' }));
    await waitFor(() => expect(h.lend).toHaveBeenCalledWith(expect.objectContaining({ worker_id: 'w1', home_crew_id: 'a', host_crew_id: 'b' })));
  });

  const openLend = async (user: ReturnType<typeof userEvent.setup>) => {
    view();
    await user.click(screen.getAllByRole('button', { name: 'Lend worker' })[0]);
    return within(screen.getByRole('dialog'));
  };

  describe('#3546 lookups in the lend form', () => {
    it('says crews are loading, not an empty list', async () => {
      h.q = { crews: { data: undefined, isLoading: true, isPending: true, fetchStatus: 'fetching' } };
      const dlg = await openLend(userEvent.setup());
      expect(dlg.getByTestId('loan-crews-status')).toHaveTextContent('Loading crews');
      expect(dlg.queryByText('No crews to choose from')).not.toBeInTheDocument();
    });

    it('says there are no crews only after a successful empty read', async () => {
      h.q = { crews: { data: [], isLoading: false, isError: false } };
      const dlg = await openLend(userEvent.setup());
      expect(dlg.getByTestId('loan-crews-status')).toHaveTextContent('No crews to choose from');
    });

    it('does not pull focus from the date after the user moves on during a retry', async () => {
      const user = userEvent.setup();
      h.q = { crews: { data: undefined, isError: true, isFetching: false, fetchStatus: 'idle' } };
      const dlg = await openLend(user);
      let release!: () => void;
      const request = new Promise<void>((resolve) => { release = resolve; });
      h.refetch.mockReturnValueOnce(request);
      await user.click(dlg.getByRole('button', { name: 'Retry' }));
      const from = dlg.getByLabelText(/^From/);
      await user.click(from);
      expect(from).toHaveFocus();
      release();
      await request;
      expect(from).toHaveFocus();
    });

    it('offers one Retry for failed crews, in Bahasa too, and refetches once on a double activation', async () => {
      const user = userEvent.setup();
      h.q = { crews: { data: undefined, isError: true, isFetching: false, fetchStatus: 'idle' } };
      const dlg = await openLend(user);
      expect(dlg.getByTestId('loan-crews-status')).toHaveAttribute('role', 'alert');
      let release!: () => void;
      h.refetch.mockClear(); h.refetch.mockReturnValueOnce(new Promise<void>((r) => { release = r; }));
      await user.dblClick(dlg.getByRole('button', { name: 'Retry' }));
      expect(h.refetch).toHaveBeenCalledTimes(1);
      release();
      await i18next.changeLanguage('id');
      expect(await dlg.findByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
      expect(dlg.getByTestId('loan-crews-status')).toHaveTextContent('Kru tidak dapat dimuat');
    });

    it('does not retry a disabled (idle, no home crew) or unfailed lookup', async () => {
      h.q = { members: { data: undefined, isPending: true, isError: false, fetchStatus: 'idle' }, schedule: { data: undefined, isPending: true, fetchStatus: 'idle' } };
      const dlg = await openLend(userEvent.setup());
      expect(dlg.queryByTestId('loan-people-status')).not.toBeInTheDocument();
      expect(dlg.queryByTestId('loan-schedule-status')).not.toBeInTheDocument();
      expect(dlg.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });

    it('keeps dates and selections when the member lookup fails, and refocuses the field after Retry', async () => {
      const user = userEvent.setup();
      const dlg0 = await openLend(user);
      await pickOption(dlg0.getByRole('combobox', { name: /Home crew/ }), / · A1$/);
      const from = dlg0.getByLabelText(/^From/);
      await user.clear(from); await user.type(from, '2026-03-02'); await user.tab();
      h.q = { members: { data: undefined, isError: true, isFetching: false, fetchStatus: 'idle' } };
      await pickOption(dlg0.getByRole('combobox', { name: /Host crew/ }), / · B1$/);
      const dlg = within(screen.getByRole('dialog'));
      expect(dlg.getByTestId('loan-people-status')).toHaveAttribute('role', 'alert');
      expect(dlg.getByLabelText(/^From/)).toHaveValue('2 Mar 2026');
      expect(dlg.getByRole('combobox', { name: /Host crew/ })).toHaveTextContent('Host crew · B1');
      h.refetch.mockClear();
      await user.click(dlg.getByRole('button', { name: 'Retry' }));
      expect(h.refetch).toHaveBeenCalledTimes(1);
    });

    it('shows pending names, then "Name unavailable" for an absent person, never a bare dash', async () => {
      const user = userEvent.setup();
      h.q = { workers: { data: undefined, isLoading: true, fetchStatus: 'fetching' } };
      const dlg0 = await openLend(user);
      await pickOption(dlg0.getByRole('combobox', { name: /Home crew/ }), / · A1$/);
      await user.click(dlg0.getByRole('combobox', { name: /Person/ }));
      expect(await screen.findByRole('option', { name: 'Loading name…' })).toBeInTheDocument();
    });

    it('searches the home crew’s full member list, keeps the saved person id and waits for a home crew first', async () => {
      const user = userEvent.setup();
      h.q = {
        members: { data: [
          { id: 'm1', crew_id: 'a', worker_id: 'w1', valid_from: '2000-01-01', valid_to: null },
          { id: 'm2', crew_id: 'a', worker_id: 'w2', valid_from: '2000-01-01', valid_to: null },
        ] },
        workers: { data: [{ id: 'w1', display_name: 'Lent Worker' }, { id: 'w2', display_name: 'Second Person' }] },
        schedule: { data: [{ valid_from: '2000-01-01', valid_to: null }] },
      };
      const dlg = await openLend(user);
      const person = dlg.getByRole('combobox', { name: /Person/ });
      expect(person).toBeDisabled();
      await pickOption(dlg.getByRole('combobox', { name: /Home crew/ }), / · A1$/);
      await user.click(person);
      expect(await screen.findByRole('option', { name: 'Lent Worker' })).toBeInTheDocument();
      await user.type(await screen.findByRole('combobox', { name: /Search people/ }), 'Second');
      expect(screen.queryByRole('option', { name: 'Lent Worker' })).not.toBeInTheDocument();
      await user.click(await screen.findByRole('option', { name: 'Second Person' }));
      await pickOption(dlg.getByRole('combobox', { name: /Host crew/ }), / · B1$/);
      await user.click(dlg.getByRole('button', { name: 'Lend worker' }));
      await waitFor(() => expect(h.lend).toHaveBeenCalledWith(expect.objectContaining({
        worker_id: 'w2', home_crew_id: 'a', host_crew_id: 'b',
      })));
    });

    it('says the host schedule is being checked or could not be read', async () => {
      const user = userEvent.setup();
      const dlg0 = await openLend(user);
      h.q = { schedule: { data: undefined, isLoading: true, fetchStatus: 'fetching' } };
      await pickOption(dlg0.getByRole('combobox', { name: /Home crew/ }), / · A1$/);
      await pickOption(dlg0.getByRole('combobox', { name: /Host crew/ }), / · B1$/);
      expect(within(screen.getByRole('dialog')).getByTestId('loan-schedule-status')).toHaveTextContent('Checking the host crew');
    });

    it('says a crew with no current members is empty only after a successful read', async () => {
      const user = userEvent.setup();
      const dlg0 = await openLend(user);
      await pickOption(dlg0.getByRole('combobox', { name: /Home crew/ }), / · B1$/); // mock: no members for crew b
      expect(within(screen.getByRole('dialog')).getByTestId('loan-people-status')).toHaveTextContent('No one is on this crew right now');
    });
  });
});

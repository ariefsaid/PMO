import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setActiveLocale, resetActiveLocale } from '@/src/lib/locale/activeLocale';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  crews: [{ id: 'c1', code: 'C1', name: 'Crew one', field_controller_id: 'u1' }] as unknown[],
  report: vi.fn().mockResolvedValue('r1'), close: vi.fn().mockResolvedValue(undefined), correct: vi.fn().mockResolvedValue(undefined),
  allow: { report: true, manage: true, close: true, configure: false } as Record<string, boolean>,
  lines: [] as unknown[], reports: [] as unknown[], kit: [] as unknown[],
  applyKit: vi.fn().mockResolvedValue(2), addKitItem: vi.fn().mockResolvedValue(undefined),
  settings: {} as Record<string, unknown>,
  users: {} as Record<string, unknown>, saveSettings: vi.fn(), retrySettings: vi.fn(), mayManage: false, addLine: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string) => h.allow[action] === true }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => h.users }));
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => h.users }));
vi.mock('@/src/hooks/useCrews', () => ({
  useCrews: () => ({ data: h.crews, isPending: false, isError: false }),
  useCrewAvailability: () => ({ data: {}, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useCrewTools', () => ({
  useToolLines: () => ({ data: h.lines, isPending: false, isError: false }),
  useOpenToolReports: () => ({ data: h.reports, isPending: false, isError: false }),
  useToolSettings: () => h.settings,
  useToolMayManage: () => h.mayManage,
  useToolKit: () => ({ data: h.kit, isPending: false, isError: false, refetch: vi.fn() }),
  useToolMutations: () => ({
    report: { mutateAsync: h.report, isPending: false }, close: { mutateAsync: h.close, isPending: false },
    correct: { mutateAsync: h.correct, isPending: false }, addLine: { mutateAsync: h.addLine, isPending: false },
    updateLine: { mutateAsync: vi.fn(), isPending: false }, setSettings: { mutateAsync: h.saveSettings, isPending: false },
    applyKit: { mutateAsync: h.applyKit, isPending: false }, addKitItem: { mutateAsync: h.addKitItem, isPending: false },
    archiveKitItem: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
import { CrewTools } from './CrewTools';

const hammer = { id: 'l1', crew_id: 'c1', name: 'Hammer', code: null, serial: null, held_qty: 6, note: null, archived_at: null,
  damaged_qty: 1, lost_qty: 2, usable_qty: 3 };

describe('crew tools screen', () => {
  it('cannot overwrite settings after a failed read and can save after retry succeeds', async () => {
    h.allow.configure = true;
    h.settings = { isError: true, isSuccess: false, refetch: h.retrySettings };
    const view = render(<ToastProvider><CrewTools /></ToastProvider>);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.retrySettings).toHaveBeenCalled();
    expect(h.saveSettings).not.toHaveBeenCalled();
    h.settings = { isError: false, isSuccess: true, data: { coordinator_id: 'u1', task_due_days: 7 } };
    view.rerender(<ToastProvider><CrewTools /></ToastProvider>);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saveSettings).toHaveBeenCalledWith({ coordinatorId: 'u1', dueDays: 7 }));
  });
  beforeEach(() => {
    h.users = { data: [{ id: 'u1', full_name: 'Field user', email: null, status: 'active' }], isPending: false, isError: false, refetch: vi.fn() };
    h.report.mockClear(); h.close.mockClear(); h.correct.mockClear();
    h.allow = { report: true, manage: true, close: true, configure: false };
    h.lines = [hammer]; h.reports = []; h.kit = [];
  });
  it('AC-CTR-004 shows held, damaged, lost and usable quantities of each line', () => {
    render(<ToastProvider><CrewTools /></ToastProvider>);
    const row = screen.getByRole('row', { name: /Hammer/ });
    expect(row).toHaveTextContent('Hammer');
    expect(row).toHaveTextContent(/6\s*1\s*2\s*3/);
  });
  it('AC-CTR-006 a damaged report cannot be sent without a photo, a lost one can', async () => {
    const user = userEvent.setup();
    render(<ToastProvider><CrewTools /></ToastProvider>);
    await user.click(screen.getByRole('button', { name: 'Report a problem' }));
    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('What happened'), 'lost');
    expect(screen.getByRole('button', { name: 'Send report' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(h.report).toHaveBeenCalledWith(expect.objectContaining({ lineId: 'l1', kind: 'lost', qty: 1, photos: [] })));
  });
  it('AC-CTR-001 a quantity above the usable count disables the send and names the usable count', async () => {
    const user = userEvent.setup();
    render(<ToastProvider><CrewTools /></ToastProvider>);
    await user.click(screen.getByRole('button', { name: 'Report a problem' }));
    await user.selectOptions(screen.getByLabelText('What happened'), 'lost');
    const qty = screen.getByRole('textbox', { name: /Quantity/ });
    await user.clear(qty);
    await user.type(qty, '4');
    expect(screen.getByText('Only 3 usable. Report that many or fewer.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
  });
  it('FR-CTR-016 a user who may not report sees no report button', () => {
    h.allow.report = false;
    render(<ToastProvider><CrewTools /></ToastProvider>);
    expect(screen.queryByRole('button', { name: 'Report a problem' })).not.toBeInTheDocument();
  });
  it('FR-CTR-014 the assignee closes an open report with a resolution; a lost tool cannot be repaired', async () => {
    const user = userEvent.setup();
    h.reports = [{ id: 'r1', line_id: 'l1', line_name: 'Hammer', crew_id: 'c1', kind: 'lost', qty: 2, note: null, status: 'open', resolution: null,
      task_id: 't1', assignee_id: 'u1', reported_by: 'u1', reported_on: '2026-11-18', due_on: '2026-11-19' }];
    render(<ToastProvider><CrewTools /></ToastProvider>);
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('option', { name: 'Repaired' })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('How was it resolved'), 'written_off');
    await user.click(screen.getByRole('button', { name: 'Close report' }));
    await waitFor(() => expect(h.close).toHaveBeenCalledWith({ reportId: 'r1', resolution: 'written_off' }));
  });
  it('FR-CTR-010 a correction needs a reason', async () => {
    const user = userEvent.setup();
    h.reports = [{ id: 'r1', line_id: 'l1', line_name: 'Hammer', crew_id: 'c1', kind: 'damaged', qty: 2, note: null, status: 'open', resolution: null,
      task_id: 't1', assignee_id: 'u9', reported_by: 'u1', reported_on: '2026-11-18', due_on: '2099-01-01' }];
    h.allow.close = false;
    render(<ToastProvider><CrewTools /></ToastProvider>);
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Correct' }));
    expect(screen.getByRole('button', { name: 'Save correction' })).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: /Reason/ }), 'miscounted');
    await user.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(h.correct).toHaveBeenCalledWith({ reportId: 'r1', kind: 'damaged', qty: 2, reason: 'miscounted' }));
  });
  it('reopening the report sheet for the same tool reuses the report ID until sent', async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(crypto, 'randomUUID');
    render(<ToastProvider><CrewTools /></ToastProvider>);
    await user.click(screen.getByRole('button', { name: 'Report a problem' }));
    const uuidCountAfterFirstOpen = spy.mock.calls.length;
    expect(uuidCountAfterFirstOpen).toBeGreaterThan(0);
    const firstUuid = spy.mock.results[uuidCountAfterFirstOpen - 1].value;

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Report a problem' }));
    expect(spy.mock.calls.length).toBe(uuidCountAfterFirstOpen);

    await user.selectOptions(screen.getByLabelText('What happened'), 'lost');
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(h.report).toHaveBeenCalledWith(expect.objectContaining({ reportId: firstUuid })));

    await user.click(screen.getByRole('button', { name: 'Report a problem' }));
    expect(spy.mock.calls.length).toBe(uuidCountAfterFirstOpen + 1);
    spy.mockRestore();
  });
  it('#3101 an open report shows its replacement task and the task status', () => {
    h.reports = [{ id: 'r1', line_id: 'l1', line_name: 'Hammer', crew_id: 'c1', kind: 'lost', qty: 1, note: null, status: 'open', resolution: null,
      task_id: 't1', assignee_id: 'u9', task_name: 'Replace: Hammer x1 (Crew one)', task_status: 'In Progress', reported_by: 'u1', reported_on: '2026-12-01', due_on: '2026-12-04' }];
    render(<ToastProvider><CrewTools /></ToastProvider>);
    const row = screen.getByRole('row', { name: /Hammer x1/ });
    expect(row).toHaveTextContent('Replace: Hammer x1 (Crew one)');
    expect(row).toHaveTextContent('In progress');
  });
  describe('#3857 whose crew, and the next step on each open report', () => {
    const report = { id: 'r1', line_id: 'l1', line_name: 'Hammer', crew_id: 'c1', kind: 'lost', qty: 1, note: null, status: 'open', resolution: null,
      task_id: 't1', assignee_id: 'u2', task_name: 'Replace hammer', task_status: 'To Do', reported_by: 'u1', reported_on: '2026-12-01', due_on: '2026-12-04' };
    const own = h.crews;
    const show = () => render(<ToastProvider><CrewTools /></ToastProvider>);
    beforeEach(() => {
      h.allow = { report: true, manage: false, close: false, configure: false };
      h.users = { data: [{ id: 'u2', full_name: 'Dewi Hartono', email: null, status: 'active' }], isPending: false, isError: false, refetch: vi.fn() };
    });
    afterEach(() => { h.crews = own; });
    it('opens on the person\'s own crew and marks it', () => {
      h.crews = [{ id: 'c0', code: 'C0', name: 'Alpha Crew', field_controller_id: null }, ...own];
      show();
      expect(screen.getByRole('combobox', { name: 'Crew' })).toHaveTextContent('Crew one · C1');
      expect(screen.getByText('Your crew')).toBeInTheDocument();
      expect(screen.queryByText(/No crew is yours yet/)).toBeNull();
    });
    it('says which crew it shows when no crew is the person\'s own', () => {
      h.crews = [{ id: 'c0', code: 'C0', name: 'Alpha Crew', field_controller_id: null }];
      show();
      expect(screen.getByText('No crew is yours yet. Showing Alpha Crew.')).toBeInTheDocument();
      expect(screen.queryByText('Your crew')).toBeNull();
    });
    it('puts the open reports, with their number, above the tools', () => {
      h.reports = [report];
      show();
      const reports = screen.getByRole('heading', { name: /^Open reports/ });
      expect(reports).toHaveTextContent('1');
      expect(reports.compareDocumentPosition(screen.getByRole('heading', { name: 'Tools of Crew one' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    const step = (over: object) => { h.reports = [{ ...report, ...over }]; show(); return within(screen.getByRole('row', { name: /Hammer x1/ })).getAllByRole('cell').at(-1)!; };
    it.each([
      ['who has the task', {}, 'With Dewi Hartono'],
      ['that no task was made', { task_id: null, task_name: null, task_status: null, assignee_id: null }, 'No task was made. Ask a Project Manager.'],
      ['that nobody has the task', { assignee_id: null }, 'Nobody has this task yet. Ask a Project Manager.'],
      ['that the task is hidden from the reader, not missing', { task_name: null, task_status: null, assignee_id: null }, 'You cannot see this task. Ask a Project Manager.'],
      ['that someone has it when the name is not readable', { assignee_id: 'gone' }, 'Someone has this task'],
    ])('the Actions cell says %s', (_what, over, text) => { expect(step(over)).toHaveTextContent(text); });
    it('keeps Close and Correct beside the next step for those who hold the right', () => {
      h.allow.close = true; h.allow.manage = true;
      const cell = step({});
      expect(cell).toHaveTextContent('With Dewi Hartono');
      expect(within(cell).getByRole('button', { name: 'Close' })).toBeInTheDocument();
      expect(within(cell).getByRole('button', { name: 'Correct' })).toBeInTheDocument();
    });
    it('on a phone, each report and tool is a card with its next step', () => {
      const real = window.matchMedia;
      window.matchMedia = ((query: string) => ({ ...real?.(query), matches: /max-width/.test(query), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })) as never;
      try {
        h.reports = [report];
        show();
        const card = screen.getByText('Hammer x1').closest('li')!;
        for (const text of ['Lost', 'Replace hammer', 'To do', 'Overdue', 'With Dewi Hartono']) expect(card).toHaveTextContent(text);
        expect(within(card).getByRole('button', { name: 'Photos' })).toBeInTheDocument();
        const tool = screen.getByText('3 usable of 6').closest('li')!;
        expect(within(tool).getByRole('button', { name: 'Report a problem' })).toHaveClass('max-sm:min-h-11');
      } finally { window.matchMedia = real; }
    });
  });
  describe('tool count is read in the viewer convention', () => {
    const big = { ...hammer, held_qty: 5000, damaged_qty: 0, lost_qty: 0, usable_qty: 5000 };
    const cases: [string, string, number | null][] = [
      ['id', '1,5', null], ['id', '1.5', null], ['id', '1.250', 1250], ['id', '1.000', 1000], ['id', '7', 7], ['id', '', null], ['id', 'abc', null],
      ['en', '1,5', null], ['en', '1.5', null], ['en', '1.250', null], ['en', '1.000', 1], ['en', '7', 7], ['en', '', null], ['en', 'abc', null],
    ];
    it.each(cases)('%s: report count "%s" sends %s', async (loc, typed, sent) => {
      if (loc === 'id') setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
      h.lines = [big]; h.report.mockClear();
      try {
        const user = userEvent.setup();
        render(<ToastProvider><CrewTools /></ToastProvider>);
        await user.click(screen.getByRole('button', { name: 'Report a problem' }));
        await user.selectOptions(screen.getByLabelText('What happened'), 'lost');
        const qty = screen.getByRole('textbox', { name: /Quantity/ });
        await user.clear(qty);
        if (typed) await user.type(qty, typed);
        expect(qty).toHaveValue(typed);
        const send = screen.getByRole('button', { name: 'Send report' });
        if (sent === null) { expect(send).toBeDisabled(); expect(h.report).not.toHaveBeenCalled(); return; }
        await user.click(send);
        await waitFor(() => expect(h.report).toHaveBeenCalledWith(expect.objectContaining({ qty: sent })));
      } finally { resetActiveLocale(); h.lines = []; }
    });
  });
  describe('held count is read in the viewer convention', () => {
    const cases: [string, string, number | null][] = [
      ['id', '1.000', 1000], ['id', '1,5', null], ['id', '1.5', null], ['id', '1.250', 1250], ['id', 'abc', null],
      ['en', '1.000', 1], ['en', '1,5', null], ['en', '1.5', null], ['en', '1.250', null], ['en', 'abc', null],
    ];
    it.each(cases)('%s: held "%s" sends %s', async (loc, typed, sent) => {
      if (loc === 'id') setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
      h.lines = []; h.addLine.mockClear();
      try {
        const user = userEvent.setup();
        render(<ToastProvider><CrewTools /></ToastProvider>);
        await user.click(screen.getAllByRole('button', { name: 'Add tool' })[0]);
        await user.type(screen.getByRole('textbox', { name: /^Tool/ }), 'Saw');
        const held = screen.getByRole('textbox', { name: /Held/ });
        await user.clear(held);
        await user.type(held, typed);
        expect(held).toHaveValue(typed);
        await user.click(screen.getByRole('button', { name: 'Add tool', hidden: false }).closest('form')?.querySelector('button[type="submit"]') ?? screen.getAllByRole('button', { name: 'Add tool' }).at(-1)!);
        if (sent === null) { expect(h.addLine).not.toHaveBeenCalled(); return; }
        await waitFor(() => expect(h.addLine).toHaveBeenCalledWith(expect.objectContaining({ held_qty: sent })));
      } finally { resetActiveLocale(); }
    });
  });
  it('#3101 a crew manager adds the standard kit to the crew and is told how many tools were added', async () => {
    h.kit = [{ id: 'k1', name: 'Level', code: null, qty: 2 }];
    render(<ToastProvider><CrewTools /></ToastProvider>);
    await userEvent.click(screen.getByRole('button', { name: 'Add standard kit' }));
    await waitFor(() => expect(h.applyKit).toHaveBeenCalledWith('c1'));
    expect((await screen.findAllByText('2 tools added from the kit')).length).toBeGreaterThan(0);
  });
  it('#3101 the kit list is edited only by who may configure', async () => {
    h.allow.configure = true;
    h.settings = { isError: false, isSuccess: true, data: { coordinator_id: null, task_due_days: 3 } };
    render(<ToastProvider><CrewTools /></ToastProvider>);
    await userEvent.type(screen.getByRole('textbox', { name: 'Tool' }), 'Level');
    await userEvent.click(screen.getByRole('button', { name: 'Add to kit' }));
    await waitFor(() => expect(h.addKitItem).toHaveBeenCalledWith({ name: 'Level', code: null, qty: 1 }));
  });
  it.each(['0', '1.5', 'abc'])('a tool count typed as "%s" keeps Add tool enabled, says so at the field, moves focus there and sends nothing', async (typed) => {
    h.mayManage = true; h.allow.manage = true;
    try {
      h.addLine.mockClear();
      render(<ToastProvider><CrewTools /></ToastProvider>);
      await userEvent.click(screen.getAllByRole('button', { name: 'Add tool' })[0]);
      const dialog = screen.getByRole('dialog');
      await userEvent.type(within(dialog).getByRole('textbox', { name: 'Tool' }), 'Level');
      const held = within(dialog).getByLabelText(/^Held/);
      await userEvent.clear(held);
      await userEvent.type(held, typed);
      const add = within(dialog).getByRole('button', { name: 'Add tool' });
      expect(add).toBeEnabled();
      await userEvent.click(add);
      expect(held).toHaveAccessibleDescription(/whole number, 1 or more/);
      await waitFor(() => expect(held).toHaveFocus());
      expect(h.addLine).not.toHaveBeenCalled();
    } finally { h.mayManage = false; }
  });
  it('#3101 the Add standard kit button stays off while the organisation has no kit', () => {
    render(<ToastProvider><CrewTools /></ToastProvider>);
    expect(screen.getByRole('button', { name: 'Add standard kit' })).toBeDisabled();
  });

  describe('coordinator settings read states', () => {
    const ok = (d: Record<string, unknown>) => ({ isPending: false, isError: false, isSuccess: true, data: d, refetch: vi.fn() });
    beforeEach(() => { h.allow.configure = true; h.saveSettings.mockClear(); });
    it('a pending settings read shows no default days and no unassigned person', () => {
      h.settings = { isPending: true, isError: false, isSuccess: false, refetch: vi.fn() };
      render(<ToastProvider><CrewTools /></ToastProvider>);
      expect(screen.getByRole('textbox', { name: 'Due in days' })).toHaveValue('');
      expect(screen.queryByRole('option', { name: 'No coordinator' })).not.toBeInTheDocument();
      expect(screen.queryByText(/None: Admin and Project Manager/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });
    it('a failed settings read shows no default, retries only settings, and keeps typed days', async () => {
      const refetch = vi.fn(); const usersRefetch = vi.fn();
      h.users = { ...(h.users as object), refetch: usersRefetch };
      h.settings = { isPending: false, isError: true, isSuccess: false, refetch };
      render(<ToastProvider><CrewTools /></ToastProvider>);
      expect(screen.getByRole('textbox', { name: 'Due in days' })).toHaveValue('');
      expect(screen.queryByRole('option', { name: 'No coordinator' })).not.toBeInTheDocument();
      await userEvent.type(screen.getByRole('textbox', { name: 'Due in days' }), '9');
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(refetch).toHaveBeenCalledTimes(1); expect(usersRefetch).not.toHaveBeenCalled();
      expect(screen.getByRole('textbox', { name: 'Due in days' })).toHaveValue('9');
    });
    it('keeps the typed days and chosen person when the read then succeeds', async () => {
      h.settings = { isPending: true, isError: false, isSuccess: false, refetch: vi.fn() };
      const view = render(<ToastProvider><CrewTools /></ToastProvider>);
      await userEvent.type(screen.getByRole('textbox', { name: 'Due in days' }), '9');
      h.settings = ok({ coordinator_id: null, task_due_days: 5 });
      view.rerender(<ToastProvider><CrewTools /></ToastProvider>);
      expect(screen.getByRole('textbox', { name: 'Due in days' })).toHaveValue('9');
    });
    it('retains the original default once a successful read returns it', () => {
      h.settings = ok({ coordinator_id: null, task_due_days: 5 });
      render(<ToastProvider><CrewTools /></ToastProvider>);
      expect(screen.getByRole('textbox', { name: 'Due in days' })).toHaveValue('5');
    });
    it('a saved coordinator whose name is still loading is neither unassigned nor a raw id', () => {
      h.settings = ok({ coordinator_id: 'u-saved', task_due_days: 3 });
      h.users = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
      render(<ToastProvider><CrewTools /></ToastProvider>);
      const select = screen.getByRole('combobox', { name: 'Gets the replacement task' });
      expect(select).toHaveTextContent('Loading name…');
      expect(select).not.toHaveTextContent('u-saved');
      expect(screen.queryByText(/None: Admin and Project Manager/)).not.toBeInTheDocument();
    });
    it('a failed people read keeps the saved person, retries only people and keeps focus', async () => {
      const usersRefetch = vi.fn(); const refetch = vi.fn();
      h.settings = { ...ok({ coordinator_id: 'u-saved', task_due_days: 3 }), refetch };
      h.users = { data: undefined, isPending: false, isError: true, refetch: usersRefetch };
      render(<ToastProvider><CrewTools /></ToastProvider>);
      const select = screen.getByRole('combobox', { name: 'Gets the replacement task' });
      expect(select).toHaveTextContent('Name unavailable');
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(usersRefetch).toHaveBeenCalledTimes(1); expect(refetch).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(h.saveSettings).toHaveBeenCalledWith({ coordinatorId: 'u-saved', dueDays: 3 }));
    });
    it('keeps focus on a pending retry and respects a move to the due days field', async () => {
      const refetch = vi.fn();
      h.settings = ok({ coordinator_id: 'u1', task_due_days: 3 });
      h.users = { data: undefined, isError: true, refetch };
      const view = render(<ToastProvider><CrewTools /></ToastProvider>);
      const retry = screen.getByRole('button', { name: 'Retry' });
      await userEvent.click(retry);
      h.users = { data: undefined, isPending: true, isFetched: true, isFetching: true, refetch };
      view.rerender(<ToastProvider><CrewTools /></ToastProvider>);
      expect(retry).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(refetch).toHaveBeenCalledTimes(1);
      const days = screen.getByLabelText('Due in days');
      days.focus();
      h.users = { data: [], isSuccess: true, refetch };
      view.rerender(<ToastProvider><CrewTools /></ToastProvider>);
      expect(days).toHaveFocus();
    });
    it('a saved person who is inactive is named as inactive, not unassigned', () => {
      h.settings = ok({ coordinator_id: 'u2', task_due_days: 3 });
      h.users = { data: [{ id: 'u2', full_name: 'Gone Person', email: null, status: 'disabled' }], isPending: false, isError: false, refetch: vi.fn() };
      render(<ToastProvider><CrewTools /></ToastProvider>);
      const select = screen.getByRole('combobox', { name: 'Gets the replacement task' });
      expect(select).toHaveTextContent('Gone Person (inactive)');
    });
    it('a saved person missing from a successful list shows as not found, not unassigned', () => {
      h.settings = ok({ coordinator_id: 'u-x', task_due_days: 3 });
      render(<ToastProvider><CrewTools /></ToastProvider>);
      const select = screen.getByRole('combobox', { name: 'Gets the replacement task' });
      expect(select).toHaveTextContent('Person not found');
    });
    it('a genuinely empty coordinator shows No coordinator and its help', () => {
      h.settings = ok({ coordinator_id: null, task_due_days: 3 });
      render(<ToastProvider><CrewTools /></ToastProvider>);
      expect(screen.getByRole('combobox', { name: 'Gets the replacement task' })).toHaveTextContent('No coordinator');
      expect(screen.getByText(/None: Admin and Project Manager/)).toBeInTheDocument();
    });
  });
});

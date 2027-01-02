import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { HomeProjectRow } from '@/src/lib/dailyProfit/contract';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';

/** REQ-07, REQ-08: the home project on the person record and on the machine record. Both records follow the same rules. */
const h = vi.hoisted(() => ({
  q: {} as Record<string, unknown>, save: vi.fn(), cancel: vi.fn(), realRole: 'Admin', effectiveRole: 'Admin', jobRole: null as string | null, narrow: false,
}));
vi.mock('@/src/hooks/useHomeProjects', () => ({
  useHomeProjects: () => h.q,
  useHomeProjectMutations: () => ({ save: { mutateAsync: h.save, isPending: false }, cancel: { mutateAsync: h.cancel, isPending: false } }),
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-10-14' }));
vi.mock('@/src/hooks/useIsNarrow', async (original) => ({ ...(await original<object>()), useIsNarrow: () => h.narrow }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.effectiveRole }) }));
vi.mock('@/src/auth/AuthContext', async () => {
  const { createContext } = await import('react');
  return { AuthContext: createContext({ get currentUser() { return { id: 'me', org_id: 'o1', built_in_role: h.jobRole }; } }) };
});
vi.mock('@/src/components/projects/ProjectSearchField', () => ({
  ProjectSearchField: ({ label, disabled, onChange }: { label: string; disabled?: boolean; onChange: (id: string, p: unknown) => void }) => (
    <button type="button" disabled={disabled} onClick={() => onChange('p2', { id: 'p2', name: 'East Plant' })}>{label}</button>),
}));

import { HomeProjectSection as PersonSection } from '@/pages/people/HomeProjectSection';
import { HomeProjectSection as MachineSection } from './HomeProjectSection';

const row = (over: Partial<HomeProjectRow>): HomeProjectRow => ({ id: 'h1', projectId: 'p1', projectName: 'South Warehouse', startsOn: '2026-07-01', changedBy: 'Sinta Rahayu', changedAt: '2026-06-28T03:00:00Z', ...over });
const answer = (rows: HomeProjectRow[]) => { h.q = { data: rows, isPending: false, isError: false, refetch: vi.fn() }; };
const subject = { id: 's1', name: 'Sulastri', code: 'K-0131' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-14T05:00:00Z'));
  Object.assign(h, { realRole: 'Admin', effectiveRole: 'Admin', jobRole: null, narrow: false });
  h.save.mockReset().mockResolvedValue(undefined); h.cancel.mockReset().mockResolvedValue(undefined);
  answer([row({}), row({ id: 'h0', projectName: 'East Plant', startsOn: '2026-01-01' })]);
});
afterEach(() => vi.useRealTimers());

const sections = [
  { record: 'person', draw: () => render(<ToastProvider><PersonSection person={subject} /></ToastProvider>) },
  { record: 'machine', draw: () => render(<ToastProvider><MachineSection asset={subject} /></ToastProvider>) },
];

describe.each(sections)('home project of a $record', ({ record, draw }) => {
  const section = () => screen.getByRole('region', { name: 'Home project' });
  const openMove = async (date: string) => {
    await userEvent.click(within(section()).getByRole('button', { name: 'Move' }));
    const dialog = screen.getByRole('dialog', { name: 'Move home project' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'New home project' }));
    const field = within(dialog).getByLabelText(/Starts on/);
    await userEvent.type(field, date);
    await userEvent.tab();
    return dialog;
  };

  it('shows the current project, its start, who pays, and the history with who changed it and when', () => {
    draw();
    expect(section()).toHaveTextContent('Since 1 Jul');
    expect(section()).toHaveTextContent(`the monthly cost of this ${record} is charged to this project`);
    const earlier = within(section()).getByRole('row', { name: /East Plant/ });
    expect(earlier).toHaveTextContent('1 Jan');
    expect(earlier).toHaveTextContent('30 Jun');
    expect(earlier).toHaveTextContent('Sinta Rahayu, 28 Jun');
    expect(within(section()).getByRole('row', { name: /South Warehouse/ })).toHaveTextContent('Now');
  });

  it('a move in the future names what stays, saves at once and closes', async () => {
    draw();
    const dialog = await openMove('1 Nov 2026');
    expect(dialog).toHaveTextContent('Days before 1 Nov stay charged to South Warehouse');
    expect(dialog).not.toHaveTextContent('Days already calculated change');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save move' }));
    expect(h.save).toHaveBeenCalledWith({ projectId: 'p2', startsOn: '2026-11-01' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a move in the past says which days are calculated again', async () => {
    draw();
    const dialog = await openMove('12 Oct 2026');
    expect(within(dialog).getByText('Days already calculated change')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('The profit of working days since 12 Oct is calculated again and noted.');
  });

  it('a start that is not after the current start is refused at the field, and the first allowed date is one tap', async () => {
    draw();
    const dialog = await openMove('1 Jul 2026');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The current home project started 1 Jul. Earliest 2 Jul.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save move' }));
    expect(h.save).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use 2 Jul' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save move' }));
    expect(h.save).toHaveBeenCalledWith({ projectId: 'p2', startsOn: '2026-07-02' });
  });

  it('a planned move is a note on the record that can be cancelled', async () => {
    answer([row({ id: 'h2', projectId: 'p2', projectName: 'East Plant', startsOn: '2026-11-01' }), row({})]);
    draw();
    const note = within(section()).getByText('Moves to East Plant from 1 Nov').closest('[role=status]') as HTMLElement;
    expect(note).toHaveTextContent(`Until the day before, this ${record} stays charged to South Warehouse.`);
    await userEvent.click(within(note).getByRole('button', { name: 'Cancel' }));
    expect(h.cancel).toHaveBeenCalledWith('h2');
  });

  it('each planned move names the project that pays until the day before it', async () => {
    answer([row({ id: 'h3', projectName: 'North Yard', startsOn: '2026-12-01' }), row({ id: 'h2', projectName: 'East Plant', startsOn: '2026-11-01' }), row({})]);
    draw();
    const note = (text: string) => within(section()).getByText(text).closest('[role=status]');
    expect(note('Moves to North Yard from 1 Dec')).toHaveTextContent(`Until the day before, this ${record} stays charged to East Plant.`);
    expect(note('Moves to East Plant from 1 Nov')).toHaveTextContent(`Until the day before, this ${record} stays charged to South Warehouse.`);
  });

  it('a start before a planned move names that move, not the current project', async () => {
    answer([row({ id: 'h2', projectName: 'East Plant', startsOn: '2026-11-01' }), row({})]);
    draw();
    const dialog = await openMove('20 Oct 2026');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A move to East Plant is planned from 1 Nov. Earliest 2 Nov. For an earlier date, cancel that move first.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use 2 Nov' }));
    expect(dialog).toHaveTextContent('Days before 2 Nov stay charged to East Plant');
  });

  it('a cancel that another person already made says so, also when no row is left', async () => {
    answer([row({ id: 'h2', projectName: 'East Plant', startsOn: '2026-11-01' })]);
    h.cancel.mockImplementation(async () => { answer([]); throw new AppError('DP_NOT_FOUND: this home project does not exist', 'P0002'); });
    draw();
    await userEvent.click(within(section()).getByRole('button', { name: 'Cancel' }));
    expect(await within(section()).findByRole('alert')).toHaveTextContent('This move is already cancelled.');
    expect(within(section()).getByText('No home project yet')).toBeInTheDocument();
  });

  it('focus goes to the move button after a planned move is cancelled', async () => {
    answer([row({ id: 'h2', projectName: 'East Plant', startsOn: '2026-11-01' }), row({})]);
    h.cancel.mockImplementation(async () => answer([row({})]));
    draw();
    await userEvent.click(within(section()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(within(section()).getByRole('button', { name: 'Move' })).toHaveFocus());
  });

  it('focus goes to the move button after the first home project is saved', async () => {
    answer([]);
    h.save.mockImplementation(async () => answer([row({ startsOn: '2026-10-01' })]));
    draw();
    await userEvent.click(within(section()).getByRole('button', { name: 'Set project' }));
    const dialog = screen.getByRole('dialog', { name: 'Set home project' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'New home project' }));
    await userEvent.type(within(dialog).getByLabelText(/Starts on/), '1 Oct 2026');
    await userEvent.tab();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save home project' }));
    await waitFor(() => expect(within(section()).getByRole('button', { name: 'Move' })).toHaveFocus());
  });

  it('a refused cancel is an alert on the record', async () => {
    answer([row({ id: 'h2', projectName: 'East Plant', startsOn: '2026-11-01' }), row({})]);
    h.cancel.mockRejectedValue(new AppError('DP_NOT_FUTURE: this move has started', '23514'));
    draw();
    await userEvent.click(within(section()).getByRole('button', { name: 'Cancel' }));
    expect(await within(section()).findByRole('alert')).toHaveTextContent('This move has started, so it cannot be cancelled.');
  });

  it('a refused save keeps the window open and says why', async () => {
    h.save.mockRejectedValue(new AppError('DP_NOT_FOUND: this project does not exist or is closed', 'P0002'));
    draw();
    const dialog = await openMove('1 Nov 2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save move' }));
    expect(await within(dialog).findByText(/This project is closed or no longer exists/)).toBeInTheDocument();
  });

  it('a server start-date refusal names the first allowed date and offers it as one tap', async () => {
    h.save.mockRejectedValueOnce(new AppError('DP_HOME_NOT_AFTER: the start date must be 2026-11-06 or later', '23514', '{"date":"2026-11-06"}'));
    draw();
    const dialog = await openMove('1 Nov 2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save move' }));
    expect(await within(dialog).findByText('Start must be 6 Nov or later.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use 6 Nov' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save move' }));
    expect(h.save).toHaveBeenLastCalledWith({ projectId: 'p2', startsOn: '2026-11-06' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('the same project with the same start as a saved row is allowed and sent without blocking', async () => {
    answer([row({}), row({ id: 'h0', projectId: 'p2', projectName: 'East Plant', startsOn: '2026-01-01' })]);
    draw();
    const dialog = await openMove('1 Jan 2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save move' }));
    expect(h.save).toHaveBeenCalledWith({ projectId: 'p2', startsOn: '2026-01-01' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('offers an explicit "No home project" choice that saves projectId null with the same start-date rule', async () => {
    draw();
    await userEvent.click(within(section()).getByRole('button', { name: 'Move' }));
    const dialog = screen.getByRole('dialog', { name: 'Move home project' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'No home project' }));
    expect(within(dialog).getByRole('button', { name: 'New home project' })).toBeDisabled();
    const field = within(dialog).getByLabelText(/Starts on/);
    await userEvent.type(field, '1 Jul 2026');
    await userEvent.tab();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The current home project started 1 Jul. Earliest 2 Jul.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use 2 Jul' }));
    expect(within(dialog).getByText('Days already calculated change')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('working days without a field record are charged to no project');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save move' }));
    expect(h.save).toHaveBeenCalledWith({ projectId: null, startsOn: '2026-07-02' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows a row with no home project in the timeline and as a planned move with its words', () => {
    answer([
      row({ id: 'h3', projectId: null, projectName: null, startsOn: '2026-12-01' }),
      row({ id: 'h2', projectId: null, projectName: null, startsOn: '2026-09-01' }),
      row({ id: 'h1', projectId: 'p1', projectName: 'South Warehouse', startsOn: '2026-07-01' }),
    ]);
    draw();
    expect(within(section()).getByText('No home project from 1 Dec')).toBeInTheDocument();
    const rowInHistory = within(section()).getByRole('row', { name: /No home project/ });
    expect(rowInHistory).toHaveTextContent('1 Sep');
    expect(rowInHistory).toHaveTextContent('Now');
    expect(within(section()).getByRole('row', { name: /South Warehouse/ })).toHaveTextContent('31 Aug');
  });

  it('without a home project it says what that means and offers one action', async () => {
    answer([]);
    draw();
    expect(within(section()).getByText('No home project yet')).toBeInTheDocument();
    await userEvent.click(within(section()).getByRole('button', { name: 'Set project' }));
    expect(screen.getByRole('dialog', { name: 'Set home project' })).toBeInTheDocument();
  });

  it('a failed read offers a retry and draws no history', async () => {
    const refetch = vi.fn();
    h.q = { data: undefined, isPending: false, isError: true, refetch };
    draw();
    expect(section()).toHaveTextContent('The home project could not be loaded.');
    await userEvent.click(within(section()).getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalled();
  });
});

describe('who sees and changes it', () => {
  const person = sections[0].draw; const machine = sections[1].draw;
  const as = (realRole: string, jobRole: string | null = null, effectiveRole = realRole) => Object.assign(h, { realRole, jobRole, effectiveRole });
  const move = () => screen.queryByRole('button', { name: 'Move' });
  const section = () => screen.queryByRole('region', { name: 'Home project' });

  it.each([['Admin', null], ['Finance', null], ['Engineer', 'hr_officer']])('%s with job role %s moves a person', (role, job) => {
    as(role, job); person(); expect(move()).toBeInTheDocument();
  });
  it.each([['Project Manager', null], ['Executive', null], ['Engineer', null]])('%s does not see the section of a person', (role, job) => {
    as(role, job); person(); expect(section()).toBeNull();
  });
  it('an Admin who views as another role sees no section of a person', () => { as('Admin', null, 'Finance'); person(); expect(section()).toBeNull(); });

  it.each([['Admin', null], ['Engineer', 'equipment_manager'], ['Project Manager', null]])('%s with job role %s moves a machine', (role, job) => {
    as(role, job); machine(); expect(move()).toBeInTheDocument();
  });
  it.each([['Finance', null], ['Engineer', null]])('%s reads the home project of a machine and cannot move it', (role, job) => {
    answer([row({ id: 'h2', projectName: 'East Plant', startsOn: '2026-11-01' }), row({})]);
    as(role, job); machine();
    expect(section()).toHaveTextContent('South Warehouse');
    expect(move()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });
});

describe('on a phone', () => {
  it('the move of a person is the bottom bar', async () => {
    h.narrow = true;
    sections[0].draw();
    const bar = screen.getByTestId('mobile-decision-bar');
    expect(screen.getAllByRole('button', { name: 'Move' })).toHaveLength(1);
    await userEvent.click(within(bar).getByRole('button', { name: 'Move' }));
    expect(screen.getByRole('dialog', { name: 'Move home project' })).toBeInTheDocument();
  });
  it('the move of a machine stays in its section: the record already has a bottom bar', () => {
    h.narrow = true;
    sections[1].draw();
    expect(screen.queryByTestId('mobile-decision-bar')).toBeNull();
    expect(screen.getByRole('button', { name: 'Move' })).toBeInTheDocument();
  });
});

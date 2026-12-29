import { act, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { toast as sonnerToast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import type { SafetyDayDetail } from '@/src/lib/db/safetyDays';

/** #3858 `/safety-days/new`: a day that has no record yet. The real hooks run over a small in-memory repository. */
const h = vi.hoisted(() => ({
  repo: {
    createDay: vi.fn(), getDay: vi.fn(), workOrderDays: vi.fn(), listItems: vi.fn(), rosterWorkers: vi.fn(),
    savePermit: vi.fn(), addOfficerEntry: vi.fn(), answerChecklist: vi.fn(), saveFitness: vi.fn(),
  },
  role: 'Admin',
  workOrderStatus: 'Issued',
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { safetyDay: h.repo } }));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({
  useWorkOrder: (id?: string) => ({ data: id ? { id, wo_number: 'WO-0142', title: 'Cable trays', project_id: 'p1', status: h.workOrderStatus } : undefined, isPending: !id, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProject: () => ({ data: { id: 'p1', project_manager_id: 'pm1' } }) }));
vi.mock('@/src/hooks/useCrews', () => ({ useAttendanceDay: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-03-10' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: h.role } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));

import SafetyDayForm from './SafetyDayForm';

const NEW = '/safety-days/new?workOrder=wo1&date=2026-03-10';
type Parts = Partial<Omit<SafetyDayDetail, 'day'>>;
const saved = (id: string, parts: Parts = {}): SafetyDayDetail => ({
  day: { id, org_id: 'o1', project_id: 'p1', work_order_id: 'wo1', work_date: '2026-03-10', status: 'draft', version: 1, supersedes_id: null, correction_reason: null, author_id: 'u1', submitted_at: null },
  fitness: [], talks: [], permits: [], officer: [],
  checklist: [
    { id: 'a1', item_id: 'q1', label: 'Harness checked', position: 1, answer: null, note: null },
    { id: 'a2', item_id: 'q2', label: 'Scaffold tagged', position: 2, answer: null, note: null },
  ],
  ...parts,
});
const Address: React.FC = () => { const l = useLocation(); return <output data-testid="address">{l.pathname + l.search}</output>; };
const open = (at = NEW) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}><ToastProvider><Address />
      <Routes><Route path="/safety-days/:dayId" element={<SafetyDayForm />} /></Routes>
    </ToastProvider></MemoryRouter>
  </QueryClientProvider>);
const address = () => screen.getByTestId('address').textContent;
const status = () => screen.getByTestId('safety-day-status').getAttribute('data-status');
const typePermit = async (user: ReturnType<typeof userEvent.setup>, number: string) => user.type(await screen.findByLabelText(/^Permit number/), number);

beforeEach(() => {
  act(() => { sonnerToast.dismiss(); });
  h.role = 'Admin'; h.workOrderStatus = 'Issued';
  Object.values(h.repo).forEach((f) => f.mockReset().mockResolvedValue(undefined));
  h.repo.workOrderDays.mockResolvedValue([]);
  h.repo.rosterWorkers.mockResolvedValue([{ worker_id: 'w1', display_name: 'Ken Alder' }, { worker_id: 'w2', display_name: 'Lena Voss' }]);
  h.repo.listItems.mockImplementation(async (kind: string) => (kind === 'checklist_item'
    ? [{ id: 'q1', kind, label: 'Harness checked', position: 1, archived_at: null }, { id: 'q2', kind, label: 'Scaffold tagged', position: 2, archived_at: null }] : []));
  h.repo.createDay.mockResolvedValue('sd1');
  h.repo.getDay.mockImplementation(async (id: string) => saved(id));
});

describe('#3858 a safety day that is not started', () => {
  it('opening shows the state, the notice and every part, and saves nothing', async () => {
    const { unmount } = open();
    expect(await screen.findByText('Nothing is saved yet. Your first entry saves this day as a draft.')).toBeInTheDocument();
    expect(screen.getByTestId('safety-day-status')).toHaveTextContent('Not started');
    expect(screen.getByTestId('safety-submit')).toBeDisabled();
    expect(screen.queryByTestId('safety-missing')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('safety-checklist-row')).toHaveLength(2);
    expect(await screen.findByTestId('safety-fitness-add')).toBeInTheDocument();
    unmount();
    expect(h.repo.createDay).not.toHaveBeenCalled();
  });

  it('the first entry creates the day, then saves the entry, and the address points to the saved day', async () => {
    h.repo.savePermit.mockImplementation(async () => { expect(h.repo.createDay).toHaveBeenCalledWith('wo1', '2026-03-10'); });
    const user = userEvent.setup();
    open();
    await typePermit(user, 'PTW-0457');
    await user.click(screen.getByTestId('safety-permit-add'));
    await waitFor(() => expect(h.repo.savePermit).toHaveBeenCalledWith('sd1', expect.objectContaining({ permitNumber: 'PTW-0457' })));
    expect((await screen.findAllByText('Safety day started · Permit saved')).length).toBeGreaterThan(0);
    await waitFor(() => expect(address()).toBe('/safety-days/sd1'));
    expect(status()).toBe('draft');
    expect(screen.getByLabelText(/^Permit number/)).toHaveValue('');
    await waitFor(() => expect(screen.getByTestId('safety-submit')).toBeEnabled());
    expect(screen.queryByText(/Nothing is saved yet/)).not.toBeInTheDocument();
  });

  it('two quick entries create one day, and both are saved on it', async () => {
    let created: (id: string) => void = () => undefined;
    h.repo.createDay.mockImplementation(() => new Promise<string>((res) => { created = res; }));
    const user = userEvent.setup();
    open();
    await typePermit(user, 'PTW-1');
    await user.type(screen.getByLabelText(/^Report/), 'Quiet start');
    await user.click(screen.getByTestId('safety-permit-add'));
    await user.click(screen.getByTestId('safety-officer-add'));
    expect(screen.getByTestId('safety-permit-add')).toBeDisabled();
    await act(async () => created('sd1'));
    await waitFor(() => expect(h.repo.addOfficerEntry).toHaveBeenCalledWith('sd1', expect.objectContaining({ body: 'Quiet start' })));
    expect(h.repo.savePermit).toHaveBeenCalledWith('sd1', expect.objectContaining({ permitNumber: 'PTW-1' }));
    expect(h.repo.createDay).toHaveBeenCalledTimes(1);
  });

  it('opens the day another person created at the same moment and saves the entry on it', async () => {
    h.repo.createDay.mockRejectedValue(new AppError('duplicate key value violates unique constraint "safety_days_one_per_day"', '23505'));
    const user = userEvent.setup();
    open();
    await typePermit(user, 'PTW-2');
    h.repo.workOrderDays.mockResolvedValue([{ work_date: '2026-03-10', day_id: 'theirs', status: 'draft', version: 1, workers_present: 0, missing: [], complete: false }]);
    await user.click(screen.getByTestId('safety-permit-add'));
    await waitFor(() => expect(h.repo.savePermit).toHaveBeenCalledWith('theirs', expect.objectContaining({ permitNumber: 'PTW-2' })));
    await waitFor(() => expect(address()).toBe('/safety-days/theirs'));
    expect((await screen.findAllByText('Another person had already started this safety day · Permit saved')).length).toBeGreaterThan(0);
  });

  it('never replaces an answer the other person already gave', async () => {
    h.repo.createDay.mockRejectedValue(new AppError('duplicate', '23505'));
    h.repo.getDay.mockResolvedValue(saved('theirs', { checklist: [
      { id: 'a1', item_id: 'q1', label: 'Harness checked', position: 1, answer: 'no', note: 'Worn strap' },
      { id: 'a2', item_id: 'q2', label: 'Scaffold tagged', position: 2, answer: null, note: null },
    ] }));
    const user = userEvent.setup();
    open();
    const answer = await screen.findByLabelText('Answer for Harness checked');
    h.repo.workOrderDays.mockResolvedValue([{ work_date: '2026-03-10', day_id: 'theirs', status: 'draft', version: 1, workers_present: 0, missing: [], complete: false }]);
    await user.selectOptions(answer, 'yes');
    expect((await screen.findAllByText(/The entry was not saved/)).length).toBeGreaterThan(0);
    expect(h.repo.answerChecklist).not.toHaveBeenCalled();
  });

  it('says the entry was not saved when the second call fails, keeps the typed text and uses the same day on retry', async () => {
    h.repo.savePermit.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    open();
    await typePermit(user, 'PTW-3');
    await user.type(screen.getByLabelText(/^Issued by/), 'Omar Reyes');
    await user.type(await screen.findByLabelText(/^Topic/), 'Ladders');
    await user.click(screen.getByTestId('safety-permit-add'));
    expect((await screen.findAllByText(/The entry was not saved/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Safety day started/)).not.toBeInTheDocument();
    await waitFor(() => expect(status()).toBe('draft'));
    expect(screen.getByLabelText(/^Permit number/)).toHaveValue('PTW-3');
    expect(screen.getByLabelText(/^Issued by/)).toHaveValue('Omar Reyes');
    expect(screen.getByLabelText(/^Topic/)).toHaveValue('Ladders');
    await user.click(screen.getByTestId('safety-permit-add'));
    await waitFor(() => expect(h.repo.savePermit).toHaveBeenCalledTimes(2));
    expect(h.repo.savePermit.mock.calls[1][0]).toBe('sd1');
    expect(h.repo.createDay).toHaveBeenCalledTimes(1);
  });

  it('keeps the typed text when the saved day cannot be read back', async () => {
    h.repo.savePermit.mockRejectedValue(new TypeError('Failed to fetch'));
    h.repo.getDay.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    open();
    await typePermit(user, 'PTW-4');
    await user.click(screen.getByTestId('safety-permit-add'));
    expect((await screen.findAllByText(/The entry was not saved/)).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/^Permit number/)).toHaveValue('PTW-4');
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByTestId('safety-submit')).toBeDisabled();
  });

  it('stays not started when the day itself cannot be created, and the next press tries again', async () => {
    h.repo.createDay.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    open();
    await typePermit(user, 'PTW-5');
    await user.click(screen.getByTestId('safety-permit-add'));
    expect((await screen.findAllByText(/The entry was not saved/)).length).toBeGreaterThan(0);
    expect(status()).toBe('not_started');
    expect(screen.getByLabelText(/^Permit number/)).toHaveValue('PTW-5');
    await user.click(screen.getByTestId('safety-permit-add'));
    await waitFor(() => expect(h.repo.savePermit).toHaveBeenCalledWith('sd1', expect.anything()));
  });

  it('a first checklist answer lands on the row the new day carries for that question', async () => {
    const user = userEvent.setup();
    open();
    await user.selectOptions(await screen.findByLabelText('Answer for Scaffold tagged'), 'no');
    await waitFor(() => expect(h.repo.answerChecklist).toHaveBeenCalledWith('a2', 'no', null));
  });

  it('answers the rest yes and marks the crew fit as a first entry', async () => {
    const user = userEvent.setup();
    const first = open();
    await user.click(await screen.findByRole('button', { name: 'Answer the rest yes' }));
    await waitFor(() => expect(h.repo.answerChecklist).toHaveBeenCalledTimes(2));
    expect(h.repo.answerChecklist).toHaveBeenCalledWith('a1', 'yes', null);
    first.unmount();
    open();
    await user.click(await screen.findByRole('button', { name: 'Mark all crew members fit' }));
    await waitFor(() => expect(h.repo.saveFitness).toHaveBeenCalledTimes(2));
    expect(h.repo.saveFitness).toHaveBeenCalledWith('sd1', expect.objectContaining({ workerId: 'w1', result: 'fit' }));
  });

  it('opens the saved day when the date already has one', async () => {
    h.repo.workOrderDays.mockResolvedValue([{ work_date: '2026-03-10', day_id: 'sd7', status: 'draft', version: 1, workers_present: 0, missing: [], complete: false }]);
    open();
    await waitFor(() => expect(address()).toBe('/safety-days/sd7'));
    expect(await screen.findByTestId('safety-permits')).toBeInTheDocument();
    expect(h.repo.createDay).not.toHaveBeenCalled();
  });

  it.each(['/safety-days/new', '/safety-days/new?workOrder=wo1&date=2026-03-11', '/safety-days/new?workOrder=wo1&date=soon'])('%s names no day that can be recorded', async (at) => {
    open(at);
    expect(await screen.findByText('Safety day not found')).toBeInTheDocument();
  });

  it('offers no entry to a role that may not record, or on a work order that is not issued', async () => {
    h.role = 'Finance';
    const first = open();
    expect(await screen.findByTestId('safety-day-status')).toHaveTextContent('Not started');
    expect(screen.queryByTestId('safety-permit-add')).not.toBeInTheDocument();
    expect(screen.queryByTestId('safety-officer-add')).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing is saved yet/)).not.toBeInTheDocument();
    first.unmount();
    h.role = 'Admin'; h.workOrderStatus = 'Closed';
    open();
    expect(await screen.findByTestId('safety-day-status')).toHaveTextContent('Not started');
    expect(screen.queryByTestId('safety-permit-add')).not.toBeInTheDocument();
  });
});

describe('#3858 the Go to row', () => {
  it('names every part, says there is no permit yet, and one press moves to the permit part', async () => {
    const user = userEvent.setup();
    open('/safety-days/sd1');
    const row = await screen.findByRole('navigation', { name: 'Go to' });
    expect(within(row).getAllByRole('button').map((b) => b.textContent)).toEqual(['Fitness check', 'Toolbox talk', 'Checklist', 'Permit to work none yet', 'Officer’s report']);
    await user.click(within(row).getByRole('button', { name: /Permit to work/ }));
    expect(screen.getByRole('heading', { name: 'Permit to work' })).toHaveFocus();
  });

  it('stays on a locked day and drops "none yet" once a permit is recorded', async () => {
    const day = saved('sd1', { permits: [{ id: 'p', permit_number: 'PTW-9', type_id: null, valid_from: '2026-03-10T07:00:00Z', valid_to: '2026-03-10T17:00:00Z', issued_by: null, state: 'open' }] });
    h.repo.getDay.mockResolvedValue({ ...day, day: { ...day.day, status: 'locked' } });
    open('/safety-days/sd1');
    const row = await screen.findByRole('navigation', { name: 'Go to' });
    expect(within(row).getByRole('button', { name: 'Permit to work' })).toBeInTheDocument();
  });
});

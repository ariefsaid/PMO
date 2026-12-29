/** AC-LA-011 (#2710) — the light account's phone home screen: four sections, Foreman roster, clock-in through the existing path. */
import React from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  role: 'foreman' as string,
  get: vi.fn(), deliveries: vi.fn(), setStatus: vi.fn(), record: vi.fn(), checkIn: vi.fn(), myAbsence: vi.fn(), reportAbsence: vi.fn(), withdrawAbsence: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', built_in_role: h.role } }) }));
vi.mock('@/src/lib/repositories/myHome', () => ({
  myHomeRepository: { get: h.get, deliveries: h.deliveries, setTaskStatus: h.setStatus, seatReport: vi.fn(), myAbsence: h.myAbsence, reportAbsence: h.reportAbsence, withdrawAbsence: h.withdrawAbsence },
}));
vi.mock('@/src/lib/repositories/crews', () => ({ attendanceRepository: { record: h.record } }));
vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({ phoneCheckInRepository: { checkIn: h.checkIn, uploadPhoto: vi.fn() } }));
vi.mock('./myHome/CrewRoster', () => ({ CrewRoster: () => <div data-testid="crew-roster" /> }));
import MyHome from './MyHome';

const home = {
  today: '2026-11-21',
  tasks: [{ id: 't1', name: 'Pour slab', status: 'To Do', end_date: null, project_id: 'p1', project_name: 'Site A' }],
  work_orders: [{ work_order_id: 'w1', title: 'Slab works', project_name: 'Site A', crew_id: 'c1', crew_name: 'Crew 1', my_worker_id: 'pw1', is_controller: true }],
  decider_role: null,
  issues: [{ id: 'i1', type: 'Near miss', severity: 'Low', status: 'Open', incident_date: '2026-11-20', description: null }],
};

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><ToastProvider><MyHome /></ToastProvider></MemoryRouter></QueryClientProvider>);
}

// jsdom has no layout: the slide track is 360 px wide, so the thumb travels 300 px.
beforeAll(async () => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 360 });
  await import('@/src/components/my/ClockInForm');   // loaded on demand by the card: warm it
});
const slideToEnd = async () => {
  const thumb = await screen.findByTestId('slide-thumb');
  fireEvent.pointerDown(thumb, { clientX: 0, pointerId: 1 });
  fireEvent.pointerMove(thumb, { clientX: 300, pointerId: 1 });
  fireEvent.pointerUp(thumb, { clientX: 300, pointerId: 1 });
};
beforeEach(() => {
  vi.clearAllMocks();
  h.role = 'foreman';
  h.get.mockResolvedValue(home);
  h.deliveries.mockResolvedValue([]);
  h.setStatus.mockResolvedValue(undefined);
  h.record.mockResolvedValue(1);
  h.checkIn.mockResolvedValue({ status: 'recorded', outcome: 'no_area' });
  h.myAbsence.mockResolvedValue(null);
  h.reportAbsence.mockResolvedValue(undefined);
  h.withdrawAbsence.mockResolvedValue(true);
});

describe('AC-LA-011 phone home screen', () => {
  it('JOB-NAV-WO: shows my assigned job once in clock in, with project and crew', async () => {
    mount();
    const section = within(await screen.findByRole('region', { name: 'Clock in' }));
    expect(section.getByText('Slab works')).toBeInTheDocument();
    expect(section.getByText('Site A · Crew 1')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Work order' })).not.toBeInTheDocument();
  });
  it('shows my tasks, clock in and issues, and hides deliveries while there are none', async () => {
    mount();
    expect(await screen.findByRole('heading', { name: 'My tasks' })).toBeInTheDocument();
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Clock in' })).toBeInTheDocument();
    expect(screen.getByTestId('my-home-date')).toHaveTextContent('Saturday, 21 Nov');
    expect(screen.getByRole('heading', { name: 'Issues I reported' })).toBeInTheDocument();
    await waitFor(() => expect(h.deliveries).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'A delivery for you' })).not.toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'A delivery for you' })).not.toBeInTheDocument();
  });
  it('shows deliveries once the handover source supplies one', async () => {
    h.deliveries.mockResolvedValue([{ id: 'd1', number: 'TST-7', description: 'Cement, 10 bags', lineCount: 1 }]);
    mount();
    expect(await screen.findByRole('link', { name: /TST-7/ })).toHaveAttribute('href', '/stock/transfers/d1');
  });
  it('keeps the deliveries section visible while its independent read is pending', async () => {
    h.deliveries.mockReturnValue(new Promise(() => undefined));
    mount();
    expect(await screen.findByRole('heading', { name: 'My tasks' })).toBeInTheDocument();
    const section = screen.getByRole('region', { name: 'A delivery for you' });
    expect(section.querySelector('[data-loading-feedback="section"]')).toBeInTheDocument();
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
  });
  it('#2976 shows retry instead of hiding deliveries when the deliveries read fails', async () => {
    h.deliveries.mockRejectedValueOnce(new Error('network down'));
    mount();
    expect((await screen.findByText('Deliveries could not be loaded.')).closest('[role="alert"]')).toBeInTheDocument();
    h.deliveries.mockResolvedValueOnce([{ id: 'd1', number: 'TST-7', description: 'Cement, 10 bags', lineCount: 1 }]);
    await userEvent.setup().click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('link', { name: /TST-7/ })).toHaveAttribute('href', '/stock/transfers/d1');
  });
  it('a Foreman sees the crew roster, a Field user does not', async () => {
    mount();
    expect(await screen.findByTestId('crew-roster')).toBeInTheDocument();
  });
  it('a Field user sees no crew roster', async () => {
    h.role = 'field_user';
    mount();
    await screen.findByText('Pour slab');
    expect(screen.queryByTestId('crew-roster')).not.toBeInTheDocument();
  });
  it('clock in is the phone check-in for the person, whether or not the work order has an area', async () => {
    mount();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Clock in' }));
    expect(h.checkIn).not.toHaveBeenCalled();   // the tap opens the form; only the slide sends
    await slideToEnd();
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledWith({ workOrderId: 'w1', crewId: 'c1', position: undefined, noPosition: false, photoPath: undefined }));
  });
  it('tells a person with nothing rostered today to ask the supervisor', async () => {
    h.get.mockResolvedValue({ ...home, work_orders: [] });
    mount();
    expect(await screen.findByText('You are not rostered on a work order today. Ask your supervisor.')).toBeInTheDocument();
  });
  it('marks a task done through the status-only path', async () => {
    mount();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Mark done' }));
    expect(h.setStatus).toHaveBeenCalledWith('t1', 'Done');
  });
});

describe('AC-SD-007 a field worker says they are not coming in today', () => {
  it('takes two taps: open, then pick the reason; the note travels with it', async () => {
    h.role = 'field';
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByTestId('absent-open'));
    await user.type(screen.getByLabelText(/Note for your crew leader/), 'fever');
    await user.click(screen.getByTestId('absent-sick'));
    expect(h.reportAbsence).toHaveBeenCalledWith('sick', 'fever');
  });

  it('shows what was already told today and offers to change it', async () => {
    h.role = 'field';
    h.myAbsence.mockResolvedValue({ reason: 'other', note: null });
    mount();
    expect(await screen.findByTestId('absent-reported')).toHaveTextContent('Another reason');
    expect(screen.getByTestId('absent-open')).toHaveTextContent('Change what I told them');
  });

  it('is not offered to a person with no record on a crew', async () => {
    h.get.mockResolvedValue({ ...home, work_orders: [{ ...home.work_orders[0], my_worker_id: null }] });
    mount();
    await screen.findByText('Pour slab');
    expect(screen.queryByTestId('absent-open')).toBeNull();
  });

  it('#3200 reads the report by the signed-in person’s own workforce record, never the first report of the day', async () => {
    mount();
    await screen.findByRole('heading', { name: 'Not coming in today?' });
    await waitFor(() => expect(h.myAbsence).toHaveBeenCalledWith('2026-11-21', 'pw1'));
  });
});

const clockedIn = { ...home, work_orders: [{ ...home.work_orders[0], check_in: { state: 'clocked_in', at: '2026-11-21T00:14:00Z' } }] };

describe('#3238 a day holds a clock-in or an absence report, not both', () => {
  it('once clocked in today, the absence report is not offered', async () => {
    h.get.mockResolvedValue(clockedIn);
    mount();
    await screen.findByText(/Clocked in at/);
    expect(screen.queryByTestId('absent-open')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Not coming in today?' })).toBeNull();
  });

  it('clocking in from the home withdraws the absence report that was offered', async () => {
    mount();
    expect(await screen.findByTestId('absent-open')).toBeInTheDocument();
    h.get.mockResolvedValue(clockedIn);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Clock in' }));
    await slideToEnd();
    await waitFor(() => expect(screen.queryByTestId('absent-open')).toBeNull());
  });

  it('a check-in still waiting for a supervisor is not a clock-in: the absence report is still offered', async () => {
    h.get.mockResolvedValue({ ...home, work_orders: [{ ...home.work_orders[0], check_in: { state: 'pending', at: '2026-11-21T00:14:00Z', outcome: 'outside' } }] });
    mount();
    expect(await screen.findByTestId('absent-open')).toBeInTheDocument();
  });

  it('once reported absent today, Clock in is not offered and the card says why', async () => {
    h.myAbsence.mockResolvedValue({ reason: 'sick', note: null });
    mount();
    expect(await screen.findByTestId('clock-in-absent')).toHaveTextContent('You reported not coming in today');
    expect(screen.queryByRole('button', { name: /Clock in/ })).toBeNull();
  });

  it('the clock-in card withdraws the report, and then offers Clock in', async () => {
    h.myAbsence.mockResolvedValue({ reason: 'sick', note: null });
    h.withdrawAbsence.mockImplementation(async () => { h.myAbsence.mockResolvedValue(null); return true; });
    mount();
    const card = within(await screen.findByRole('region', { name: 'Clock in' }));
    await userEvent.setup().click(await card.findByRole('button', { name: 'Withdraw my report' }));
    expect(await card.findByRole('button', { name: 'Clock in' })).toBeInTheDocument();
    expect(h.withdrawAbsence).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('clock-in-absent')).toBeNull();
    expect(screen.queryByTestId('absent-reported')).toBeNull();
  });

  it('a withdrawal that fails says so, and Clock in stays closed', async () => {
    h.myAbsence.mockResolvedValue({ reason: 'sick', note: null });
    h.withdrawAbsence.mockRejectedValue(new Error('offline'));
    mount();
    const card = within(await screen.findByRole('region', { name: 'Clock in' }));
    await userEvent.setup().click(await card.findByRole('button', { name: 'Withdraw my report' }));
    expect(await card.findByRole('alert')).toHaveTextContent('Could not send. Check your connection and try again.');
    expect(screen.queryByRole('button', { name: /Clock in/ })).toBeNull();
  });

  it('with no report there is nothing to withdraw', async () => {
    mount();
    await screen.findByRole('button', { name: 'Clock in' });
    expect(screen.queryByRole('button', { name: 'Withdraw my report' })).toBeNull();
  });

  it('the person still sees the work order they are rostered on', async () => {
    h.myAbsence.mockResolvedValue({ reason: 'sick', note: null });
    mount();
    await screen.findByTestId('clock-in-absent');
    expect(screen.getByText('Slab works')).toBeInTheDocument();
    expect(screen.getByText('Site A · Crew 1')).toBeInTheDocument();
  });

  it('a day written with both before this rule keeps the report it already sent, and offers no change', async () => {
    h.get.mockResolvedValue(clockedIn);
    h.myAbsence.mockResolvedValue({ reason: 'sick', note: null });
    mount();
    expect(await screen.findByTestId('absent-reported')).toHaveTextContent('I am sick');
    expect(screen.queryByTestId('absent-open')).toBeNull();
  });
});

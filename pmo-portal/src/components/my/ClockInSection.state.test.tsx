/** AC-WCI-030..034 — the clock-in card says what became of the clock-in, the Foreman can clock in, and a button never sits dead without a reason. #3237: the card's button opens the form; only the slide sends. */
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { setOrgRoleNames } from '@/src/hooks/useOrgRoleNames';
import { AppError } from '@/src/lib/appError';

const h = vi.hoisted(() => ({ checkIn: vi.fn(), upload: vi.fn(), absence: null as { reason: string; note: string | null } | null, absenceLoading: false }));
vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({ phoneCheckInRepository: { checkIn: h.checkIn, uploadPhoto: h.upload } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
// #3238: the card reads the person's absence report for today. These tests are about the tap, so nobody reported.
vi.mock('@/src/hooks/useMyHome', () => ({ useMyAbsence: () => ({ data: h.absence, isFetching: h.absenceLoading }), useWithdrawAbsence: () => ({ mutate: vi.fn(), isPending: false, isError: false }) }));
import { ClockInSection } from './ClockInSection';
import type { MyHomeWorkOrder } from '@/src/lib/repositories/myHome';

const wo = (over: Partial<MyHomeWorkOrder> = {}): MyHomeWorkOrder => ({
  work_order_id: 'w1', title: 'Slab works', project_name: 'Site A', crew_id: 'c1', crew_name: 'Crew 1', my_worker_id: 'pw1', is_controller: false, has_area: false, ...over,
});
function mount(workOrders: MyHomeWorkOrder[], deciderRole: string | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><ToastProvider><ClockInSection today="2026-11-22" workOrders={workOrders} deciderRole={deciderRole} /></ToastProvider></QueryClientProvider>);
}
// jsdom has no layout: the slide track is 360 px wide, so the thumb travels 300 px.
beforeAll(async () => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 360 });
  await import('./ClockInForm');   // the form loads on demand; warm it so the first test does not wait for the transform
});
const slideToEnd = async () => {
  const thumb = await screen.findByTestId('slide-thumb');
  fireEvent.pointerDown(thumb, { clientX: 0, pointerId: 1 });
  fireEvent.pointerMove(thumb, { clientX: 300, pointerId: 1 });
  fireEvent.pointerUp(thumb, { clientX: 300, pointerId: 1 });
};
beforeEach(() => { vi.clearAllMocks(); h.absence = null; h.absenceLoading = false; h.checkIn.mockResolvedValue({ status: 'recorded', outcome: 'no_area' }); });

afterEach(() => setOrgRoleNames({}));

describe('clock-in result state', () => {
  it('AC-WCI-030 clocked in: the card says so with the time and the hours rule, and offers no second clock-in', () => {
    mount([wo({ check_in: { state: 'clocked_in', at: '2026-11-22T00:14:00Z' } })]);
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent(/Clocked in at \d{1,2}:\d{2}/);
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent('The foreman records working hours in the daily report');
    expect(screen.queryByRole('button', { name: /Clock in/ })).not.toBeInTheDocument();
  });
  it('AC-WCI-031 waiting: the card says when it was sent, why it waits and who decides; the role is named when the organisation set one', () => {
    mount([wo({ check_in: { state: 'pending', at: '2026-11-22T00:14:00Z', outcome: 'outside' } })], 'site_supervisor');
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent(/Sent at \d{1,2}:\d{2}/);
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent(/outside the work area/i);
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent(/Waiting for Site Supervisor to approve/);
    expect(screen.queryByRole('button', { name: /Clock in/ })).not.toBeInTheDocument();
  });
  it('#2815 shows the organisation’s renamed approving role when it loads', () => {
    mount([wo({ check_in: { state: 'pending', at: '2026-11-22T00:14:00Z', outcome: 'outside' } })], 'site_supervisor');
    act(() => setOrgRoleNames({ en: { site_supervisor: 'Area Lead' } }));
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent('Waiting for Area Lead to approve');
  });
  it('AC-WCI-031 waiting with no role set says "your supervisor"; no photo and no position are said plainly', () => {
    mount([wo({ check_in: { state: 'pending', at: '2026-11-22T00:14:00Z', outcome: 'no_photo' } })]);
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent(/No photo\. Waiting for your supervisor to approve/);
  });
  it('AC-WCI-032 refused: the card carries the reason and "Clock in again" opens the form, which sends nothing by itself', async () => {
    mount([wo({ check_in: { state: 'rejected', at: '2026-11-22T00:20:00Z', reason: 'too far from the gate' } })]);
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent('Your supervisor refused this clock-in');
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent('too far from the gate');
    await userEvent.click(screen.getByRole('button', { name: 'Clock in again' }));
    expect(await screen.findByTestId('clock-in-form')).toBeInTheDocument();
    expect(h.checkIn).not.toHaveBeenCalled();
  });
  it('#3237 a refusal names the person who refused when the database gives the name, and the role when it does not', () => {
    const { unmount } = mount([wo({ check_in: { state: 'rejected', at: '2026-11-22T00:20:00Z', reason: 'too dark', by: 'Hendra S.' } })], 'site_supervisor');
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent('Hendra S. refused this clock-in');
    unmount();
    mount([wo({ check_in: { state: 'rejected', at: '2026-11-22T00:20:00Z', reason: 'too dark' } })], 'site_supervisor');
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent('Site Supervisor refused this clock-in');
  });
  it('#3237 waiting stays with the role name even when a name exists, since several people may decide', () => {
    mount([wo({ check_in: { state: 'pending', at: '2026-11-22T00:20:00Z', outcome: 'outside', by: 'Hendra S.' } })], 'site_supervisor');
    expect(screen.getByTestId('clock-in-state')).toHaveTextContent('Waiting for Site Supervisor to approve');
  });
  it('#3237 a tap on the home records nothing: the home has no hours field and "Clock in" opens the form', async () => {
    mount([wo()]);
    expect(screen.queryByLabelText(/hours/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(await screen.findByTestId('clock-in-form')).toBeInTheDocument();
    expect(h.checkIn).not.toHaveBeenCalled();
  });
  it('AC-WCI-033 the send is answered at once with the time, before the next read of the home', async () => {
    mount([wo()]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    await slideToEnd();   // no camera in jsdom: the form says so and the person can still send
    expect(await screen.findByTestId('clock-in-state')).toHaveTextContent(/Clocked in at \d{1,2}:\d{2}/);
    expect(screen.queryByTestId('clock-in-form')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Clock in/ })).not.toBeInTheDocument();
  });
  it('a send that the database makes a request shows the distance when it answered with one', async () => {
    h.checkIn.mockResolvedValue({ status: 'pending', outcome: 'outside', distance_m: 240.4 });
    mount([wo({ has_area: true, area: { lat: 0, lng: 0, radius_m: 100 } })]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    await slideToEnd();
    expect(await screen.findByTestId('clock-in-state')).toHaveTextContent('140 m outside the work area.');   // beyond the 100 m limit, not from the centre
  });
  it('two work orders: each has its own button and the form opens for the one tapped', async () => {
    mount([wo(), wo({ work_order_id: 'w2', title: 'Valve change' })]);
    expect(screen.getAllByRole('button', { name: 'Clock in' })).toHaveLength(2);
    await userEvent.click(screen.getAllByRole('button', { name: 'Clock in' })[1]);
    expect(within(await screen.findByTestId('clock-in-form')).getByText('Valve change')).toBeInTheDocument();
  });
});

describe('Foreman clock-in', () => {
  it('does not offer clock-in while the absence report is loading', () => {
    h.absenceLoading = true;
    mount([wo({ is_controller: true })]);
    expect(screen.queryByRole('button', { name: /Clock in/ })).not.toBeInTheDocument();
  });
  it('AC-WCI-034 a login with no person in the workforce list gets no dead button: the card says why and what to do', () => {
    mount([wo({ my_worker_id: null, is_controller: true })]);
    expect(screen.queryByRole('button', { name: /Clock in/ })).not.toBeInTheDocument();
    expect(screen.getByText('You are not in the workforce list yet, so you cannot clock in. Ask your supervisor to add you.')).toBeInTheDocument();
  });
  it('AC-WCI-034 a Foreman who leads two crews on one work order sees each crew and chooses by tapping that crew', async () => {
    mount([wo({ is_controller: true, crew_id: 'c1', crew_name: 'Crew 1' }), wo({ is_controller: true, crew_id: 'c2', crew_name: 'Crew 2' })]);
    expect(screen.getByText('Site A · Crew 1')).toBeInTheDocument();
    expect(screen.getByText('Site A · Crew 2')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Clock in' })[1]);
    await slideToEnd();
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledWith(expect.objectContaining({ workOrderId: 'w1', crewId: 'c2' })));
    expect(await screen.findAllByRole('button', { name: 'Clock in' })).toHaveLength(1);
  });
  it('#3238 a person who reported not coming in today gets no Clock in, and the card says why', () => {
    h.absence = { reason: 'sick', note: null };
    mount([wo({ is_controller: true })]);
    expect(screen.getByTestId('clock-in-absent')).toHaveTextContent('You reported not coming in today');
    expect(screen.getByTestId('clock-in-absent')).toHaveTextContent('Ask your foreman to record your attendance if you do come.');
    expect(screen.queryByRole('button', { name: /Clock in/ })).not.toBeInTheDocument();
    expect(screen.getByText('Slab works')).toBeInTheDocument();
  });
  it('AC-WCI-035 nothing rostered: the sentence says what to do', () => {
    mount([]);
    expect(screen.getByText('You are not rostered on a work order today. Ask your supervisor.')).toBeInTheDocument();
  });
  it('AC-WCI-035 a coded database message reaches the person in plain words', async () => {
    h.checkIn.mockRejectedValue(new AppError('PCI_NO_PERSON: this account is not in the workforce register', '23514'));
    mount([wo()]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    await slideToEnd();
    expect(await screen.findByText(/You are not in the workforce list yet\. Ask your supervisor\./)).toBeInTheDocument();
  });
});

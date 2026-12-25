/** AC-PCI-014 (#2705, #3237) — the position is read once when the form opens, only for a work order with an area; both permissions-policy branches. */
import React from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ checkIn: vi.fn(), upload: vi.fn(), record: vi.fn() }));
vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({ phoneCheckInRepository: { checkIn: h.checkIn, uploadPhoto: h.upload } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories/crews', () => ({ attendanceRepository: { record: h.record } }));
// #3238: the card reads the person's absence report for today. These tests are about the position, so nobody reported.
vi.mock('@/src/hooks/useMyHome', () => ({ useMyAbsence: () => ({ data: null }) }));
import { ClockInSection } from './ClockInSection';

const base = { project_name: 'Site A', crew_id: 'c1', crew_name: 'Crew 1', my_worker_id: 'pw1', is_controller: false };
const area = { lat: 0, lng: 0, radius_m: 100 };
const withArea = { ...base, work_order_id: 'w1', title: 'Slab works', has_area: true, area };
const noArea = { ...base, work_order_id: 'w2', title: 'Pipe works', has_area: false };

const geo = { getCurrentPosition: vi.fn(), watchPosition: vi.fn() };
function allowGeolocation(allowed: boolean, camera = true) {
  Object.defineProperty(document, 'permissionsPolicy', { configurable: true, value: { allowsFeature: (f: string) => (f === 'camera' ? camera : allowed) } });
}
// jsdom has no layout: the slide track is 360 px wide, so the thumb travels 300 px.
const slideToEnd = async () => {
  const thumb = await screen.findByTestId('slide-thumb');
  fireEvent.pointerDown(thumb, { clientX: 0, pointerId: 1 });
  fireEvent.pointerMove(thumb, { clientX: 300, pointerId: 1 });
  fireEvent.pointerUp(thumb, { clientX: 300, pointerId: 1 });
};
const assign = vi.fn();

function mount(workOrders = [withArea, noArea]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><ToastProvider><ClockInSection today="2026-11-21" workOrders={workOrders} /></ToastProvider></QueryClientProvider>);
}

beforeAll(async () => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 360 });
  await import('./ClockInForm');
});
beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/my');
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geo });
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign, search: '', pathname: '/my' } });
  allowGeolocation(true);
  h.record.mockResolvedValue(1);
  h.checkIn.mockResolvedValue({ status: 'recorded', outcome: 'inside' });
  geo.getCurrentPosition.mockImplementation((ok: PositionCallback) =>
    ok({ coords: { latitude: 0.0005, longitude: 0, accuracy: 12 } } as GeolocationPosition));
});

describe('AC-PCI-014 clock-in location', () => {
  it('a work order with no area never asks for a location and sends with no position and no request for one', async () => {
    mount([noArea]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(await screen.findByText('Location not asked')).toBeInTheDocument();
    await slideToEnd();
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledWith({ workOrderId: 'w2', crewId: 'c1', position: undefined, noPosition: false, photoPath: undefined }));
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
    expect(h.record).not.toHaveBeenCalled();
  });

  it('a work order with an area reads the position exactly once, when the form opens, never watches, and sends it with the crew', async () => {
    mount([withArea]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    // The position is about 56 m from the centre of a 100 m area: inside.
    expect(await screen.findByText('Inside the work area')).toBeInTheDocument();
    expect(screen.getByText('Accuracy about 12 m')).toBeInTheDocument();
    expect(h.checkIn).not.toHaveBeenCalled();
    await slideToEnd();
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledTimes(1));
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(h.checkIn).toHaveBeenCalledWith({ workOrderId: 'w1', crewId: 'c1', position: { lat: 0.0005, lng: 0, accuracy: 12 }, noPosition: false, photoPath: undefined });
    expect(h.record).not.toHaveBeenCalled();
    expect(await screen.findByText(/Clocked in at/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Clock in/ })).not.toBeInTheDocument();
  });

  it('an outside result shows the supervisor note and is not shown as clocked in', async () => {
    h.checkIn.mockResolvedValue({ status: 'pending', outcome: 'outside', id: 'r1' });
    mount([withArea]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    await screen.findByText('Inside the work area');
    await slideToEnd();
    expect(await screen.findByText(/outside the work area/i)).toBeInTheDocument();
    expect(screen.queryByText(/Clocked in at/)).not.toBeInTheDocument();
    expect(screen.getByText(/Waiting for your supervisor to approve/)).toBeInTheDocument();
  });

  it('outside the area: the distance beyond the limit, who approves, a new read, and the slide asks for approval; the database answer stays final', async () => {
    geo.getCurrentPosition.mockImplementation((ok: PositionCallback) => ok({ coords: { latitude: 0.005, longitude: 0, accuracy: 12 } } as GeolocationPosition));
    h.checkIn.mockResolvedValue({ status: 'recorded', outcome: 'inside' });
    mount([withArea]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(await screen.findByText('456 m outside the work area')).toBeInTheDocument();
    expect(screen.getByText('Your supervisor has to approve this clock-in')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read position again' })).toBeInTheDocument();
    expect(screen.getByText('Slide to ask for approval')).toBeInTheDocument();
    await slideToEnd();
    // The phone still sends the position; whatever the database answers is what the home shows.
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledWith(expect.objectContaining({ position: { lat: 0.005, lng: 0, accuracy: 12 }, noPosition: false })));
    expect(await screen.findByText(/Clocked in at/)).toBeInTheDocument();
  });

  it('a database without the area keeps "Position read" and claims neither inside nor outside', async () => {
    mount([{ ...withArea, area: undefined } as unknown as typeof withArea]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(await screen.findByText('Position read')).toBeInTheDocument();
    expect(screen.queryByText(/inside|outside/i)).not.toBeInTheDocument();
  });

  it('blocked location says so on the form, offers a new read, and the person can still send: it goes to the supervisor without a position', async () => {
    geo.getCurrentPosition.mockImplementation((_ok: PositionCallback, err: PositionErrorCallback) => err({ code: 1, message: 'denied' } as GeolocationPositionError));
    h.checkIn.mockResolvedValue({ status: 'pending', outcome: 'no_position', id: 'r2' });
    mount([withArea]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(await screen.findByText('Location blocked')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read position again' })).toBeInTheDocument();
    expect(screen.getByText('Slide to ask for approval')).toBeInTheDocument();
    expect(h.checkIn).not.toHaveBeenCalled();
    await slideToEnd();
    await waitFor(() => expect(h.checkIn).toHaveBeenCalledWith({ workOrderId: 'w1', crewId: 'c1', position: undefined, noPosition: true, photoPath: undefined }));
  });

  it('when the document does not allow geolocation it navigates once to /my?clockin=<work order> and does not read a position', async () => {
    allowGeolocation(false);
    mount([withArea]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/my?clockin=w1');
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
    expect(screen.queryByTestId('clock-in-form')).not.toBeInTheDocument();
  });

  it('the same one-time navigation covers a document that does not allow the camera, for a work order with no area too', async () => {
    allowGeolocation(true, false);
    mount([noArea]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/my?clockin=w2');
  });

  it('the navigation cannot loop: a second tap in a still-blocked document opens the form, where the blocked states are handled', async () => {
    allowGeolocation(false);
    mount([withArea]);
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    expect(assign).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId('clock-in-form')).toBeInTheDocument();
  });

  it('after the hard navigation the form opens once from ?clockin=<work order> in a document that allows both, and reads the position once', async () => {
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign, search: '?clockin=w1', pathname: '/my' } });
    mount([withArea]);
    expect(await screen.findByTestId('clock-in-form')).toBeInTheDocument();
    await screen.findByText('Inside the work area');
    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(h.checkIn).not.toHaveBeenCalled();
  });
});

/** AC-PCI-015 (#2705, #3237) — the decision queue renders nothing without requests; with one it shows the photo beside approve and reject (reason required). */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import enCrews from '@/public/locales/en/crews.json';
import idCrews from '@/public/locales/id/crews.json';

const h = vi.hoisted(() => ({ requests: vi.fn(), decide: vi.fn(), photoUrls: vi.fn(), desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => h.desktop }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({ phoneCheckInRepository: { requests: h.requests, decide: h.decide, photoUrls: h.photoUrls } }));
import { CheckInRequests } from './CheckInRequests';

const row = { id: 'r1', work_order_id: 'w1', work_order_title: 'Slab works', worker_name: 'Sari Dewi', crew_id: 'c1', crew_name: 'Crew 1',
  work_date: '2026-11-21', hours: 0, outcome: 'outside', distance_m: 222.4, accuracy_m: 10, checked_in_at: '2026-11-21T01:00:00Z',
  area_lat: -6.2, area_lng: 106.8, area_radius_m: 100, photo_path: 'o1/u1/a.jpg', rostered: true };
const row2 = { ...row, id: 'r2', worker_name: 'Budi Hadi', outcome: 'no_photo', photo_path: null, distance_m: 20, rostered: false };
const row3 = { ...row, id: 'r3', worker_name: 'Citra Ayu', outcome: 'no_position', distance_m: null, accuracy_m: null, photo_path: 'o1/u3/c.jpg' };

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><ToastProvider><CheckInRequests /></ToastProvider></QueryClientProvider>);
}
beforeEach(() => {
  vi.clearAllMocks(); h.desktop = true; h.decide.mockResolvedValue(undefined);
  h.photoUrls.mockImplementation(async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://signed/${p}`])));
});

describe('AC-PCI-015 check-in decision queue', () => {
  it('retries a failed request read and restores pending decisions', async () => {
    h.requests.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValue([row]);
    mount();
    await userEvent.click(await screen.findByRole('button', { name: /retry|try again/i }));
    expect(await screen.findAllByText(/Sari Dewi/)).not.toHaveLength(0);
  });
  it('renders nothing when no request waits', async () => {
    h.requests.mockResolvedValue([]);
    mount();
    await waitFor(() => expect(h.requests).toHaveBeenCalled());
    expect(screen.queryByText('Check-ins waiting for you')).not.toBeInTheDocument();
    expect(h.photoUrls).not.toHaveBeenCalled();
  });
  it('renders nothing when the database refuses the list (a person who cannot decide)', async () => {
    h.requests.mockRejectedValue(Object.assign(new Error('LIGHT_ACCOUNT'), { code: '42501' }));
    mount();
    await waitFor(() => expect(h.requests).toHaveBeenCalled());
    expect(screen.queryByText('Check-ins waiting for you')).not.toBeInTheDocument();
  });
  it('#3237 the open request shows the photo beside distance, limit, roster fact and the decision; there is no Hours column', async () => {
    h.requests.mockResolvedValue([row, row2]);
    mount();
    const photo = await screen.findByAltText(/Photo taken at clock-in by Sari Dewi/);
    expect(photo).toHaveAttribute('src', 'https://signed/o1/u1/a.jpg');
    expect(screen.getByRole('heading', { name: 'Check-ins waiting for you' })).toBeInTheDocument();
    expect(screen.getAllByText('122 m outside the area').length).toBeGreaterThan(0);   // 222 m from the centre, 100 m limit
    expect(screen.getByText('Limit 100 m, accuracy 10 m')).toBeInTheDocument();
    expect(screen.getByText('Yes, Crew 1')).toBeInTheDocument();
    expect(screen.queryByText('Hours')).not.toBeInTheDocument();
    expect(screen.getByTestId('checkin-finding')).toHaveTextContent(/Longest wait/);
    // The open request is its own named region, so a screen reader finds the photo and the decision.
    expect(within(screen.getByRole('region', { name: 'Check-in of Sari Dewi' })).getByRole('button', { name: 'Approve Sari' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Check-ins waiting for you' })).toHaveTextContent(/Check-ins waiting for you2/);   // the count follows the title once
  });
  it.each([
    ['inside', { distance_m: 20, accuracy_m: 12 }, 'Inside the area', 'Limit 100 m, accuracy 12 m'],
    ['outside', { distance_m: 240, accuracy_m: 12 }, '140 m outside the area', 'Limit 100 m, accuracy 12 m'],
    ['no position', { distance_m: null, accuracy_m: null, outcome: 'no_position' }, 'No position', 'Limit 100 m'],
    ['no area', { distance_m: null, accuracy_m: null, area_radius_m: null, area_lat: null, area_lng: null }, 'This work order has no check-in area yet', null],
  ])('the Position row states the position only (%s), never the waiting reason', async (_n, over, text, figures) => {
    h.requests.mockResolvedValue([{ ...row, outcome: 'no_photo', photo_path: null, rostered: false, ...over }]);
    mount();
    const dd = (await screen.findByText('Position')).nextElementSibling as HTMLElement;
    expect(dd).toHaveTextContent(text);
    expect(dd).not.toHaveTextContent(/No photo|roster/i);
    if (figures) expect(dd).toHaveTextContent(figures);
    else expect(dd.querySelector('span')).toBeNull();
  });
  it('signs only the open request photo and the next one, in one call', async () => {
    h.requests.mockResolvedValue([row, row2, row3]);
    mount();
    await screen.findByAltText(/Photo taken at clock-in by Sari Dewi/);
    expect(h.photoUrls).toHaveBeenCalledTimes(1);
    expect(h.photoUrls).toHaveBeenCalledWith(['o1/u1/a.jpg']);   // the next request has no photo: nothing more to sign, and the third is not signed
  });
  it('#3861 the photo box says it is loading, so an empty box is not read as a failed photo', async () => {
    let done: (urls: Record<string, string>) => void = () => undefined;
    h.photoUrls.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    h.requests.mockResolvedValue([row]);
    mount();
    expect(await screen.findByText('Loading photo…')).toBeInTheDocument();
    done({ 'o1/u1/a.jpg': 'https://signed/o1/u1/a.jpg' });
    expect(await screen.findByAltText(/Photo taken at clock-in by Sari Dewi/)).toBeInTheDocument();
    expect(screen.queryByText('Loading photo…')).not.toBeInTheDocument();
  });
  it('a request with no photo says so plainly', async () => {
    h.requests.mockResolvedValue([row2]);
    mount();
    expect(await screen.findByTestId('checkin-no-photo')).toHaveTextContent('No photo: the camera was blocked on their phone.');
    expect(screen.queryByAltText(/Photo taken/)).not.toBeInTheDocument();
  });
  it('a signed address that expired is asked for again once, not shown as a broken picture', async () => {
    h.requests.mockResolvedValue([row]);
    mount();
    fireEvent.error(await screen.findByAltText(/Photo taken at clock-in by Sari Dewi/));
    await waitFor(() => expect(h.photoUrls).toHaveBeenCalledTimes(2));
    fireEvent.error(screen.getByAltText(/Photo taken at clock-in by Sari Dewi/));
    await new Promise((r) => setTimeout(r, 50));
    expect(h.photoUrls).toHaveBeenCalledTimes(2);
  });
  it('approving sends the decision and the next request opens', async () => {
    h.requests.mockResolvedValueOnce([row, row2]).mockResolvedValue([row2]);
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Approve Sari' }));
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith('r1', true, null));
    expect(await screen.findByRole('button', { name: 'Approve Budi' })).toBeInTheDocument();
  });
  it('rejecting asks for a reason and sends it', async () => {
    h.requests.mockResolvedValue([row]);
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const reason = await screen.findByRole('textbox');
    await userEvent.type(reason, 'not on this job');
    await userEvent.click(screen.getAllByRole('button', { name: /reject/i }).at(-1) as HTMLElement);
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith('r1', false, 'not on this job'));
  });
  it('on a phone nothing opens until a row is tapped; the open request reads "Check-in 1 of 2" and Approve is at the bottom', async () => {
    h.desktop = false;
    h.requests.mockResolvedValue([row, row2]);
    mount();
    await screen.findByTestId('checkin-row-r1');
    expect(screen.queryByTestId('checkin-detail-phone')).not.toBeInTheDocument();
    expect(h.photoUrls).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('checkin-row-r1'));
    const detail = await screen.findByTestId('checkin-detail-phone');
    expect(within(detail).getByText('Check-in 1 of 2')).toBeInTheDocument();
    await userEvent.click(within(detail).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(h.decide).toHaveBeenCalledWith('r1', true, null));
  });
  it('English and Bahasa Indonesia carry the same check-in keys', () => {
    const en = Object.keys(enCrews.checkIn).sort();
    expect(en.length).toBeGreaterThan(10);
    expect(Object.keys(idCrews.checkIn).sort()).toEqual(en);
  });
});

/** PERF-3182 (#3014): which reads the phone home asks for, and when. Behaviour on screen is covered by MyHome.test.tsx. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/ui';

const h = vi.hoisted(() => ({ get: vi.fn(), deliveries: vi.fn(), myAbsence: vi.fn(), listPage: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', built_in_role: 'field_user' } }) }));
vi.mock('@/src/lib/repositories/myHome', () => ({
  myHomeRepository: { get: h.get, deliveries: h.deliveries, setTaskStatus: vi.fn(), seatReport: vi.fn(), myAbsence: h.myAbsence, reportAbsence: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { notification: { listPage: h.listPage, markRead: vi.fn() } } }));
vi.mock('@/src/lib/repositories/crews', () => ({ attendanceRepository: { record: vi.fn() } }));
vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({ phoneCheckInRepository: { checkIn: vi.fn() } }));
import MyHome from './MyHome';

const home = (workOrders: unknown[]) => ({ today: '2026-11-21', tasks: [], work_orders: workOrders, decider_role: null, issues: [] });
const wo = (myWorkerId: string | null) => ({ work_order_id: 'w1', title: 'Slab works', project_name: 'Site A', crew_id: 'c1', crew_name: 'Crew 1', my_worker_id: myWorkerId, is_controller: false });

function mount() {
  // the app's own client keeps a read fresh for a while (src/lib/queryClient.ts), so a section mounting later reuses it
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><ToastProvider><MyHome /></ToastProvider></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  h.deliveries.mockResolvedValue([]);
  h.myAbsence.mockResolvedValue(null);
  h.listPage.mockResolvedValue({ rows: [], nextCursor: null });
});

describe('phone home reads', () => {
  it('the notices read starts with the home read, not after it', async () => {
    h.get.mockReturnValue(new Promise(() => undefined)); // the home never answers in this test
    mount();
    await waitFor(() => expect(h.listPage).toHaveBeenCalledTimes(1));
    expect(h.get).toHaveBeenCalledTimes(1);
  });

  it('today\'s absence read starts with the home read, for the organisation\'s own today', async () => {
    h.get.mockReturnValue(new Promise(() => undefined));
    mount();
    await waitFor(() => expect(h.myAbsence).toHaveBeenCalledTimes(1));
    expect(h.myAbsence).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  });

  it('when the home names the same day, the absence section reuses that read', async () => {
    let answer: (v: unknown) => void = () => undefined;
    h.get.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    mount();
    await waitFor(() => expect(h.myAbsence).toHaveBeenCalledTimes(1));
    const day = h.myAbsence.mock.calls[0][0] as string;
    answer({ ...home([wo('pw1')]), today: day });
    await screen.findByRole('heading', { name: 'Not coming in today?' });
    expect(h.myAbsence).toHaveBeenCalledTimes(1);
  });

  it('a person with no crew record shows no absence section', async () => {
    h.get.mockResolvedValue(home([wo(null)]));
    mount();
    await screen.findByRole('heading', { name: 'Clock in' });
    expect(screen.queryByRole('heading', { name: 'Not coming in today?' })).not.toBeInTheDocument();
  });

  it('a person on a crew still has their absence read for today', async () => {
    h.get.mockResolvedValue(home([wo('pw1')]));
    mount();
    await screen.findByRole('heading', { name: 'Not coming in today?' });
    await waitFor(() => expect(h.myAbsence).toHaveBeenCalledWith('2026-11-21'));
  });
});

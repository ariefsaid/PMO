import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { CrewPunctuality as CrewPunctualityRow, LostTimeResult, PunctualityResult } from '@/src/lib/db/siteCheckpoints';

/** #2594 `/site-reports/crews` (FR-STC-040/041/060): the date-range gate, the missed-target crews with
 * their days, the lost-time-by-cause table with its total, and the empty/error/truncated states. */
const h = vi.hoisted(() => ({
  crews: { isPending: false, isError: false, error: null as unknown, refetch: vi.fn() },
  crewsData: { from: '2026-02-10', to: '2026-03-10', truncated: false, crews: [] as CrewPunctualityRow[] } as PunctualityResult,
  lost: { isPending: false, isError: false, error: null as unknown, refetch: vi.fn() },
  lostData: { from: '2026-02-10', to: '2026-03-10', total_minutes: 0, report_count: 0, rows: [] } as LostTimeResult,
  crewsEnabled: [] as boolean[],
  workOrders: [] as { id: string; number: string | null; title: string | null }[],
  workOrderIds: [] as string[],
  lostEnabled: [] as boolean[],
}));
vi.mock('@/src/hooks/useSiteCheckpoints', () => ({
  useCrewPunctuality: (_filter: unknown, enabled = true) => { h.crewsEnabled.push(enabled); return { ...h.crews, data: h.crewsData }; },
  usePunctualityWorkOrders: (ids: string[]) => { h.workOrderIds = ids; return { data: h.workOrders }; },
  useLostTimeByCause: (_filter: unknown, enabled = true) => { h.lostEnabled.push(enabled); return { ...h.lost, data: h.lostData }; },
}));

import CrewPunctuality from './CrewPunctuality';

const crew = (o: Partial<CrewPunctualityRow> = {}): CrewPunctualityRow => ({
  crew_id: 'c1', crew_name: 'Crew Alpha', days: 10, on_time: 7, share_on_time: 0.7,
  day_rows: [
    { work_date: '2026-03-02', work_order_id: 'w1', due_at: '2026-03-02T01:00:00Z', recorded_at: '2026-03-02T01:20:00Z', status: 'late', minutes_late: 20 },
    { work_date: '2026-03-03', work_order_id: 'w2', due_at: '2026-03-03T01:00:00Z', recorded_at: null, status: 'not_started', minutes_late: null },
    { work_date: '2026-03-04', work_order_id: 'w3', due_at: '2026-03-04T01:00:00Z', recorded_at: '2026-03-04T00:59:00Z', status: 'on_time', minutes_late: null },
  ],
  ...o,
});

const tree = () => <MemoryRouter><ToastProvider><CrewPunctuality /></ToastProvider></MemoryRouter>;
const view = () => render(tree());

beforeEach(() => {
  h.crews = { isPending: false, isError: false, error: null, refetch: vi.fn() };
  h.crewsData = { from: '2026-02-10', to: '2026-03-10', truncated: false, crews: [] };
  h.lost = { isPending: false, isError: false, error: null, refetch: vi.fn() };
  h.lostData = { from: '2026-02-10', to: '2026-03-10', total_minutes: 0, report_count: 0, rows: [] };
  h.crewsEnabled = [];
  h.workOrders = [];
  h.workOrderIds = [];
  h.lostEnabled = [];
});

describe('CrewPunctuality', () => {
  it('no crews in range shows the empty state', () => {
    view();
    expect(screen.getByText('No crew days in this range')).toBeInTheDocument();
  });

  it('renders inside the list page template', () => {
    view();
    expect(screen.getByTestId('list-page-header')).toHaveTextContent('Crews on time');
    expect(screen.getByTestId('list-page-header').closest('[data-slot="card"]')).not.toHaveClass('bg-transparent');
    expect(within(screen.getByTestId('list-page-header').parentElement as HTMLElement).getByTestId('crew-punctuality')).toBeInTheDocument();
  });

  it('lists each crew with its on-time share as a count of days, never an average of minutes', () => {
    h.crewsData = { ...h.crewsData, crews: [crew()] };
    view();
    const row = screen.getByTestId('crew-c1');
    expect(row).toHaveTextContent('Crew Alpha');
    expect(row).toHaveTextContent('7 of 10 days on time');
    expect(row).toHaveTextContent('70%');
  });

  it('names the missed days with their status, target time and minutes late, capped at five', () => {
    h.crewsData = { ...h.crewsData, crews: [crew({ day_rows: Array.from({ length: 7 }, (_, i) => ({ work_date: `2026-03-0${i + 1}`, work_order_id: `w${i}`, due_at: `2026-03-0${i + 1}T01:00:00Z`, recorded_at: null, status: i % 2 === 0 ? ('late' as const) : ('not_started' as const), minutes_late: i === 0 ? 20 : null })) })] };
    view();
    const row = screen.getByTestId('crew-c1');
    expect(row).toHaveTextContent('Late');
    expect(row).toHaveTextContent('Not started');
    expect(row).toHaveTextContent(/Target/);
    expect(row).toHaveTextContent('20 min late');
    expect(screen.getAllByRole('link', { name: 'Work order' })).toHaveLength(5);
  });

  it('#3861 each link names its work order by number and title, and reads only the days on screen', () => {
    h.crewsData = { ...h.crewsData, crews: [crew()] };
    h.workOrders = [{ id: 'w1', number: 'WO-0001', title: 'Slab works' }, { id: 'w2', number: null, title: 'Pipe racks' }];
    view();
    expect(screen.getByRole('link', { name: 'WO-0001 · Slab works' })).toHaveAttribute('href', '/work-orders/w1');
    expect(screen.getByRole('link', { name: 'Pipe racks' })).toHaveAttribute('href', '/work-orders/w2');
    expect(h.workOrderIds).toEqual(['w1', 'w2']);
  });

  it('on-time days are not listed as misses', () => {
    h.crewsData = { ...h.crewsData, crews: [crew({ days: 10, on_time: 10, share_on_time: 1, day_rows: [{ work_date: '2026-03-04', work_order_id: 'w3', due_at: '2026-03-04T01:00:00Z', recorded_at: '2026-03-04T00:59:00Z', status: 'on_time', minutes_late: null }] })] };
    view();
    expect(screen.getByTestId('crew-c1')).toHaveTextContent('10 of 10 days on time');
    expect(screen.queryByText('Late')).not.toBeInTheDocument();
    expect(screen.queryByText('Not started')).not.toBeInTheDocument();
  });

  it('the truncation note appears when the database capped the crew list', () => {
    h.crewsData = { ...h.crewsData, truncated: true, crews: [crew()] };
    view();
    expect(screen.getByText('Showing the first 200 crews, lowest share on time first.')).toBeInTheDocument();
  });

  it('a crews read failure surfaces the classifier headline with Retry', async () => {
    h.crews = { isPending: false, isError: true, error: new Error('boom'), refetch: vi.fn() };
    const user = userEvent.setup();
    view();
    expect(screen.getByText('Update failed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.crews.refetch).toHaveBeenCalledTimes(1);
  });

  it('lost time lists each cause with its duration and the total from the report count', () => {
    h.lostData = { from: '2026-02-10', to: '2026-03-10', total_minutes: 305, report_count: 4, rows: [
      { reason_id: 'r1', label: 'Rain', archived: false, minutes: 185 },
      { reason_id: 'r2', label: 'Permit delay', archived: true, minutes: 120 },
    ] };
    view();
    expect(screen.getByText('Rain')).toBeInTheDocument();
    expect(screen.getByText('Permit delay · Archived')).toBeInTheDocument();
    expect(screen.getByText('3h 05m')).toBeInTheDocument();
    expect(screen.getByText('2h 00m')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getByText('5h 05m')).toBeInTheDocument();
    expect(screen.getByText('From 4 reports')).toBeInTheDocument();
  });

  it('no idle time in range says so', () => {
    view();
    expect(screen.getByText('No idle time recorded in this range')).toBeInTheDocument();
  });

  it('a lost-time read failure surfaces the classifier headline with Retry', async () => {
    h.lost = { isPending: false, isError: true, error: new Error('boom'), refetch: vi.fn() };
    const user = userEvent.setup();
    view();
    expect(screen.getByText('Update failed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.lost.refetch).toHaveBeenCalledTimes(1);
  });

  it('an inverted or oversized range is refused in place and no query runs', async () => {
    const user = userEvent.setup();
    view();
    const from = screen.getByLabelText('From');
    await user.clear(from);
    await user.type(from, '2026-06-01');
    await user.type(screen.getByLabelText('To'), '2026-03-10');
    expect(screen.getByText('Choose a range of 1 to 92 days.')).toBeInTheDocument();
    expect(screen.queryByText('No crew days in this range')).not.toBeInTheDocument();
    expect(screen.queryByText('No idle time recorded in this range')).not.toBeInTheDocument();
  });

  it('a second press of Retry while the crews read is pending sends no extra request', async () => {
    h.crews = { isPending: false, isError: true, error: new Error('boom'), refetch: vi.fn() };
    const user = userEvent.setup();
    view();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await user.click(retry);
    await user.click(retry);
    expect(h.crews.refetch).toHaveBeenCalledTimes(1);
  });

  it('Retry keeps focus on the same button and shows busy copy while the crews read runs', async () => {
    h.crews = { isPending: false, isError: true, error: new Error('boom'), refetch: vi.fn() };
    const user = userEvent.setup();
    const ui = view();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await user.click(retry);
    h.crews = { isPending: true, isError: false, error: null, refetch: h.crews.refetch, isFetching: true } as typeof h.crews;
    ui.rerender(tree());
    expect(screen.getByRole('button', { name: 'Retry' })).toBe(retry);
    expect(retry).toHaveFocus();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.getByText('Update failed')).toBeInTheDocument();
  });

  it('lets the user retry again after a fast failure with no intermediate fetching render', async () => {
    const refetch = vi.fn().mockResolvedValue({ isError: true });
    h.crews = { isPending: false, isError: true, error: new Error('offline'), refetch };
    view();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await userEvent.click(retry);
    await userEvent.click(retry);
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it('Retry does nothing when the crews read is already fetching', async () => {
    h.crews = { isPending: false, isError: true, error: new Error('boom'), refetch: vi.fn(), isFetching: true } as typeof h.crews;
    const user = userEvent.setup();
    view();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.crews.refetch).not.toHaveBeenCalled();
  });

  it('a failed crews read keeps lost time and the chosen dates usable, and retries only crews', async () => {
    h.crews = { isPending: false, isError: true, error: new Error('boom'), refetch: vi.fn() };
    h.lostData = { from: '2026-02-10', to: '2026-03-10', total_minutes: 60, report_count: 1, rows: [{ reason_id: 'r1', label: 'Rain', archived: false, minutes: 60 }] };
    const user = userEvent.setup();
    view();
    expect(screen.getByText('Rain')).toBeInTheDocument();
    const from = screen.getByLabelText('From') as HTMLInputElement;
    const before = from.value;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.crews.refetch).toHaveBeenCalledTimes(1);
    expect(h.lost.refetch).not.toHaveBeenCalled();
    expect(screen.getByText('Rain')).toBeInTheDocument();
    expect(from.value).toBe(before);
  });

  it('a failed lost-time read keeps the crew list usable, and its Retry reloads only lost time', async () => {
    h.crewsData = { ...h.crewsData, crews: [crew()] };
    h.lost = { isPending: false, isError: true, error: new Error('boom'), refetch: vi.fn() };
    const user = userEvent.setup();
    view();
    expect(screen.getByTestId('crew-c1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.lost.refetch).toHaveBeenCalledTimes(1);
    expect(h.crews.refetch).not.toHaveBeenCalled();
    expect(screen.getByTestId('crew-c1')).toBeInTheDocument();
  });

  it('an invalid range starts no crews or lost-time read', async () => {
    const user = userEvent.setup();
    view();
    expect(h.crewsEnabled.at(-1)).toBe(true);
    expect(h.lostEnabled.at(-1)).toBe(true);
    await user.clear(screen.getByLabelText('From'));
    await user.type(screen.getByLabelText('From'), '2026-06-01');
    expect(h.crewsEnabled.at(-1)).toBe(false);
    expect(h.lostEnabled.at(-1)).toBe(false);
  });
});

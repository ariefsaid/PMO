/** PERF-3182 (#3014): the Foreman's roster asks for the people the tick form will list in the same moment as the roster itself. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

type Read = { isFetched?: boolean; isPending: boolean; isError: boolean; isFetching: boolean; data: unknown; refetch: ReturnType<typeof vi.fn> };
const h = vi.hoisted(() => ({
  asked: [] as string[],
  roster: null as unknown as Read,
  day: null as unknown as Read,
}));
const read = (over: Partial<Read> = {}): Read => ({ isPending: false, isError: false, isFetching: false, data: undefined, refetch: vi.fn(), ...over });
const okRoster = [{ crew_id: 'c1', name: 'Crew' }];

vi.mock('@/src/hooks/useCrews', () => ({
  useWorkOrderRoster: (id: string) => id === 'ready' ? read({ data: okRoster }) : h.roster,
  useAttendanceDay: (id: string) => id === 'ready' ? read({ data: [] }) : h.day,
  useCrewPlacementsOn: (date: string, enabled = true) => { h.asked.push(`placements ${date} ${enabled}`); return { data: undefined, isPending: true }; },
}));
vi.mock('@/pages/crews/AttendanceTick', () => ({ TickForm: () => <div data-testid="tick-form" /> }));
import { CrewRoster } from './CrewRoster';

const wo = (id: string, controller: boolean) => ({ work_order_id: id, title: id, project_name: 'P', crew_id: 'c1', crew_name: 'Crew', my_worker_id: 'w', is_controller: controller });
const DATE = '2026-11-21';

beforeEach(() => {
  h.asked.length = 0;
  h.roster = read({ isPending: true, data: undefined });
  h.day = read({ isPending: true, data: undefined });
});

describe('CrewRoster reads', () => {
  it('asks for the day\'s placements while the roster and attendance are still loading', () => {
    render(<CrewRoster today={DATE} workOrders={[wo('a', true), wo('b', true), wo('c', false)]} />);
    expect(h.asked.length).toBeGreaterThan(0);
    expect(new Set(h.asked)).toEqual(new Set([`placements ${DATE} true`]));
  });
});

describe('CrewRoster failures name the failed read and retry only that read', () => {
  it('shows the roster message and retries only the roster when only the roster failed', () => {
    h.roster = read({ isError: true, data: undefined });
    h.day = read({ data: [] });
    render(<CrewRoster today={DATE} workOrders={[wo('a', true)]} />);
    expect(screen.getByText('The crew roster could not be loaded.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.roster.refetch).toHaveBeenCalledTimes(1);
    expect(h.day.refetch).not.toHaveBeenCalled();
  });

  it('shows the attendance message and retries only attendance when only attendance failed', () => {
    h.roster = read({ data: okRoster });
    h.day = read({ isError: true, data: undefined });
    render(<CrewRoster today={DATE} workOrders={[wo('a', true)]} />);
    expect(screen.getByText("Today's attendance could not be loaded.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.day.refetch).toHaveBeenCalledTimes(1);
    expect(h.roster.refetch).not.toHaveBeenCalled();
  });

  it('shows the combined message and retries both idle reads when both failed', () => {
    h.roster = read({ isError: true, data: undefined });
    h.day = read({ isError: true, data: undefined });
    render(<CrewRoster today={DATE} workOrders={[wo('a', true)]} />);
    expect(screen.getByText("The crew roster or today's attendance could not be loaded.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.roster.refetch).toHaveBeenCalledTimes(1);
    expect(h.day.refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps Retry on screen while the failed read runs and sends no extra request on a second activation', () => {
    const rosterRefetch = vi.fn();
    h.roster = read({ isError: true, data: undefined, refetch: rosterRefetch });
    h.day = read({ data: [] });
    const { rerender } = render(<CrewRoster today={DATE} workOrders={[wo('a', true)]} />);
    const retry = screen.getByRole('button', { name: /retry/i });
    fireEvent.click(retry);
    expect(rosterRefetch).toHaveBeenCalledTimes(1);
    h.roster = read({ isError: true, isFetching: true, data: undefined, refetch: rosterRefetch });
    rerender(<CrewRoster today={DATE} workOrders={[wo('a', true)]} />);
    expect(screen.getByRole('button', { name: /trying again/i })).toBe(retry);
    fireEvent.click(retry);
    expect(rosterRefetch).toHaveBeenCalledTimes(1);
    expect(h.day.refetch).not.toHaveBeenCalled();
  });

  it('keeps a different crew editable and Retry focused while the failed day reloads', () => {
    const tree = () => <CrewRoster today={DATE} workOrders={[wo('ready', true), wo('b', true)]} />;
    h.roster = read({ data: okRoster });
    h.day = read({ isError: true });
    const { rerender } = render(tree());
    const healthy = screen.getByTestId('tick-form');
    const retry = screen.getByRole('button', { name: /retry/i });
    retry.focus();
    fireEvent.click(retry);
    h.day = { ...h.day, isError: false, isFetched: true, isPending: true, isFetching: true };
    rerender(tree());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(healthy).toBeInTheDocument();
    fireEvent.click(retry);
    expect(h.day.refetch).toHaveBeenCalledTimes(1);
    h.day = read({ data: [] });
    rerender(tree());
    expect(screen.getAllByTestId('tick-form')).toHaveLength(2);
    expect(healthy).toBeInTheDocument();
  });

  it('shows both tick forms when both orders are ready', () => {
    h.roster = read({ data: okRoster });
    h.day = read({ data: [] });
    render(<CrewRoster today={DATE} workOrders={[wo('a', true), wo('b', true)]} />);
    expect(screen.getAllByTestId('tick-form')).toHaveLength(2);
  });

  it('shows the recovered order after its roster arrives', () => {
    h.roster = read({ isError: true, data: undefined });
    h.day = read({ data: [] });
    const { rerender } = render(<CrewRoster today={DATE} workOrders={[wo('a', true)]} />);
    expect(screen.queryByTestId('tick-form')).toBeNull();
    h.roster = read({ data: okRoster });
    rerender(<CrewRoster today={DATE} workOrders={[wo('a', true)]} />);
    expect(screen.getByTestId('tick-form')).toBeTruthy();
  });
});

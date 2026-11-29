/** PERF-3182 (#3014): the Foreman's roster asks for the people the tick form will list in the same moment as the roster itself. */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const h = vi.hoisted(() => ({ asked: [] as string[] }));
vi.mock('@/src/hooks/useCrews', () => ({
  useWorkOrderRoster: () => ({ isPending: true, isError: false, data: undefined, refetch: vi.fn() }),
  useAttendanceDay: () => ({ isPending: true, isError: false, data: undefined, refetch: vi.fn() }),
  useCrewPlacementsOn: (date: string, enabled = true) => { h.asked.push(`placements ${date} ${enabled}`); return { data: undefined, isPending: true }; },
}));
vi.mock('@/pages/crews/AttendanceTick', () => ({ TickForm: () => null }));
import { CrewRoster } from './CrewRoster';

const wo = (id: string, controller: boolean) => ({ work_order_id: id, title: id, project_name: 'P', crew_id: 'c1', crew_name: 'Crew', my_worker_id: 'w', is_controller: controller });

describe('CrewRoster reads', () => {
  it('asks for the day\'s placements while the roster and attendance are still loading', () => {
    render(<CrewRoster today="2026-11-21" workOrders={[wo('a', true), wo('b', true), wo('c', false)]} />);
    expect(h.asked.length).toBeGreaterThan(0);
    expect(new Set(h.asked)).toEqual(new Set(['placements 2026-11-21 true']));
  });
});

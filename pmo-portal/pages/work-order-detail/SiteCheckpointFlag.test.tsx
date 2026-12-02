import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

/**
 * #2594 FR-STC-031 / AC-STC-008: the work order is flagged while any of today's checkpoints is late.
 * #3249: the flag is derived from the day the page already lists — the same query and day as the checkpoints
 * section — so it costs no second read.
 */
const h = vi.hoisted(() => ({
  rows: [] as Array<{ state: string }> | undefined,
  calls: [] as Array<[string | undefined, string | undefined]>,
}));
vi.mock('@/src/hooks/useSiteCheckpoints', () => ({
  useDayCheckpoints: (workOrderId: string | undefined, date: string | undefined) => {
    h.calls.push([workOrderId, date]);
    return { data: h.rows, isPending: h.rows === undefined, isError: false, refetch: vi.fn() };
  },
}));

import { SiteCheckpointFlag } from './SiteCheckpointFlag';
import { checkpointToday } from '../siteReports/checkpointTime';

const view = () => render(<MemoryRouter><SiteCheckpointFlag workOrderId="w1" /></MemoryRouter>);

beforeEach(() => { h.rows = []; h.calls = []; });

describe('SiteCheckpointFlag (#2594, #3249)', () => {
  it('flags the day whose own checkpoint row is late, and links to the crews board', () => {
    h.rows = [{ state: 'on_time' }, { state: 'late' }];
    view();
    expect(screen.getByTestId('wo-checkpoint-flag')).toHaveTextContent('Checkpoint late today');
    expect(screen.getByRole('link', { name: 'See crews' })).toHaveAttribute('href', '/site-reports/crews');
  });

  it('reads the same day the checkpoints section shows, once — no separate flag read', () => {
    h.rows = [];
    view();
    expect(h.calls).toEqual([['w1', checkpointToday()]]);
  });

  it('shows nothing while the day is on time, still inside its grace, or not loaded yet', () => {
    h.rows = [{ state: 'on_time' }, { state: 'pending' }];
    const view1 = view();
    expect(screen.queryByTestId('wo-checkpoint-flag')).toBeNull();
    view1.unmount();
    h.rows = undefined;
    view();
    expect(screen.queryByTestId('wo-checkpoint-flag')).toBeNull();
  });
});

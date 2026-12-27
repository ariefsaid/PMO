import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * #3803: the correction list reads the newest 100 approved weeks of the window and stops there. A full list says so,
 * because nothing else on the screen shows that older weeks exist. A shorter list shows no note.
 */
const h = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>> }));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useReopenableApprovedTimesheets: () => ({ data: h.rows, isPending: false, isError: false }),
  useTimesheetMutations: () => ({
    reopenApproved: { mutate: vi.fn(), isPending: false },
    attestNoErpDocument: { mutate: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));

import { ReopenableApprovedSection } from './ReopenableApprovedSection';
import { REOPENABLE_PAGE_LIMIT } from '@/src/lib/db/timesheetTransition';

const sheets = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: `t${i}`, week_start_date: '2026-12-07', owner: { full_name: `Person ${i}` }, mirror: null, pushCommandState: null, entries: [],
}));

const show = () => render(<MemoryRouter><ToastProvider><ReopenableApprovedSection hasPending={false} /></ToastProvider></MemoryRouter>);

describe('the correction list of approved weeks', () => {
  it('says that older weeks are not listed when the list is full', () => {
    h.rows = sheets(REOPENABLE_PAGE_LIMIT);
    show();
    expect(screen.getByTestId('reopenable-cut-note')).toHaveTextContent(String(REOPENABLE_PAGE_LIMIT));
  });

  it('shows no note below the limit', () => {
    h.rows = sheets(REOPENABLE_PAGE_LIMIT - 1);
    show();
    expect(screen.queryByTestId('reopenable-cut-note')).toBeNull();
  });
});

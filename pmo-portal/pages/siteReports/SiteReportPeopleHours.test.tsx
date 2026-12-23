import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { setActiveLocale, resetActiveLocale } from '@/src/lib/locale/activeLocale';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ReportDayHours } from '@/src/lib/db/attendanceSecondRecords';

/** AC-PAY-009 the site report lists each worker's hours and lets the right person add a second record or decide. */
const h = vi.hoisted(() => ({
  data: null as unknown,
  pending: false,
  enter: vi.fn(),
  decide: vi.fn(),
}));
vi.mock('@/src/hooks/useAttendanceSecondRecords', () => ({
  useReportDayHours: () => ({ data: h.data, isPending: h.pending, isError: false, refetch: vi.fn() }),
  useSecondRecordMutations: () => ({ enter: { mutate: h.enter, isPending: false }, decide: { mutate: h.decide, isPending: false } }),
}));

import SiteReportPeopleHours from './SiteReportPeopleHours';

const worker = (over: Record<string, unknown> = {}) => ({
  workerId: 'w1', name: 'Budi', undecided: false, mine: false, own: false,
  day: { status: 'present', hours: 8, overtimeHours: null, source: 'roster_tick' }, second: null, ...over,
});
const view = (data: Partial<ReportDayHours>, expanded = false) => {
  h.data = { detail: true, mayEnter: false, mayDecide: false, workers: [], ...data };
  const result = render(<ToastProvider><SiteReportPeopleHours reportId="r1" workOrderId="wo1" workDate="2026-11-03" /></ToastProvider>);
  // The table is folded under its total unless a day needs a decision; open it for the row checks.
  if (!expanded) { const show = screen.queryByRole('button', { name: 'Show' }); if (show) fireEvent.click(show); }
  return result;
};
/** A worker's table row (the name cell carries the test id; the row is its table row). */
const rowOf = (id: string) => screen.getByTestId(`dsr-people-row-${id}`).closest('tr') as HTMLElement;
beforeEach(() => { h.pending = false; h.enter.mockReset(); h.decide.mockReset(); });

describe('SiteReportPeopleHours', () => {
  it('shows nothing to a role that gets no detail (it keeps the total)', () => {
    view({ detail: false });
    expect(screen.queryByTestId('dsr-people-hours')).toBeNull();
  });
  it('lists each worker with the standing hours and where they came from', () => {
    view({ workers: [worker(), worker({ workerId: 'w2', name: 'Sari', day: null })] });
    expect(rowOf('w1')).toHaveTextContent('Budi');
    expect(rowOf('w1')).toHaveTextContent('8 h');
    expect(rowOf('w1')).toHaveTextContent('Site report');
    expect(rowOf('w2')).toHaveTextContent('No hours recorded');
  });
  it('folds the table under its total, and Show opens it', async () => {
    const user = userEvent.setup();
    view({ workers: [worker(), worker({ workerId: 'w2', name: 'Sari', day: { status: 'present', hours: 4, overtimeHours: null, source: 'roster_tick' } })] }, true);
    expect(screen.getByTestId('dsr-people-total')).toHaveTextContent('Total 12 h, 2 people');
    expect(screen.queryByRole('table')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByRole('columnheader', { name: 'Source' })).toBeInTheDocument();
  });
  it('says who adds the rows when nobody is rostered', () => {
    view({ workers: [] });
    expect(screen.getByText(/No one is rostered on this work order/)).toBeInTheDocument();
  });
  it('flags a disagreement and shows the second record beside the standing figure', () => {
    view({ mayDecide: true, workers: [worker({ undecided: true, second: { status: 'present', hours: 5, overtimeHours: null, note: 'survey', standing: null, decidedAt: null, decisionReason: null } })] });
    const row = rowOf('w1');
    expect(within(row).getByRole('status')).toHaveTextContent('The two records differ');
    expect(row).toHaveTextContent('5 h');
    expect(within(row).getByRole('button', { name: 'Decide' })).toBeEnabled();
  });
  it('disables Decide and says why for a role that does not decide', () => {
    view({ mayDecide: false, workers: [worker({ undecided: true, second: { status: 'present', hours: 5, overtimeHours: null, note: null, standing: null, decidedAt: null, decisionReason: null } })] });
    const row = rowOf('w1');
    expect(within(row).getByRole('button', { name: 'Decide' })).toBeDisabled();
    expect(row).toHaveTextContent('Your role does not decide which hours stand.');
  });
  it('disables Decide for the person who recorded one of the figures, and says so', () => {
    view({ mayDecide: true, workers: [worker({ undecided: true, mine: true, second: { status: 'present', hours: 5, overtimeHours: null, note: null, standing: null, decidedAt: null, decisionReason: null } })] });
    const row = rowOf('w1');
    expect(within(row).getByRole('button', { name: 'Decide' })).toBeDisabled();
    expect(row).toHaveTextContent('You recorded one of these figures. Someone else decides.');
  });
  it('1932 on the viewer\'s own working day: no second record to add, and Decide says someone else decides', () => {
    view({ mayEnter: true, mayDecide: true, workers: [worker({ undecided: true, own: true, second: { status: 'present', hours: 5, overtimeHours: null, note: null, standing: null, decidedAt: null, decisionReason: null } })] });
    const row = rowOf('w1');
    expect(within(row).getByRole('button', { name: 'Decide' })).toBeDisabled();
    expect(row).toHaveTextContent('This is your own working day. Someone else decides.');
    expect(within(row).queryByRole('button', { name: 'Add second record' })).toBeNull();
  });
  it('sends the chosen side with its reason', async () => {
    const user = userEvent.setup();
    view({ mayDecide: true, workers: [worker({ undecided: true, second: { status: 'present', hours: 5, overtimeHours: null, note: null, standing: null, decidedAt: null, decisionReason: null } })] });
    await user.click(screen.getByRole('button', { name: 'Decide' }));
    await user.selectOptions(screen.getByRole('combobox', { name: /Which figure stands/ }), 'second');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(h.decide).not.toHaveBeenCalled();
    expect(screen.getByText('Say why this figure stands.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Why this figure stands/), 'Survey sheet is signed');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(h.decide).toHaveBeenCalledWith({ workerId: 'w1', workOrderId: 'wo1', workDate: '2026-11-03', stand: 'second', reason: 'Survey sheet is signed' }, expect.anything());
  });
  it('F8-3 no figure is pre-chosen: a reason alone does not decide, the manager must choose which figure stands', async () => {
    const user = userEvent.setup();
    view({ mayDecide: true, workers: [worker({ undecided: true, second: { status: 'present', hours: 5, overtimeHours: null, note: null, standing: null, decidedAt: null, decisionReason: null } })] });
    await user.click(screen.getByRole('button', { name: 'Decide' }));
    expect(screen.getByRole('combobox', { name: /Which figure stands/ })).toHaveValue('');
    await user.type(screen.getByLabelText(/Why this figure stands/), 'Because');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(h.decide).not.toHaveBeenCalled();
    expect(screen.getByText('Choose which figure stands.')).toBeInTheDocument();
  });
  it('a surveyor adds a second record with hours', async () => {
    const user = userEvent.setup();
    view({ mayEnter: true, workers: [worker()] });
    await user.click(screen.getByRole('button', { name: 'Actions for Budi' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Add second record' }));
    await user.click(screen.getByRole('button', { name: 'Save second record' }));
    expect(h.enter).not.toHaveBeenCalled();
    expect(screen.getByText('Enter hours from 0 to 24.')).toBeInTheDocument();
    await user.type(within(screen.getByRole('dialog')).getAllByRole('textbox')[0], '5');
    await user.click(screen.getByRole('button', { name: 'Save second record' }));
    expect(h.enter).toHaveBeenCalledWith({ workOrderId: 'wo1', workDate: '2026-11-03', rows: [{ worker_id: 'w1', status: 'present', hours: 5, overtime_hours: null, note: null }] }, expect.anything());
  });
  describe('hours are read in the viewer convention', () => {
    const base: [string, number | null][] = [['7.5', 7.5], ['7,5', 7.5], ['1.250', 1.25], ['25', null], ['abc', null], ['', null]];
    const cases: [string, string, number | null][] = (['id', 'en'] as const).flatMap((loc) => base.map(([typed, sent]) => [loc, typed, sent] as [string, string, number | null]));
    const shownIn = (loc: string, typed: string) => (loc === 'id' ? typed.replace('.', ',') : typed.replace(',', '.'));
    const open = async (user: ReturnType<typeof userEvent.setup>) => {
      view({ mayEnter: true, workers: [worker()] });
      await user.click(screen.getByRole('button', { name: 'Actions for Budi' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Add second record' }));
      return within(screen.getByRole('dialog')).getAllByRole('textbox');
    };
    it.each(cases)('%s: hours "%s" sends %s', async (loc, typed, sent) => {
      if (loc === 'id') setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
      try {
        const user = userEvent.setup();
        const [hoursBox] = await open(user);
        if (typed) await user.type(hoursBox, typed);
        expect(hoursBox).toHaveValue(typed);
        await user.tab();
        expect(hoursBox).toHaveValue(sent === null ? typed : shownIn(loc, String(sent)));
        await user.click(screen.getByRole('button', { name: 'Save second record' }));
        if (sent === null) {
          expect(h.enter).not.toHaveBeenCalled();
          expect(within(screen.getByRole('dialog')).getAllByText('Enter hours from 0 to 24.').length).toBeGreaterThan(0);
          return;
        }
        expect(h.enter).toHaveBeenCalledWith(expect.objectContaining({ rows: [{ worker_id: 'w1', status: 'present', hours: sent, overtime_hours: null, note: null }] }), expect.anything());
      } finally { resetActiveLocale(); }
    });
    it.each(cases)('%s: overtime "%s" sends %s (blank sends none)', async (loc, typed, sent) => {
      if (loc === 'id') setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
      try {
        const user = userEvent.setup();
        const [hoursBox, overtimeBox] = await open(user);
        await user.type(hoursBox, '8');
        if (typed) await user.type(overtimeBox, typed);
        await user.tab();
        if (sent !== null) expect(overtimeBox).toHaveValue(shownIn(loc, String(sent)));
        await user.click(screen.getByRole('button', { name: 'Save second record' }));
        if (sent === null && typed !== '') { expect(h.enter).not.toHaveBeenCalled(); return; }
        expect(h.enter).toHaveBeenCalledWith(expect.objectContaining({ rows: [{ worker_id: 'w1', status: 'present', hours: 8, overtime_hours: typed === '' ? null : sent, note: null }] }), expect.anything());
      } finally { resetActiveLocale(); }
    });
  });
  it('a table that opened for a decision stays open once the decision is saved, so the manager sees the result', () => {
    const second = { status: 'present', hours: 5, overtimeHours: null, note: null, standing: null, decidedAt: null, decisionReason: null };
    const { rerender } = view({ mayDecide: true, workers: [worker({ undecided: true, second })] }, true);
    expect(screen.getByTestId('dsr-people-row-w1')).toBeInTheDocument();
    h.data = { detail: true, mayEnter: false, mayDecide: true, workers: [worker({ second: { ...second, standing: 'second', decidedAt: '2026-11-04', decisionReason: 'signed' } })] };
    rerender(<ToastProvider><SiteReportPeopleHours reportId="r1" workOrderId="wo1" workDate="2026-11-03" /></ToastProvider>);
    expect(rowOf('w1')).toHaveTextContent('Second record stands (signed)');
    expect(screen.getByRole('button', { name: 'Hide' })).toBeInTheDocument();
  });
  it('offers no second record on a decided day, and shows who stood', () => {
    view({ mayEnter: true, workers: [worker({ second: { status: 'present', hours: 5, overtimeHours: null, note: null, standing: 'second', decidedAt: '2026-11-04', decisionReason: 'signed' } })] });
    const row = rowOf('w1');
    expect(within(row).queryByRole('button', { name: 'Add second record' })).toBeNull();
    expect(row).toHaveTextContent('Second record stands (signed)');
  });
  it('F8-2 a decided day says who decided it and when', () => {
    view({ mayEnter: true, workers: [worker({ second: { status: 'present', hours: 5, overtimeHours: null, note: null, standing: 'second', decidedAt: '2026-11-04T08:30:00Z', decidedByName: 'Mira Manager', decisionReason: 'signed' } })] });
    const row = rowOf('w1');
    expect(row).toHaveTextContent('Second record stands (signed) · Mira Manager · 4 Nov');
  });
});

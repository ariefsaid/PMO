import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';

/** #2596 AC-DSF-018 (off = invisible) and FR-DSF-008 (a day worked without a record is flagged on the work-order page). */
const h = vi.hoisted(() => ({ enabled: false, role: 'Engineer', days: [] as unknown[], args: [] as unknown[][], createDay: vi.fn(), pending: false }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.enabled, isPending: false }) }));
vi.mock('@/src/hooks/useSafetyDays', () => ({
  useSafetyWorkOrderDays: (...a: unknown[]) => ({ data: (h.args.push(a), h.pending ? undefined : h.days), isPending: h.pending, isError: false, refetch: vi.fn() }),
  useSafetyMutations: () => ({ createDay: { mutateAsync: h.createDay, isPending: false } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { SafetySection, SafetyTodayLink } from './SafetySection';
import { formatCalendarDayInTimeZone } from '@/src/lib/format';
import { getActiveLocale, resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';

const auth = { currentUser: { id: 'u1', org_id: 'o1' } } as never;
const Address: React.FC = () => { const l = useLocation(); return <output data-testid="address">{l.pathname + l.search}</output>; };
const renderIt = () => render(
  <QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={auth}><ToastProvider><MemoryRouter>
    <SafetySection workOrderId="w1" projectManagerId="pm1" status="Issued" /><Address />
  </MemoryRouter></ToastProvider></AuthContext.Provider></QueryClientProvider>);
beforeEach(() => { h.createDay.mockReset(); h.pending = false; h.enabled = false; h.role = 'Engineer'; h.days = []; h.args = []; });

describe('#1126 the day is the organisation\'s, not the browser\'s', () => {
  it('lists the last 30 days up to the organisation\'s today, and the today link asks for that day', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-25T18:00:00Z'));
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    h.enabled = true;
    try {
      renderIt();
      expect(h.args).toContainEqual(['w1', '2026-10-28', '2026-11-26', true]);
      h.args = [];
      render(<QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={auth}><ToastProvider><MemoryRouter>
        <SafetyTodayLink workOrderId="w1" projectManagerId="pm1" status="Issued" /></MemoryRouter></ToastProvider></AuthContext.Provider></QueryClientProvider>);
      expect(h.args).toContainEqual(['w1', '2026-11-26', '2026-11-26', true]);
    } finally { resetActiveLocale(); vi.useRealTimers(); }
  });
});

describe('SafetySection', () => {
  it('is omitted when rendered outside the app providers (an isolated page test)', () => {
    h.enabled = true;
    render(<MemoryRouter><SafetySection workOrderId="w1" projectManagerId="pm1" status="Issued" /></MemoryRouter>);
    expect(screen.queryByTestId('safety-section')).toBeNull();
  });

  it('AC-DSF-018 renders nothing while the organisation has safety records off', () => {
    renderIt();
    expect(screen.queryByTestId('safety-section')).toBeNull();
    expect(screen.queryByText('Daily safety records')).toBeNull();
    expect(screen.queryByTestId('safety-days')).toBeNull();
  });

  it('FR-DSF-008 flags a day workers were present without a safety record, and a complete one', () => {
    h.enabled = true;
    h.days = [
      { work_date: '2026-03-12', day_id: null, status: null, version: null, workers_present: 3, missing: ['safety_record'], complete: false },
      { work_date: '2026-03-10', day_id: 'd1', status: 'locked', version: 1, workers_present: 2, missing: [], complete: true },
    ];
    renderIt();
    const rows = screen.getAllByTestId('safety-day-row');
    expect(rows[0]).toHaveTextContent('Worked without a safety record');
    expect(rows[0]).toHaveTextContent('3 present');
    expect(rows[1]).toHaveAttribute('data-complete', 'yes');
    expect(rows[1]).toHaveTextContent('Complete');
  });

  it('shows a locked day with what is missing', () => {
    h.enabled = true;
    h.days = [{ work_date: '2026-03-10', day_id: 'd1', status: 'locked', version: 1, workers_present: 2, missing: ['toolbox_talk_photo'], complete: false }];
    renderIt();
    expect(screen.getByTestId('safety-day-row')).toHaveTextContent('Missing: Toolbox talk photo');
  });

  it('offers recording only to a role that may enter', () => {
    h.enabled = true; h.role = 'Finance';
    renderIt();
    expect(screen.queryByTestId('safety-new-day')).toBeNull();
    h.role = 'Engineer';
    renderIt();
    expect(screen.getByTestId('safety-new-day')).toBeInTheDocument();
  });
});

describe('recording a safety day for a date after today', () => {
  it('keeps the button on; a press shows the message at the field, focuses it and starts nothing', async () => {
    h.enabled = true; h.role = 'Engineer';
    renderIt();
    const date = screen.getByLabelText('Date');
    fireEvent.change(date, { target: { value: '2099-01-01' } });
    const record = screen.getByTestId('safety-new-day');
    expect(record).toBeEnabled();
    fireEvent.click(record);
    expect(h.createDay).not.toHaveBeenCalled();
    expect(screen.getAllByText('The date cannot be after today.').length).toBeGreaterThan(0);
    await waitFor(() => expect(date).toHaveFocus());
  });
});

describe('#3858 the way in opens the day and saves nothing', () => {
  it('Record safety day opens the page for the chosen date', () => {
    h.enabled = true;
    renderIt();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-03-09' } });
    fireEvent.click(screen.getByTestId('safety-new-day'));
    expect(screen.getByTestId('address')).toHaveTextContent('/safety-days/new?workOrder=w1&date=2026-03-09');
    expect(h.createDay).not.toHaveBeenCalled();
  });

  it('Record on a worked day opens the page for that day', () => {
    h.enabled = true;
    h.days = [{ work_date: '2026-03-12', day_id: null, status: null, version: null, workers_present: 3, missing: ['safety_record'], complete: false }];
    renderIt();
    fireEvent.click(screen.getByRole('button', { name: 'Record' }));
    expect(screen.getByTestId('address')).toHaveTextContent('/safety-days/new?workOrder=w1&date=2026-03-12');
    expect(h.createDay).not.toHaveBeenCalled();
  });
});

describe('SafetyTodayLink', () => {
  const today = formatCalendarDayInTimeZone(new Date(), getActiveLocale().timezone);
  const renderLink = () => render(
    <QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={auth}><ToastProvider><MemoryRouter>
      <SafetyTodayLink workOrderId="w1" projectManagerId="pm1" status="Issued" />
    </MemoryRouter></ToastProvider></AuthContext.Provider></QueryClientProvider>);

  it('AC-SD-003 puts today\'s safety record one tap from the work-order top, and omits it while safety is off', () => {
    renderLink();
    expect(screen.queryByTestId('safety-today')).toBeNull();
    h.enabled = true;
    h.days = [{ work_date: today, day_id: 'd9', status: 'draft', version: 1, workers_present: 0, missing: [], complete: false }];
    renderLink();
    expect(screen.getByTestId('safety-today')).toHaveTextContent("Safety today");
    expect(screen.getByTestId('safety-today-open')).toHaveTextContent("Safety today");
  });

  it.each([
    ['Not started', [], `/safety-days/new?workOrder=w1&date=${today}`],
    ['Draft', [{ work_date: today, day_id: 'd9', status: 'draft', version: 1, workers_present: 0, missing: [], complete: false }], '/safety-days/d9'],
    ['Locked', [{ work_date: today, day_id: 'd9', status: 'locked', version: 1, workers_present: 0, missing: [], complete: true }], '/safety-days/d9'],
  ])('#3858 shows the state %s beside one blue link that opens the day', (state, days, href) => {
    h.enabled = true;
    h.days = days;
    renderLink();
    expect(screen.getByTestId('safety-today')).not.toHaveAttribute('data-slot', 'card');
    const link = screen.getByRole('link', { name: `Safety today: ${state}` });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveClass('text-primary-text', 'font-medium', 'max-sm:min-h-11');
    expect(screen.getByText(state)).toBeVisible();
  });

  it('#3858 claims no state before the day is known', () => {
    h.enabled = true; h.pending = true;
    renderLink();
    expect(screen.getByRole('link', { name: 'Safety today' })).toBeInTheDocument();
    expect(screen.queryByText('Not started')).not.toBeInTheDocument();
  });
});

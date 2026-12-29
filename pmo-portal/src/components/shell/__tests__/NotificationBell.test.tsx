/**
 * NotificationBell — AC-AAN-032..035, NFR-AAN-A11Y-001..003.
 *
 * Own component, own query (REC-3 — no `notificationCount` prop; the bell owns its
 * unread-count + inbox query against the notifications DAL). Mocks `@/src/lib/db/notifications`
 * (`listUnreadCount`/`listNotifications`/`markNotificationRead`) — no DB access in this test.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';

const mockNavigate = vi.fn();
vi.mock('react-router', async (importOriginal) => {
  const real = await importOriginal<typeof import('react-router')>();
  return { ...real, useNavigate: () => mockNavigate };
});

const openRun = vi.fn();
vi.mock('@/src/lib/agent/runtime/AgentRuntimeContext', () => ({
  useAgentRuntimeContext: () => ({ openRun }),
}));

const auth = vi.hoisted(() => ({ callback: null as ((event: string) => void) | null }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { auth: {
  onAuthStateChange: (callback: (event: string) => void) => {
    auth.callback = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  },
} } }));

const listUnreadCount = vi.fn();
const listNotifications = vi.fn();
const markNotificationRead = vi.fn();
vi.mock('@/src/lib/db/notifications', () => ({
  listUnreadCount: (...args: unknown[]) => listUnreadCount(...args),
  // The bell reads pages (#843). `listNotifications` stays the per-test control: an array means a
  // single, final page; `{ rows, nextCursor }` means an explicit page.
  listNotificationsPage: async (...args: unknown[]) => {
    const r = await listNotifications(...args);
    return Array.isArray(r) ? { rows: r, nextCursor: null } : r;
  },
  markNotificationRead: (...args: unknown[]) => markNotificationRead(...args),
}));

import { NotificationBell } from '../NotificationBell';
import { BahasaProvider } from '@/test/bahasa';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'n1',
    org_id: 'org-1',
    owner_id: 'u1',
    severity: 'info',
    title: 'Automation finished',
    body: 'Your weekly report is ready.',
    metadata: null,
    read_at: null,
    created_at: '2026-07-03T08:00:00.000Z',
    ...overrides,
  };
}

const renderBell = () => render(<MemoryRouter><NotificationBell /></MemoryRouter>);

beforeEach(() => {
  mockNavigate.mockClear();
  openRun.mockClear();
  listUnreadCount.mockReset();
  listNotifications.mockReset();
  markNotificationRead.mockReset();
  listUnreadCount.mockResolvedValue(0);
  listNotifications.mockResolvedValue([]);
  markNotificationRead.mockResolvedValue(undefined);
});

describe('NotificationBell', () => {
  it('cancels a queued count on sign-out and ignores its result', async () => {
    let release!: () => void;
    const token = new Promise<void>((resolve) => { release = resolve; });
    const fetchCount = vi.fn();
    listUnreadCount.mockImplementation(async (signal: AbortSignal) => {
      await token;
      if (!signal.aborted) fetchCount();
      return 7;
    });
    renderBell();
    await waitFor(() => expect(listUnreadCount).toHaveBeenCalledTimes(1));
    await act(async () => { auth.callback?.('SIGNED_OUT'); release(); await token; });
    expect(fetchCount).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /7 unread/i })).not.toBeInTheDocument();
    fireEvent(document, new Event('visibilitychange'));
    expect(listUnreadCount).toHaveBeenCalledTimes(1);
  });

  it('AC-S20: the inbox page read carries a signal that aborts on sign-out and on unmount', async () => {
    const signals: AbortSignal[] = [];
    listNotifications.mockImplementation(async (opts?: { signal?: AbortSignal }) => { if (opts?.signal) signals.push(opts.signal); return []; });
    const { unmount } = renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0].aborted).toBe(false);
    act(() => { auth.callback?.('SIGNED_OUT'); });
    expect(signals[0].aborted).toBe(true);
    unmount();
    const { unmount: unmount2 } = renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await waitFor(() => expect(signals).toHaveLength(2));
    unmount2();
    expect(signals[1].aborted).toBe(true);
  });

  it('shows an overdue issue notification in the reader’s language', async () => {
    listNotifications.mockResolvedValue([row({ title: 'Issue is overdue', metadata: { entity: { type: 'incident', id: 'i1' } } })]);
    render(<BahasaProvider><MemoryRouter><NotificationBell /></MemoryRouter></BahasaProvider>);
    await userEvent.click(await screen.findByRole('button', { name: /notifikasi/i }));
    expect(await screen.findByText('Insiden melewati tenggat')).toBeInTheDocument();
  });

  it('AC-AAN-032 the badge reflects the unread count and the accessible name includes it', async () => {
    listUnreadCount.mockResolvedValue(3);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications.*3 unread/i });
    expect(bell).toBeInTheDocument();
    expect(bell.className.split(/\s+/)).toContain('size-11');
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('NFR-AAN-A11Y-003 the badge region is aria-live=polite', async () => {
    listUnreadCount.mockResolvedValue(2);
    renderBell();
    await screen.findByText('2');
    const live = document.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
  });

  it('empty state: zero unread hides the numeric badge but the bell stays accessible', async () => {
    listUnreadCount.mockResolvedValue(0);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications.*0 unread/i });
    expect(bell).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('renders a new structured notification from the app template', async () => {
    listNotifications.mockResolvedValue([row({ body: 'stored fallback', message_key: 'budgetArchiveWarning', message_params: {} })]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications.*0 unread/i }));
    expect(await screen.findByText(/ERPNext may still be enforcing a budget/)).toBeInTheDocument();
  });

  it('AC-AAN-033 opening the bell lists notifications most-recent-first as a semantic list', async () => {
    listUnreadCount.mockResolvedValue(2);
    listNotifications.mockResolvedValue([
      row({ id: 'newer', title: 'Newer', created_at: '2026-07-03T10:00:00.000Z' }),
      row({ id: 'older', title: 'Older', created_at: '2026-07-01T10:00:00.000Z', read_at: '2026-07-01T11:00:00.000Z' }),
    ]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);

    expect(await screen.findByText('Newer')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: /notifications/i });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText('Newer')).toBeInTheDocument();
    expect(within(items[1]).getByText('Older')).toBeInTheDocument();
    // Read/unread conveyed via text, not color alone (NFR-AAN-A11Y-002).
    expect(within(items[0]).getByText('Unread')).toBeInTheDocument();
    expect(within(items[1]).getByText('Read')).toBeInTheDocument();
  });

  it('loading state: shows a loading indicator while the inbox list resolves', async () => {
    let resolveList: (v: unknown) => void = () => {};
    listNotifications.mockReturnValue(new Promise((res) => { resolveList = res; }));
    listUnreadCount.mockResolvedValue(1);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
    resolveList([]);
    await waitFor(() => expect(screen.queryByText(/loading/i)).not.toBeInTheDocument());
  });

  it('empty inbox: opening with zero notifications shows an empty-state message, not a blank panel', async () => {
    listUnreadCount.mockResolvedValue(0);
    listNotifications.mockResolvedValue([]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);
    expect(await screen.findByText(/no notifications/i)).toBeInTheDocument();
  });

  it('#2122 a keyboard-opened inbox appears instantly; a pointer-open keeps the pop', async () => {
    listUnreadCount.mockResolvedValue(0);
    listNotifications.mockResolvedValue([]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });

    fireEvent.click(bell, { detail: 0 });
    const keyboardPopup = (await screen.findByText(/no notifications/i)).closest('[data-slot="popover-content"]');
    expect(keyboardPopup).toHaveAttribute('data-instant');

    fireEvent.click(bell, { detail: 1 }); // close
    fireEvent.click(bell, { detail: 1 }); // reopen with a pointer
    const pointerPopup = (await screen.findByText(/no notifications/i)).closest('[data-slot="popover-content"]');
    expect(pointerPopup).not.toHaveAttribute('data-instant');
  });

  it('error state: a failed inbox load shows an error message, not a crash', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockRejectedValue(new Error('network down'));
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);
    expect(await screen.findByText(/couldn't load|could not load|failed to load/i)).toBeInTheDocument();
  });

  it('AC-AAN-034 selecting an unread notification marks it read and decrements the badge', async () => {
    // The badge reconciles against the server after markRead (item 9) — the mock reflects the
    // server-truth transition from 1 unread to 0 once markNotificationRead has been called.
    listUnreadCount.mockImplementation(() => Promise.resolve(markNotificationRead.mock.calls.length > 0 ? 0 : 1));
    listNotifications.mockResolvedValue([row({ id: 'n1', read_at: null })]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications.*1 unread/i });
    await userEvent.click(bell);
    const item = await screen.findByRole('button', { name: /automation finished/i });
    await userEvent.click(item);

    await waitFor(() => expect(markNotificationRead).toHaveBeenCalledWith('n1'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /notifications.*0 unread/i })).toBeInTheDocument(),
    );
    expect(screen.queryByText('1')).not.toBeInTheDocument();
  });

  it('AC-AAN-035 selecting a notification with metadata.entity navigates to that record', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([
      row({
        id: 'n1',
        title: 'Case updated',
        metadata: { entity: { type: 'procurement_case', id: 'pc-42', label: 'PC-42' } },
      }),
    ]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);
    const item = await screen.findByRole('button', { name: /case updated/i });
    await userEvent.click(item);

    await waitFor(() => expect(markNotificationRead).toHaveBeenCalledWith('n1'));
    expect(mockNavigate).toHaveBeenCalledWith('/procurement/pc-42');
  });

  it('opens the expiry list from an expiry notification', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([row({ id: 'n1', title: 'Permit expiring', metadata: { entity: { type: 'expiry_document', id: 'd1' } } })]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await userEvent.click(await screen.findByRole('button', { name: /permit expiring/i }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/equipment/expiring'));
  });

  it('#2800 an overdue close-out item opens its work order', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([row({ id: 'n1', title: 'Close-out item is overdue', metadata: { entity: { type: 'work_order', id: 'wo-7', label: 'WO-7' } } })]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await userEvent.click(await screen.findByRole('button', { name: /close-out item is overdue/i }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/work-orders/wo-7'));
  });

  it('#2800 an overdue clearance item opens that person’s clearance checklist', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([row({ id: 'n1', title: 'Clearance item is overdue', metadata: { entity: { type: 'person_clearance', id: 'p-9', label: 'Site induction' } } })]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await userEvent.click(await screen.findByRole('button', { name: /clearance item is overdue/i }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/clearance/p-9'));
  });

  it('AC-WFN-001 selecting a timesheet or task hand-off navigates to its queue page', async () => {
    listUnreadCount.mockResolvedValue(2);
    listNotifications.mockResolvedValue([
      row({ id: 'n1', title: 'Timesheet awaiting', metadata: { entity: { type: 'timesheet', id: 'ts-1', label: 'Week' } } }),
      row({ id: 'n2', title: 'Task assigned', metadata: { entity: { type: 'task', id: 'tk-1', label: 'T' } } }),
    ]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await userEvent.click(await screen.findByRole('button', { name: /timesheet awaiting/i }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/timesheets'));
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await userEvent.click(await screen.findByRole('button', { name: /task assigned/i }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/my-tasks'));
  });

  it('FR-IMP-074 selecting a site cash plan or replenishment notification opens Site cash', async () => {
    listUnreadCount.mockResolvedValue(2);
    listNotifications.mockResolvedValue([
      row({ id: 'n1', title: 'Plan awaiting', metadata: { entity: { type: 'imprest_plan', id: 'pl-1', label: 'P' } } }),
      row({ id: 'n2', title: 'Replenishment ready', metadata: { entity: { type: 'imprest_replenishment', id: 'r-1', label: 'R' } } }),
    ]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await userEvent.click(await screen.findByRole('button', { name: /plan awaiting/i }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/imprest'));
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await userEvent.click(await screen.findByRole('button', { name: /replenishment ready/i }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(mockNavigate).toHaveBeenLastCalledWith('/imprest');
  });

  it('AC-AAN-035 selecting a notification with only metadata.run_id opens that run', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([
      row({ id: 'n1', title: 'Run finished', metadata: { run_id: 'run-9' } }),
    ]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);
    const item = await screen.findByRole('button', { name: /run finished/i });
    await userEvent.click(item);

    await waitFor(() => expect(markNotificationRead).toHaveBeenCalledWith('n1'));
    expect(openRun).toHaveBeenCalledWith('run-9');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('AC-AAN-035 selecting a notification with neither entity nor run_id only marks it read', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([row({ id: 'n1', title: 'Plain notice', metadata: null })]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);
    const item = await screen.findByRole('button', { name: /plain notice/i });
    await userEvent.click(item);

    await waitFor(() => expect(markNotificationRead).toHaveBeenCalledWith('n1'));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(openRun).not.toHaveBeenCalled();
  });

  it('severity is conveyed by a quiet dot + label, never a loud filled slab (monochrome-calm)', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([row({ id: 'n1', severity: 'critical', title: 'Budget breach' })]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);
    const item = await screen.findByRole('button', { name: /budget breach/i });
    // Severity label text is present (never color-only).
    expect(within(item).getByText(/critical/i)).toBeInTheDocument();
    // The dot marker exists but carries no visible text of its own (decorative).
    const dot = item.querySelector('[data-severity-dot]');
    expect(dot).not.toBeNull();
    expect(dot).toHaveAttribute('aria-hidden', 'true');
  });

  it('F4: the popover is a labelled region/list, not a role="menu" — Escape/outside-click still close it', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([row()]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);

    // No menu role anywhere in the popover (F4) — aria-haspopup must not advertise 'menu' either.
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    // #2086: `true` means a menu too, so the bell only says whether its list is open.
    expect(bell).not.toHaveAttribute('aria-haspopup');
    expect(bell).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('group', { name: 'Notifications inbox' })).toBeInTheDocument();

    // Still a labelled, semantic list of items (kept from before).
    const list = await screen.findByRole('list', { name: /notifications/i });
    expect(list).toBeInTheDocument();

    // Escape still closes it.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('list', { name: /notifications/i })).not.toBeInTheDocument());
  });

  it('item 9: refreshes the unread count on a 60s interval while mounted (cleanup-safe)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      listUnreadCount.mockResolvedValue(1);
      const { unmount } = renderBell();
      await vi.waitFor(() => expect(listUnreadCount).toHaveBeenCalledTimes(1));

      listUnreadCount.mockResolvedValue(5);
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.waitFor(() => expect(listUnreadCount).toHaveBeenCalledTimes(2));
      expect(await screen.findByText('5')).toBeInTheDocument();

      // Cleanup-safe: unmounting stops the interval — no further calls, no act() warning.
      unmount();
      const callsAtUnmount = listUnreadCount.mock.calls.length;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(listUnreadCount).toHaveBeenCalledTimes(callsAtUnmount);
    } finally {
      vi.useRealTimers();
    }
  });

  it('#2105: a hidden tab sends no unread-count request, and refreshes when it becomes visible again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    try {
      listUnreadCount.mockResolvedValue(1);
      renderBell();
      await vi.waitFor(() => expect(listUnreadCount).toHaveBeenCalledTimes(1));

      visibility.mockReturnValue('hidden');
      await vi.advanceTimersByTimeAsync(600_000);
      expect(listUnreadCount).toHaveBeenCalledTimes(1);

      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.waitFor(() => expect(listUnreadCount).toHaveBeenCalledTimes(2));
    } finally {
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it('item 9: refreshes the unread count after the inbox loads and after marking a notification read', async () => {
    listUnreadCount.mockResolvedValue(2);
    listNotifications.mockResolvedValue([row({ id: 'n1', read_at: null })]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications.*2 unread/i });
    const callsBeforeOpen = listUnreadCount.mock.calls.length;

    await userEvent.click(bell);
    await screen.findByRole('list', { name: /notifications/i });
    // After the inbox load resolves, the count is refreshed (not left stale mid-session).
    await waitFor(() => expect(listUnreadCount.mock.calls.length).toBeGreaterThan(callsBeforeOpen));

    const callsBeforeMarkRead = listUnreadCount.mock.calls.length;
    const item = await screen.findByRole('button', { name: /automation finished/i });
    await userEvent.click(item);
    await waitFor(() => expect(markNotificationRead).toHaveBeenCalledWith('n1'));
    // After markRead resolves, the count is refreshed again.
    await waitFor(() => expect(listUnreadCount.mock.calls.length).toBeGreaterThan(callsBeforeMarkRead));
  });

  it('keyboard: the bell is reachable and togglable via keyboard (Enter)', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([row()]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    bell.focus();
    expect(bell).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('list', { name: /notifications/i })).toBeInTheDocument();
  });

  it('#2044 Escape from inside the inbox returns the focus to the bell', async () => {
    listNotifications.mockResolvedValue([row()]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    bell.focus();
    await userEvent.keyboard('{Enter}');
    const item = await screen.findByRole('button', { name: /automation finished/i });
    await userEvent.tab();
    expect(item).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Notifications inbox' })).not.toBeInTheDocument());
    expect(bell).toHaveFocus();
    expect(bell).toHaveAttribute('aria-expanded', 'false');
  });

  it('a second press on the bell closes the inbox, and so does Escape while the bell has the focus', async () => {
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    const inbox = () => screen.queryByRole('group', { name: 'Notifications inbox' });
    await userEvent.click(bell);
    await screen.findByRole('group', { name: 'Notifications inbox' });
    await userEvent.click(bell);
    await waitFor(() => expect(inbox()).not.toBeInTheDocument());
    await userEvent.click(bell);
    await screen.findByRole('group', { name: 'Notifications inbox' });
    act(() => bell.focus());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(inbox()).not.toBeInTheDocument());
  });

  it('#2044 a press outside closes the inbox', async () => {
    render(<MemoryRouter><NotificationBell /><p>Elsewhere</p></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    expect(await screen.findByRole('group', { name: 'Notifications inbox' })).toBeInTheDocument();
    await userEvent.click(screen.getByText('Elsewhere'));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Notifications inbox' })).not.toBeInTheDocument());
  });

  it('AC-EXP-065 selecting an expense-claim hand-off opens the claim', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([
      row({ id: 'n1', title: 'Expense claim awaiting your approval', metadata: { entity: { type: 'expense_claim', id: 'ec-7', label: 'EXP-1' } } }),
    ]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await userEvent.click(await screen.findByRole('button', { name: /expense claim awaiting/i }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/expenses/ec-7'));
  });

  it('AC-AIN-NAT-002 selecting a customer-invoice hand-off opens the invoice', async () => {
    listUnreadCount.mockResolvedValue(1);
    listNotifications.mockResolvedValue([
      row({ id: 'n1', title: 'Customer invoice awaiting your approval', metadata: { entity: { type: 'sales_invoice', id: 'si-9', label: 'PT Client' } } }),
    ]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await userEvent.click(await screen.findByRole('button', { name: /customer invoice awaiting/i }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/sales-invoices/si-9'));
  });

  it('AC-843-005 requests one page on open; "Load more" shows only with a next cursor and appends the next page', async () => {
    const cursor = { createdAt: '2026-07-02T00:00:00.000Z', id: 'n2' };
    listNotifications
      .mockResolvedValueOnce({ rows: [row({ id: 'n1', title: 'First page item' })], nextCursor: cursor })
      .mockResolvedValueOnce({ rows: [row({ id: 'n3', title: 'Second page item' })], nextCursor: null });
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    expect(await screen.findByText('First page item')).toBeInTheDocument();
    expect(listNotifications).toHaveBeenCalledTimes(1);
    expect(listNotifications.mock.calls[0][0]?.cursor ?? null).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /load more/i }));
    expect(await screen.findByText('Second page item')).toBeInTheDocument();
    expect(screen.getByText('First page item')).toBeInTheDocument();
    expect(listNotifications).toHaveBeenCalledTimes(2);
    expect(listNotifications.mock.calls[1][0]).toMatchObject({ cursor });
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument();
  });

  it('AC-843-005 no "Load more" on a single final page', async () => {
    listNotifications.mockResolvedValue([row()]);
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await screen.findByText('Automation finished');
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument();
  });

  it('AC-843-006 the badge still shows the server unread count, not the loaded page size', async () => {
    listUnreadCount.mockResolvedValue(57);
    listNotifications.mockResolvedValue({
      rows: [row({ id: 'n1' })],
      nextCursor: { createdAt: '2026-07-02T00:00:00.000Z', id: 'n1' },
    });
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications.*57 unread/i }));
    await screen.findByText('Automation finished');
    expect(screen.getByRole('button', { name: /notifications.*57 unread/i })).toBeInTheDocument();
    expect(screen.getByText('57')).toBeInTheDocument();
  });

  it('AC-843-007 a stale Load more response (inbox reloaded meanwhile) is ignored', async () => {
    const staleCursor = { createdAt: '2026-07-01T00:00:00.000Z', id: 'old' };
    const freshCursor = { createdAt: '2026-07-09T00:00:00.000Z', id: 'fresh' };
    let resolveStale: (v: unknown) => void = () => {};
    listNotifications
      .mockResolvedValueOnce({ rows: [row({ id: 'n1', title: 'Old first' })], nextCursor: staleCursor })
      .mockReturnValueOnce(new Promise((r) => { resolveStale = r; }))
      .mockResolvedValueOnce({ rows: [row({ id: 'n9', title: 'Fresh first' })], nextCursor: freshCursor });
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await userEvent.click(bell);
    await screen.findByText('Old first');
    await userEvent.click(screen.getByRole('button', { name: /load more/i }));
    await userEvent.click(bell); // close
    await userEvent.click(bell); // reopen -> reload
    await screen.findByText('Fresh first');
    resolveStale({ rows: [row({ id: 'n2', title: 'Stale page item' })], nextCursor: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText('Stale page item')).not.toBeInTheDocument();
    expect(screen.getByText('Fresh first')).toBeInTheDocument();
    // the fresh cursor survived: Load more is still offered and uses it
    listNotifications.mockResolvedValueOnce({ rows: [], nextCursor: null });
    await userEvent.click(screen.getByRole('button', { name: /load more/i }));
    expect(listNotifications.mock.calls.at(-1)?.[0]).toMatchObject({ cursor: freshCursor });
  });

  it('AC-843-008 a failed Load more shows an inline alert and can be retried', async () => {
    const cursor = { createdAt: '2026-07-02T00:00:00.000Z', id: 'n1' };
    listNotifications
      .mockResolvedValueOnce({ rows: [row({ id: 'n1', title: 'First page item' })], nextCursor: cursor })
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ rows: [row({ id: 'n3', title: 'Second page item' })], nextCursor: null });
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await screen.findByText('First page item');
    await userEvent.click(screen.getByRole('button', { name: /load more/i }));
    const msg = await screen.findByText(/couldn't load more/i);
    expect(msg.closest('[aria-live]')).not.toBeNull();
    expect(screen.getByText('First page item')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /load more/i }));
    expect(await screen.findByText('Second page item')).toBeInTheDocument();
    expect(screen.queryByText(/couldn't load more/i)).not.toBeInTheDocument();
  });

  it('AC-843-009 Load more is aria-busy, disabled and says Loading… while fetching; has the touch target', async () => {
    const cursor = { createdAt: '2026-07-02T00:00:00.000Z', id: 'n1' };
    let resolveMore: (v: unknown) => void = () => {};
    listNotifications
      .mockResolvedValueOnce({ rows: [row({ id: 'n1', title: 'First page item' })], nextCursor: cursor })
      .mockReturnValueOnce(new Promise((r) => { resolveMore = r; }));
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /notifications/i }));
    await screen.findByText('First page item');
    const btn = screen.getByRole('button', { name: /load more/i });
    expect(btn).toHaveClass('touch-target');
    expect(btn).not.toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'false');
    await userEvent.click(btn);
    const busy = await screen.findByRole('button', { name: /loading…/i });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    resolveMore({ rows: [], nextCursor: null });
    await waitFor(() => expect(screen.queryByRole('button', { name: /loading…/i })).not.toBeInTheDocument());
  });

  it('T-10: a slow FAILURE from an earlier open does not replace the newer inbox with an error', async () => {
    const user = userEvent.setup();
    let rejectFirst!: (e: unknown) => void;
    listNotifications
      .mockReturnValueOnce(new Promise((_, rej) => { rejectFirst = rej; }))
      .mockResolvedValueOnce([row({ id: 'n-new', title: 'Newer item' })]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await user.click(bell);
    await user.click(bell);
    await user.click(bell);
    expect(await screen.findByText('Newer item')).toBeInTheDocument();
    rejectFirst(new Error('late failure'));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByText('Newer item')).toBeInTheDocument();
  });

  it('T-10: a slow first-page response from an earlier open does not overwrite the newer one', async () => {
    const user = userEvent.setup();
    let resolveFirst!: (v: unknown) => void;
    listNotifications
      .mockReturnValueOnce(new Promise((r) => { resolveFirst = r; }))
      .mockResolvedValueOnce([row({ id: 'n-new', title: 'Newer item' })]);
    renderBell();
    const bell = await screen.findByRole('button', { name: /notifications/i });
    await user.click(bell); // open -> slow load #1
    await user.click(bell); // close
    await user.click(bell); // reopen -> load #2 resolves first
    expect(await screen.findByText('Newer item')).toBeInTheDocument();
    resolveFirst([row({ id: 'n-old', title: 'Older item' })]);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText('Older item')).not.toBeInTheDocument();
    expect(screen.getByText('Newer item')).toBeInTheDocument();
  });
});

/**
 * #3043: the bell's unread-count read is chrome, not first-screen content — it starts once the opening
 * screen's data has settled (the shell's AfterFirstData gate), then keeps its 60s cadence as before.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('react-router', async (importOriginal) => {
  const real = await importOriginal<typeof import('react-router')>();
  return { ...real, useNavigate: () => vi.fn() };
});
vi.mock('@/src/hooks/useAssistantPanel', () => ({ useAssistantPanel: () => ({ openPanel: vi.fn(), openThread: vi.fn() }) }));

const h = vi.hoisted(() => ({ unreadCalls: 0 }));
vi.mock('@/src/lib/db/notifications', () => ({
  listUnreadCount: async () => { h.unreadCalls += 1; return 2; },
  listNotificationsPage: async () => ({ rows: [], nextCursor: null }),
  markNotificationRead: vi.fn(),
}));

import { AfterFirstDataContext } from '../afterFirstDataContext';
import { NotificationBell } from '../NotificationBell';
import { waitFor } from '@testing-library/react';

const mountUnder = (ready: boolean) => render(
  <MemoryRouter>
    <AfterFirstDataContext.Provider value={ready}>
      <NotificationBell />
    </AfterFirstDataContext.Provider>
  </MemoryRouter>,
);

describe('the bell count starts after the first screen settles', () => {
  it('no unread read while the opening screen is still fetching; the read starts when it settles', async () => {
    h.unreadCalls = 0;
    const view = mountUnder(false);
    expect(h.unreadCalls).toBe(0);
    await act(async () => { view.rerender(
      <MemoryRouter>
        <AfterFirstDataContext.Provider value={true}>
          <NotificationBell />
        </AfterFirstDataContext.Provider>
      </MemoryRouter>,
    ); });
    await waitFor(() => expect(h.unreadCalls).toBe(1));
  });

  it('a bare render (no gate provider) is unchanged: the read starts at once', async () => {
    h.unreadCalls = 0;
    render(<MemoryRouter><NotificationBell /></MemoryRouter>);
    await waitFor(() => expect(h.unreadCalls).toBe(1));
  });
});

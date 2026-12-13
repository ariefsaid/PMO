import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => ({ item: 0 }));
vi.mock('../NotificationItem', () => {
  loaded.item++;
  return { NotificationItem: ({ row }: { row: { title: string } }) => <li>{row.title}</li> };
});
vi.mock('@/src/lib/agent/runtime/AgentRuntimeContext', () => ({ useAgentRuntimeContext: () => ({ openRun: vi.fn() }) }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }) } } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { notification: {
  unreadCount: async () => 1,
  listPage: async () => ({ rows: [{ id: 'one', title: 'A new notification' }], nextCursor: null }),
} } }));
import { NotificationBell } from '../NotificationBell';

it('keeps the notification bell available while deferring inbox row code until needed', async () => {
  render(<MemoryRouter><NotificationBell /></MemoryRouter>);
  const bell = screen.getByRole('button', { name: /Notifications/ });
  expect(loaded.item).toBe(0);
  await userEvent.click(bell);
  expect(await screen.findByText('A new notification')).toBeInTheDocument();
  expect(loaded.item).toBe(1);
});

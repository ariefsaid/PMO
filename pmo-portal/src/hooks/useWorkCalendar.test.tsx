/** #2995: the calendar's phases are one read for the visible days; a project change makes that read stale. */
import React from 'react';
import { expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { listCalendarPhases } = vi.hoisted(() => ({ listCalendarPhases: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { milestone: { listCalendarPhases }, task: {} } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));

import { invalidateProjectProjections, projectKeys } from './projectQueryKeys';
import { useCalendarPhases } from './useWorkCalendar';

it('reads the phases once for a window, once more for the next window, and again after a project or phase change', async () => {
  listCalendarPhases.mockResolvedValue([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const june = { from: '2026-06-01', to: '2026-07-06' };
  const july = { from: '2026-06-29', to: '2026-08-03' };
  const { result, rerender } = renderHook(({ window }) => useCalendarPhases(window), { wrapper, initialProps: { window: june } });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  rerender({ window: { ...june } });
  expect(listCalendarPhases.mock.calls).toEqual([[june]]);

  rerender({ window: july });
  await waitFor(() => expect(listCalendarPhases.mock.calls).toEqual([[june], [july]]));
  await waitFor(() => expect(client.isFetching()).toBe(0));

  invalidateProjectProjections(client, 'org-1');
  await waitFor(() => expect(listCalendarPhases).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  // The prefix that a phase write refreshes.
  void client.invalidateQueries({ queryKey: projectKeys.milestoneDates('org-1') });
  await waitFor(() => expect(listCalendarPhases).toHaveBeenCalledTimes(4));
});

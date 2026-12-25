import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ApprovalsNavCount } from '../ApprovalsNavCount';
import { AfterFirstData } from '../AfterFirstData';

const reads = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/db/waitingDecisions', () => ({ readWaitingForYouCount: reads }));
const auth = { currentUser: { id: 'user-1', org_id: 'org-1' }, role: 'Admin' } as unknown as AuthContextValue;
afterEach(() => { cleanup(); vi.useRealTimers(); reads.mockReset(); });

it('does not start the count while a lazy route has not drawn its first content', async () => {
  vi.useFakeTimers();
  const client = new QueryClient();
  reads.mockResolvedValue(3);
  const wrap = (content: React.ReactNode) => <QueryClientProvider client={client}><AuthContext.Provider value={auth}><ImpersonationProvider realRole="Admin" demoEligibility="eligible"><AfterFirstData><ApprovalsNavCount /><main>{content}</main></AfterFirstData></ImpersonationProvider></AuthContext.Provider></QueryClientProvider>;
  const view = render(wrap(null));
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(reads).not.toHaveBeenCalled();
  view.rerender(wrap(<h1>Sales</h1>));
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  expect(screen.getByText('Sales')).toBeInTheDocument();
  await act(async () => { await vi.advanceTimersByTimeAsync(50); }); // the count first looks for a list read that starts with it
  expect(reads).toHaveBeenCalledTimes(1);
});

/** Read count (#3014 overnight round): what waits for the viewer comes from the ONE home snapshot read, never ten list reads. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';

let role = 'Finance';
vi.mock('@/src/lib/supabase/client', async () => ({ supabase: (await import('@/src/test/readCounter')).countingSupabase }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role }, role, loading: false, session: {} }) }));
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { readLog, resetReads } from '@/src/test/readCounter';
import FinanceHub from './FinanceHub';

const WAITING_LISTS = ['rpc:mrq_waiting_for_me', 'rpc:acceptances_awaiting_my_confirmation', 'imprest_plans', 'imprest_replenishments', 'timesheets', 'expense_claims'];

function open(as: string) {
  role = as;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  return render(
    <QueryClientProvider client={client}><ImpersonationProvider realRole={as as never}><ToastProvider><MemoryRouter><FinanceHub /></MemoryRouter></ToastProvider></ImpersonationProvider></QueryClientProvider>,
  );
}

beforeEach(resetReads);
afterEach(cleanup);

describe('Finance page reads', () => {
  it.each(['Finance', 'Admin', 'Executive'])('%s: what waits for them is one snapshot read, not the separate lists', async (as) => {
    open(as);
    await waitFor(() => expect(readLog).toContain('rpc:my_home_needs'));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(readLog.filter((name) => name === 'rpc:my_home_needs')).toHaveLength(1);
    for (const list of WAITING_LISTS) expect(readLog, list).not.toContain(list);
  });

  it('the setup-workflow setting is read only by a login that opens Opening balances or configures it', async () => {
    open('Executive');
    await waitFor(() => expect(readLog).toContain('rpc:my_home_needs'));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(readLog).not.toContain('org_setup_workflow_settings');
    cleanup();
    resetReads();
    open('Finance');
    await waitFor(() => expect(readLog).toContain('org_setup_workflow_settings'));
  });

  it('a login that cannot view finance starts no waiting read at all', async () => {
    open('Project Manager');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(readLog).not.toContain('rpc:my_home_needs');
    for (const list of WAITING_LISTS) expect(readLog, list).not.toContain(list);
  });
});

// 3069: every polled read stops while the tab is hidden or idle (and says so with meta so the next touch restarts it).
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { IDLE_AFTER_MS, resetActivityForTests } from '@/src/lib/activePolling';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    timesheet: { listAwaitingApproval: vi.fn().mockResolvedValue([]), hasApprovalWork: vi.fn().mockResolvedValue(false), listReopenableApproved: vi.fn().mockResolvedValue([]) },
    odoo: { getConnection: vi.fn().mockResolvedValue({}), listPurchaseCommands: vi.fn().mockResolvedValue([]), listRevenueCommands: vi.fn().mockResolvedValue([]), listRevenueCommandsForInvoices: vi.fn().mockResolvedValue([]) },
    odooLedger: { health: vi.fn().mockResolvedValue({}) },
  },
}));

import { useHasTimesheetApprovalWork, useReopenableApprovedTimesheets, useTimesheetsAwaitingApproval } from './useTimesheetApproval';
import { useOdooConnection } from './useOdoo';
import { useOdooPurchaseCommands } from './useOdooPurchase';
import { useOdooRevenueCommands, useOdooRevenueCommandsForInvoices } from './useOdooRevenue';
import { useOdooLedgerHealth } from './useOdooLedger';

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-29T10:00:00Z')); resetActivityForTests(Date.now()); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const HOOKS: Array<[string, () => unknown, number]> = [
  ['approvals badge', () => useHasTimesheetApprovalWork(), 60_000],
  ['awaiting approval', () => useTimesheetsAwaitingApproval(), 60_000],
  ['re-openable approved', () => useReopenableApprovedTimesheets(), 60_000],
  ['Odoo connection', () => useOdooConnection(), 60_000],
  ['Odoo ledger health', () => useOdooLedgerHealth(undefined), 60_000],
  ['Odoo purchase commands', () => useOdooPurchaseCommands('p1'), 30_000],
  ['Odoo revenue commands', () => useOdooRevenueCommands('i1'), 30_000],
  ['Odoo revenue commands, many invoices', () => useOdooRevenueCommandsForInvoices(['i1']), 30_000],
];

it.each(HOOKS)('%s polls while the user is active and stops once the tab is idle', (_name, useHook, every) => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}><ImpersonationProvider realRole={'Admin' as never}>{children}</ImpersonationProvider></QueryClientProvider>
  );
  renderHook(() => useHook(), { wrapper });
  const q = client.getQueryCache().getAll()[0];
  const interval = q.observers[0].options.refetchInterval as (query: unknown) => number | false;
  expect(typeof interval).toBe('function');
  expect(interval(q)).toBe(every);
  expect(q.meta).toEqual({ polled: true });
  vi.setSystemTime(Date.now() + IDLE_AFTER_MS + 1);
  expect(interval(q)).toBe(false);
});

it('a screen that only needs to know whether Odoo is connected starts no poll', () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  renderHook(() => useOdooConnection(true, { poll: false }), { wrapper });
  expect(client.getQueryCache().getAll()[0].observers[0].options.refetchInterval).toBe(false);
});

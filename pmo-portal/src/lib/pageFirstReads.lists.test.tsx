import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

/** Every data method answers; each call is recorded by its name. */
const calls = vi.hoisted(() => [] as string[]);
const anyRepository = vi.hoisted(() => (root: string): unknown => {
  const answer = { rows: [], truncated: false, total: 0, mode: 'two_step', enabled: true };
  const at = (name: string): unknown => new Proxy(() => undefined, {
    get: (_target, key) => (typeof key === 'symbol' || key === 'then' ? undefined : at(name ? `${name}.${key}` : key)),
    apply: () => { calls.push(name); return Promise.resolve(answer); },
  });
  return at(root);
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1', role: 'Admin', built_in_role: null } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: anyRepository('') }));
vi.mock('@/src/lib/repositories/tasks', () => ({ sessionTaskReads: anyRepository('sessionTasks') }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({ stockTransfersRepository: anyRepository('stockTransfers') }));
vi.mock('@/src/lib/repositories/usageStandards', () => ({ usageStandardRepository: anyRepository('usageStandards') }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: {}, createSessionReadClient: () => ({}) }));

import { prefetchPrimaryRoute } from './earlyPrimaryRead';
import { setHidePricesActive, setPricesHidden } from './priceReadPath';
import { useQuantityChangeRequests } from '@/src/hooks/useQuantityChanges';
import { usePeople } from '@/src/hooks/usePeople';
import { useBillingBoard } from '@/src/hooks/useBillingBoard';
import { useBillingPlanCandidates, useBillingPlanSettings } from '@/src/hooks/useBillingPlan';
import { useJournalLedgerSetup, useJournals } from '@/src/hooks/useJournals';
import { useSafetySummary } from '@/src/hooks/useSafetyDays';
import { useSafetyTargets } from '@/src/hooks/useSafetyTargets';
import { useBelowReorder, useStockAtRisk, useStockItemQuantities, useStockItemsPage, useStockMaterialCategories, useStockUnits } from '@/src/hooks/useStock';
import { useProofStatus, useStockTransfers, useTransferSettings } from '@/src/hooks/useStockTransfers';
import { useStandardMatchCounts, useUsageStandards } from '@/src/hooks/useUsageStandards';
import { useTimesheetReviewPage } from '@/src/hooks/useTimesheets';
import { useUserViews } from '@/src/hooks/useUserViews';
import { useMyTasksPage } from '@/src/hooks/useMyTasks';
import { myTasksPageInput } from '@/src/lib/myTasksAddress';
import { useImprestFloatPages } from '@/src/hooks/useImprest';
import { useEquipmentAssetPages } from '@/src/hooks/useEquipment';
import { monthOf } from '@/src/lib/journals/journalRange';
import { orgDayNow } from '@/src/hooks/useOrgToday';

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: 'user-1' }))}.x`;
const identity = { userId: 'user-1', orgId: 'org-1', role: 'Admin' as const, profileRole: 'Admin' as const, builtInRoleKey: null, token, invitePending: false, isCurrent: () => true };
const fresh = (on = true) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { stock: on, revenue: on, imprest: on, timesheets: on, user_views: on }, states: {} });
  return client;
};
const settled = () => new Promise((done) => setTimeout(done, 40));

beforeEach(() => { calls.length = 0; setHidePricesActive(false); setPricesHidden(false); });

const month = monthOf(orgDayNow());
const LISTS: [string, () => void][] = [
  ['/my-tasks', () => { useMyTasksPage(myTasksPageInput(new URLSearchParams(), orgDayNow())); }],
  ['/my-tasks?queue=completed&q=weld&page=2', () => { useMyTasksPage(myTasksPageInput(new URLSearchParams('queue=completed&q=weld&page=2'), orgDayNow())); }],
  ['/quantity-changes', () => { useQuantityChangeRequests({}, 0); }],
  ['/people', () => { usePeople('active'); }],
  ['/finance/billing-board', () => { useBillingBoard(null); }],
  ['/finance/billing-plan', () => { useBillingPlanCandidates(null); useBillingPlanSettings(); }],
  ['/journals', () => { useJournals(month.from, month.to); useJournalLedgerSetup(); }],
  ['/safety', () => { useSafetySummary(null, null); useSafetyTargets(); }],
  ['/stock/materials', () => { useStockItemsPage({ search: '', categoryId: undefined, needsQualityCheck: false, needsHeatNumber: false, includeArchived: false, page: 1, pageSize: 50 }); useStockUnits(true); useStockMaterialCategories(); useStockItemQuantities(); }],
  ['/stock/setup', () => { useStockUnits(false); }],
  ['/stock/reorder', () => { useBelowReorder(); useStockUnits(true); }],
  ['/stock/transfers', () => { useTransferSettings(); useStockTransfers(); useProofStatus('outstanding'); }],
  ['/stock/at-risk', () => { useStockAtRisk(); }],
  ['/stock/usage-standards', () => { useUsageStandards({ includeArchived: false, itemId: undefined, workUnit: undefined, page: 0 }); useStandardMatchCounts(); }],
  ['/timesheets/review', () => { useTimesheetReviewPage({ from: '', to: '', projectId: '', personId: '', search: '', page: 1, pageSize: 25 }); }],
  ['/views', () => { useUserViews(); }],
  ['/imprest', () => { useImprestFloatPages(1, {}, undefined); }],
  ['/equipment/assets', () => { useEquipmentAssetPages(); }],
];

it.each(LISTS)('%s: the page finds its first reads already made, under its own keys (#3757)', async (path, hooks) => {
  const client = fresh();
  prefetchPrimaryRoute(client, path, identity);
  await waitFor(() => expect(client.getQueryCache().getAll().length).toBeGreaterThan(1));
  await settled();
  const early = calls.length;
  expect(early).toBeGreaterThan(0);
  const before = [...calls];
  const view = renderHook(hooks, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await settled();
  view.unmount();
  // The count beside a paged list is its own second read.
  expect(calls.slice(before.length).filter((name) => !/count/i.test(name))).toEqual([]);
});

it('starts nothing when the module is off, the role may not see the page, or the price answer is unknown', async () => {
  for (const path of ['/stock/materials', '/stock/transfers', '/finance/billing-board', '/finance/billing-plan', '/timesheets/review', '/views', '/imprest']) prefetchPrimaryRoute(fresh(false), path, identity);
  const engineer = { ...identity, role: 'Engineer' as const, profileRole: 'Engineer' as const };
  for (const path of ['/finance/billing-board', '/finance/billing-plan', '/journals', '/timesheets/review']) prefetchPrimaryRoute(fresh(), path, engineer);
  setHidePricesActive(null);
  for (const path of ['/finance/billing-board', '/finance/billing-plan', '/stock/at-risk']) prefetchPrimaryRoute(fresh(), path, identity);
  await settled();
  expect(calls).toEqual([]);
});

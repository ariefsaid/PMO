/**
 * #1072: one list of approver roles. The table records what each place answers for every role; the second case swaps the one list in
 * `policy.ts` and checks that every place follows it, so no place can keep a copy of its own.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ALL_ROLES } from '../coarseRoles';
import type { Role } from '../policy';

const h = vi.hoisted(() => ({
  role: 'Engineer' as string | null,
  jobRole: null as string | null,
  /** The shell asks whether a person off the approver list has something to decide. */
  standingAsked: 0,
  claimsRead: [] as unknown[],
}));
const idle = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' }, role: h.role }) }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role, canImpersonate: false, viewAs: vi.fn() }),
  useOptionalRealRole: () => h.role,
}));
vi.mock('@/src/auth/usePermission', async (original) => ({ ...(await original<object>()), useBuiltInRoleKey: () => h.jobRole }));
vi.mock('@/src/auth/useIsOperator', () => ({ useIsOperator: () => false }));
vi.mock('@/src/hooks/useIsNarrow', () => ({ useIsNarrow: () => true }));
vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: {}, isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useUserViews', () => ({ useUserViews: () => idle }));
vi.mock('@/src/hooks/useWaitingForYou', () => ({ useApprovalsEntryOffered: () => { h.standingAsked += 1; return false; } }));
// The page reads the waiting list too; it gets an empty one here so the claims read below is the page's own.
vi.mock('@/src/hooks/useWaitingForYouDetails', () => ({
  useWaitingForYou: () => ({ entries: [], count: 0, countFor: () => 0, pendingKinds: [], failedKinds: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useExpenseClaims', () => ({
  useExpenseClaimsAwaitingDecision: (enabled: unknown) => { h.claimsRead.push(enabled); return idle; },
  useExpenseClaimLines: () => idle,
}));
vi.mock('@/src/hooks/useExpenseReceipts', () => ({ useExpenseReceipts: () => ({ list: idle, download: vi.fn() }) }));
vi.mock('@/pages/expenses/ExpenseDecisionBar', () => ({ ExpenseDecisionBar: () => null }));

type Route = { route: 'flat'; approvers: [] };
const flat: Route = { route: 'flat', approvers: [] };
const claim = (claimant: string) => ({ id: 'c1', kind: 'claim' as const, status: 'Submitted' as const, claimant_id: claimant, approved_by_id: null });

/** Every place, loaded afresh; `approvers` replaces the one list in `policy.ts`. */
async function loadPlaces(approvers?: readonly Role[]) {
  vi.resetModules();
  if (approvers) vi.doMock('@/src/auth/policy', async (original) => ({ ...(await original<object>()), APPROVER_ROLES: approvers }));
  else vi.doUnmock('@/src/auth/policy');
  const { AuthContext } = await import('../AuthContext');
  const { PhoneNavBar } = await import('@/src/components/shell/PhoneNavBar');
  const { Rail } = await import('@/src/components/shell/Rail');
  const { RailDrawerContext } = await import('@/src/components/shell/railDrawerContext');
  const { ToastProvider } = await import('@/src/components/blocks/Toast');
  const { default: Approvals } = await import('@/pages/Approvals');
  const { ExpenseQueuePreview } = await import('@/pages/approvals/ExpenseQueuePreview');
  const { useWaitingForYou } = await vi.importActual<typeof import('@/src/hooks/useWaitingForYouDetails')>('@/src/hooks/useWaitingForYouDetails');
  const expense = await import('@/src/lib/expenses/expenseRules');
  const imprest = await import('@/src/lib/imprest/imprestRules');

  const shell = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={{ currentUser: { id: 'me', org_id: 'org-1' } } as never}>
        <MemoryRouter initialEntries={['/approvals']}><ToastProvider>{children}</ToastProvider></MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
  const menu = (node: React.ReactElement) => {
    h.standingAsked = 0;
    render(node, { wrapper: shell });
    const answer = { listed: h.standingAsked === 0, shown: screen.queryByRole('link', { name: /^Approvals/ }) !== null };
    cleanup();
    return answer;
  };
  const claimsRead = (mount: () => unknown) => {
    h.claimsRead = [];
    mount();
    cleanup();
    expect(h.claimsRead.length).toBeGreaterThan(0);
    return h.claimsRead.every(Boolean);
  };

  return (role: Role | null, jobRole: string | null = null) => {
    h.role = role;
    h.jobRole = jobRole;
    const person = { userId: 'me', realRole: role, builtInRoleKey: jobRole };
    const ownRow = { claim: { ...claim('me'), claim_number: 'EXP-1', title: 'Taxi', currency: 'USD', amount: 1 }, route: null } as never;
    render(<ExpenseQueuePreview row={ownRow} />, { wrapper: shell });
    const ownClaimPane = screen.queryByText('Approving your own request is not allowed.') !== null;
    cleanup();
    return {
      phoneBar: menu(<PhoneNavBar onOpenMore={vi.fn()} onOpenSearch={vi.fn()} />),
      rail: menu(<RailDrawerContext.Provider value><Rail /></RailDrawerContext.Provider>),
      approvalsPage: claimsRead(() => render(<Approvals />, { wrapper: shell })),
      ownClaimPane,
      waitingHook: claimsRead(() => renderHook(() => useWaitingForYou(), { wrapper: shell })),
      expenseDecide: expense.availableExpenseActions({ claim: claim('other'), route: flat, ...person }).includes('approve'),
      expenseAwaiting: expense.isAwaitingViewer({ claim: claim('other'), route: flat }, 'me', role),
      expenseOwn: expense.ownClaimsForViewer([{ claim: claim('me'), route: flat }], 'me', role).length === 1,
      imprestEver: imprest.canDecideImprest(role),
      imprestPlan: imprest.availablePlanActions({ custodianId: 'c', plan: { status: 'Submitted', author_id: 'other' }, ...person }).includes('approvePlan'),
      imprestChange: imprest.availableFloatChangeActions({ custodianId: 'c', change: { status: 'Proposed', proposed_by: 'other' }, ...person }).includes('approveFloatChange'),
    };
  };
}

const everywhere = (yes: boolean) => ({
  phoneBar: { listed: yes, shown: yes }, rail: { listed: yes, shown: yes },
  approvalsPage: yes, ownClaimPane: yes, waitingHook: yes,
  expenseDecide: yes, expenseAwaiting: yes, expenseOwn: yes,
  imprestEver: yes, imprestPlan: yes, imprestChange: yes,
});

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { vi.doUnmock('@/src/auth/policy'); vi.unstubAllGlobals(); });

describe('#1072 who may approve, asked in every place', () => {
  it('gives the recorded answer for every role', async () => {
    const ask = await loadPlaces();
    const table = Object.fromEntries(ALL_ROLES.map((role) => [role, ask(role)]));
    expect(table).toEqual({
      Admin: everywhere(true),
      Executive: everywhere(true),
      'Project Manager': everywhere(true),
      Finance: everywhere(true),
      Engineer: everywhere(false),
    });
  });

  it('keeps the places that leave the Billing Officer out apart from the places that go by role alone', async () => {
    const ask = await loadPlaces();
    expect(ask('Finance', 'billing_officer')).toEqual({
      ...everywhere(true),
      ownClaimPane: false, waitingHook: false, expenseDecide: false, imprestPlan: false, imprestChange: false,
    });
  });

  it('reads the one list in policy.ts in every place', async () => {
    const ask = await loadPlaces(['Finance']);
    expect(ask('Finance')).toEqual(everywhere(true));
    expect(ask('Executive')).toEqual(everywhere(false));
  });
});

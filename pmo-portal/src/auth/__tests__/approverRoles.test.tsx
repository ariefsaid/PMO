/**
 * #1072: one list of approver roles. The table records what each place answers for every role; the last case changes the one list in
 * `policy.ts` and checks that every place follows it, so no place can keep a copy of its own.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ALL_ROLES } from '../coarseRoles';
import type { Role } from '../policy';
import { AuthContext } from '../AuthContext';
import { PhoneNavBar } from '@/src/components/shell/PhoneNavBar';
import { Rail } from '@/src/components/shell/Rail';
import { RailDrawerContext } from '@/src/components/shell/railDrawerContext';
import { NAV_REGISTRY } from '@/src/components/shell/navRegistry';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { availableExpenseActions, isAwaitingViewer, ownClaimsForViewer } from '@/src/lib/expenses/expenseRules';
import { availableFloatChangeActions, availablePlanActions, canDecideImprest } from '@/src/lib/imprest/imprestRules';
import { ExpenseQueuePreview } from '@/pages/approvals/ExpenseQueuePreview';
import Approvals from '@/pages/Approvals';

const h = vi.hoisted(() => ({
  role: 'Engineer' as string | null,
  jobRole: null as string | null,
  /** The shell asks whether a person off the approver list has something to decide. */
  standingAsked: 0,
  claimsRead: [] as unknown[],
  /** The very array `policy.ts` hands out here, so a case can change its members in place. */
  approvers: [] as string[],
}));
const idle = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };

vi.mock('@/src/auth/policy', async (original) => {
  const real = await original<typeof import('../policy')>();
  h.approvers.push(...real.APPROVER_ROLES);
  return { ...real, APPROVER_ROLES: h.approvers };
});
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

// The page's own mock above empties the waiting list; the hook itself is asked here.
const { useWaitingForYou } = await vi.importActual<typeof import('@/src/hooks/useWaitingForYouDetails')>('@/src/hooks/useWaitingForYouDetails');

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

const ask = (role: Role, jobRole: string | null = null) => {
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
    expenseDecide: availableExpenseActions({ claim: claim('other'), route: flat, ...person }).includes('approve'),
    expenseAwaiting: isAwaitingViewer({ claim: claim('other'), route: flat }, 'me', role),
    expenseOwn: ownClaimsForViewer([{ claim: claim('me'), route: flat }], 'me', role).length === 1,
    imprestEver: canDecideImprest(role),
    imprestPlan: availablePlanActions({ custodianId: 'c', plan: { status: 'Submitted', author_id: 'other' }, ...person }).includes('approvePlan'),
    imprestChange: availableFloatChangeActions({ custodianId: 'c', change: { status: 'Proposed', proposed_by: 'other' }, ...person }).includes('approveFloatChange'),
  };
};

const everywhere = (yes: boolean) => ({
  phoneBar: { listed: yes, shown: yes }, rail: { listed: yes, shown: yes },
  approvalsPage: yes, ownClaimPane: yes, waitingHook: yes,
  expenseDecide: yes, expenseAwaiting: yes, expenseOwn: yes,
  imprestEver: yes, imprestPlan: yes, imprestChange: yes,
});

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('#1072 who may approve, asked in every place', () => {
  it('gives the recorded answer for every role', () => {
    const table = Object.fromEntries(ALL_ROLES.map((role) => [role, ask(role)]));
    expect(table).toEqual({
      Admin: everywhere(true),
      Executive: everywhere(true),
      'Project Manager': everywhere(true),
      Finance: everywhere(true),
      Engineer: everywhere(false),
    });
  });

  it('keeps the places that leave the Billing Officer out apart from the places that go by role alone', () => {
    expect(ask('Finance', 'billing_officer')).toEqual({
      ...everywhere(true),
      ownClaimPane: false, waitingHook: false, expenseDecide: false, imprestPlan: false, imprestChange: false,
    });
  });

  it('reads the one list in policy.ts in every place', () => {
    const recorded = [...h.approvers];
    h.approvers.splice(0, h.approvers.length, 'Finance');
    try {
      // The menus copy the registry when they load, so the registry entry itself must be the one list.
      expect(NAV_REGISTRY.find((entry) => entry.path === '/approvals')?.audience).toBe(h.approvers);
      const { rail: _rail, phoneBar, ...executive } = ask('Executive');
      const { rail: _railYes, phoneBar: _phoneYes, ...none } = everywhere(false);
      expect(executive).toEqual(none);
      expect(phoneBar.listed).toBe(false);
      expect(ask('Finance')).toEqual(everywhere(true));
    } finally {
      h.approvers.splice(0, h.approvers.length, ...recorded);
    }
  });
});

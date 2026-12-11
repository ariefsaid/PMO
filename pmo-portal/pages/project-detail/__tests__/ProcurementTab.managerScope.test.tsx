import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProcurementTab from '../tabs/ProcurementTab';
import { ProcurementBlock } from '@/src/components/procurement/ProcurementBlock';

// PERF-1129: a Project Manager opening a project's Procurement tab must not trigger the company list's
// "own and managed purchases" scope reads (two RPCs); the project list is not narrowed by them.
const scopeCalls = vi.hoisted(() => [] as boolean[]);
vi.mock('@/src/hooks/useProcurementListScope', () => ({
  useProcurementListScope: (isProjectManager: boolean) => { scopeCalls.push(isProjectManager); return { scopeUserId: undefined, ready: true }; },
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpPurchases: () => ({ data: [], isError: false, isPending: false, refetch: vi.fn() }), useErpOrphans: () => ({ data: [], isError: false, refetch: vi.fn() }) }));
vi.mock('../ErpPurchasesSection', () => ({ ErpPurchasesSection: () => null }));
vi.mock('../ErpJournalLinesSection', () => ({ ErpJournalLinesSection: () => null }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProject: () => ({ data: null }),
  useProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurementDetail', () => ({ useProcurementDetail: () => ({ data: undefined, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useBudgetPosition: () => ({ rows: [], hasBudget: false, isPending: false, actualsPending: false }) }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: vi.fn(), busy: false }) }));
vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkErpDocuments: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-pm', org_id: 'org-1' }, role: 'Project Manager' }) }));

const wrap = (node: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ToastProvider>{node}</ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);

describe('Procurement list scope for a Project Manager', () => {
  it("PERF-1129: a project's Procurement tab asks for no manager scope; the company list still does", () => {
    window.matchMedia = ((query: string) => ({ matches: query.includes('min-width:'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
    wrap(<ProcurementTab projectId="p1" />);
    expect(scopeCalls.length).toBeGreaterThan(0);
    expect(scopeCalls.every((asked) => asked === false)).toBe(true);
    scopeCalls.length = 0;
    wrap(<ProcurementBlock />);
    expect(scopeCalls.every((asked) => asked === true)).toBe(true);
    expect(screen.queryAllByRole('searchbox').length).toBeGreaterThan(0);
  });
});

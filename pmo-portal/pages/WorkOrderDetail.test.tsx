import { formatDay } from '@/src/lib/format';
import { describe, it, expect, vi, afterEach, beforeEach, type MockInstance } from 'vitest';
import { act, render, screen, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import i18n from '@/src/lib/i18n';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useWorkOrder, useWorkOrderAllocations, useWorkOrderBoq } from '@/src/hooks/useWorkOrderRecord';
import { workOrderListRepository } from '@/src/lib/repositories/workOrderLists';
import { useWorkOrderAcceptancesFor } from '@/src/hooks/useWorkOrderAcceptances';
import { useIncidentMutations } from '@/src/hooks/useIncidents';
import { preloadWorkOrder } from '@/src/lib/routeData';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { makeTestQueryClient } from '@/test/testQueryClient';

const q = (data: unknown, over: Record<string, unknown> = {}) => ({ data, isPending: false, isError: false, refetch: vi.fn(), ...over });
const issueWaiting = vi.hoisted(() => ({ data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn(), calls: [] as unknown[][] }));
// The category read answers with no organisation category, so the page keeps the source grouping. Null puts it back.
const categoryRead = vi.hoisted(() => ({ over: null as Record<string, unknown> | null }));
vi.mock('@/src/hooks/useWorkOrderCostCategoryMaps', async (original) => ({
  ...(await original<typeof import('@/src/hooks/useWorkOrderCostCategoryMaps')>()),
  useWorkOrderCategoryRollup: () => ({ data: { categories: [], uncategorised: null, unallocated: null, lines: [] }, isPending: false, isError: false, error: null, refetch: vi.fn(), ...categoryRead.over }),
}));
const siteDaySettings = vi.hoisted(() => ({ on: true, pending: false, modules: [] as boolean[], dsr: [] as boolean[] }));
vi.mock('@/src/hooks/useOperationalWaitingRoute', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    useOperationalWaitingRoute: (kind: string, recordId: string | undefined, enabled: boolean) => {
      issueWaiting.calls.push([kind, recordId, enabled]);
      return issueWaiting;
    },
  };
});
// #3852: the header's holder comes from the close-out items and, once those are done, the billing steps.
const holding = vi.hoisted(() => ({ items: [] as unknown[], steps: [] as unknown[], closeout: {} as Record<string, unknown> }));
vi.mock('@/src/hooks/useCloseoutChecklist', async (original) => ({
  ...(await original<typeof import('@/src/hooks/useCloseoutChecklist')>()),
  useWorkOrderCloseoutItems: () => ({ data: holding.items, isPending: false, isError: false, refetch: vi.fn(), ...holding.closeout }),
}));
const historyCalls = vi.hoisted(() => vi.fn());
vi.mock('@/src/hooks/useRecordHistory', () => ({ useRecordHistory: (...args: unknown[]) => { historyCalls(...args); return { data: undefined, isError: false }; } }));
const priceVisibility = vi.hoisted(() => ({ visible: true }));
/** #3191: the scope tab's rate read, stubbed so a test that counts another read's calls sees only its own. */
let scopeRatesRead: MockInstance<typeof workOrderListRepository.scopeRates>;
vi.mock('@/src/hooks/useHidePrices', () => ({ useMaySeePrices: () => priceVisibility.visible }));
const viewerOpen = vi.hoisted(() => vi.fn());
const delayedSurvey = vi.hoisted(() => ({ pending: false, wait: new Promise<void>(() => {}) }));
const delayedCheckpoint = vi.hoisted(() => ({ pending: false, wait: new Promise<void>(() => {}) }));
vi.mock('./work-order-detail/SiteCheckpointFlag', () => ({ SiteCheckpointFlag: () => {
  if (delayedCheckpoint.pending) throw delayedCheckpoint.wait;
  return <div data-testid="checkpoint-flag-stub" />;
} }));
vi.mock('./work-order-detail/SurveySection', () => ({ SurveySection: () => {
  if (delayedSurvey.pending) throw delayedSurvey.wait;
  return null;
} }));
vi.mock('@/src/components/documents/viewerContext', () => ({ useViewerOnDemand: () => ({ open: viewerOpen }) }));
const h = vi.hoisted(() => ({ billingFor: [] as Array<string | undefined>, liveCost: false, showRealPerformance: false, performanceAllowed: true, viewerId: 'u-finance', role: 'Finance', orgId: undefined as string | undefined, wo: null as unknown, alloc: null as unknown, boq: null as unknown, basts: null as unknown, billing: null as unknown,
  docs: null as unknown, issues: null as unknown, tasks: null as unknown, issuesOn: true, claimDocs: null as unknown, lines: null as unknown, money: null as unknown, links: null as unknown, discs: null as unknown, labels: null as unknown, project: null as unknown, canBilling: true, stock: false, pva: { data: undefined, isPending: true, isError: false, refetch: () => undefined } as unknown,
  on: {} as Record<string, boolean>,
  reads: { alloc: [] as unknown[], boq: [] as unknown[], claimDocs: [] as unknown[], issues: [] as unknown[], tasks: [] as unknown[], steps: [] as unknown[], costLines: [] as unknown[], billedMonths: [] as unknown[], disciplines: [] as unknown[], acceptances: [] as unknown[] } }));
vi.mock('@/src/hooks/useWorkOrderRecord', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useWorkOrderRecord')>(), useWorkOrder: vi.fn(() => h.wo), useWorkOrderAllocations: vi.fn((id: string | undefined) => { h.reads.alloc.push(id); return h.alloc; }), useWorkOrderBoq: vi.fn((id: string | undefined) => { h.reads.boq.push(id); return h.boq; }), useWorkOrderClaimDocuments: (id: string | undefined, enabled = true) => { h.reads.claimDocs.push(id); h.on.claimDocs = enabled; return h.claimDocs; } }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: (f: string) => f === 'stock' ? h.stock : f === 'incidents' ? h.issuesOn : false }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({ useWorkOrderAcceptancesFor: vi.fn((id: string | undefined) => { h.reads.acceptances.push([id]); return h.basts; }), useWorkOrderAcceptanceMutations: () => ({ confirm: { isPending: false, mutateAsync: vi.fn().mockResolvedValue({ closingValue: null, dpHeld: 0 }) } }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.viewerId, role: h.role, org_id: h.orgId } }) }));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useWorkOrderBilling: (_p: string, enabled = true, workOrderId?: string) => { h.on.billing = enabled; h.billingFor.push(workOrderId); return h.billing; }, useWorkOrderBilledMonths: (id: string | undefined, enabled: boolean) => { h.reads.billedMonths.push([id, enabled]); h.on.billedMonths = enabled; return { data: undefined, isPending: false, isError: false, refetch: vi.fn() }; } }));
vi.mock('@/src/hooks/useDocuments', () => ({ useWorkOrderDocuments: (_p: string, _w: string | undefined, _l: string[], enabled = true) => { h.on.docs = enabled; return h.docs; } }));
vi.mock('@/src/hooks/useWorkOrderCosts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/hooks/useWorkOrderCosts')>();
  const actualCostHook = actual.useWorkOrderCostMoney;
  return {
  ...actual,
  useWorkOrderCostLines: vi.fn((id: string | null, enabled = true) => { h.reads.costLines.push(id); h.on.costLines = enabled; return h.lines; }), useWorkOrderCostMoney: (...args: Parameters<typeof import('@/src/hooks/useWorkOrderCosts').useWorkOrderCostMoney>) => h.liveCost ? actualCostHook(...args) : h.money, useWorkOrderCostLinks: () => h.links, useCostDisciplines: (enabled: boolean = true) => { h.reads.disciplines.push(enabled); h.on.disciplines = enabled; return h.discs; }, useWorkOrderTimesheetLabels: () => h.labels,
}; });
vi.mock('@/src/hooks/useOrgSwitch', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useOrgSwitch')>(),
  useModuleOn: (module: string, enabled = true) => { siteDaySettings.modules.push(enabled); return module === 'moduleSiteDay' ? siteDaySettings.on : true; },
  useStoredOrgSwitch: () => ({ isPending: siteDaySettings.pending, isFetching: siteDaySettings.pending }),
}));
vi.mock('@/src/hooks/useDsrStockIssue', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useDsrStockIssue')>(),
  useDsrStockSettings: (enabled = true) => { siteDaySettings.dsr.push(enabled); return { data: undefined, isPending: false, isError: false, refetch: vi.fn() }; },
}));
vi.mock('@/src/hooks/useWorkOrderPlanVsActual', async (original) => {
  const actual = await original<typeof import('@/src/hooks/useWorkOrderPlanVsActual')>();
  return { ...actual, useProjectPlanVsActual: (...args: Parameters<typeof actual.useProjectPlanVsActual>) => { h.on.pva = args[1] ?? true; return h.liveCost ? actual.useProjectPlanVsActual(...args) : h.pva; } };
});
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (_action: string, resource: string) => h.canBilling && (resource !== 'workOrderPerformance' || h.performanceAllowed) }));
vi.mock('@/src/components/performance/PerformanceGate', async (original) => {
  const actual = await original<typeof import('@/src/components/performance/PerformanceGate')>();
  return { ...actual, PerformanceGate: ({ children }: { children: React.ReactNode }) => h.showRealPerformance ? <>{children}</> : <actual.PerformanceGate>{children}</actual.PerformanceGate> };
});
vi.mock('./work-order-detail/WorkOrderCheckpoints', () => ({ WorkOrderCheckpoints: () => null }));

// #2578: the quantity-changes section has its own test (QuantityChangesSection.test.tsx); this file pins the existing sections.
vi.mock('./project-detail/tabs/WorkOrderAheadBadge', () => ({ WorkOrderAheadBadge: ({ alertCount, href }: { alertCount: number; href: string }) => alertCount > 0 ? <a data-testid="ahead-link" href={href}>Ahead</a> : null }));
vi.mock('./work-order-detail/QuantityChangesSection', () => ({ QuantityChangesSection: () => null }));
vi.mock('./work-order-detail/WorkOrderChecksSection', () => ({ WorkOrderChecksSection: (p: { workOrderId: string }) => <div data-testid="wo-checks-stub">{p.workOrderId}</div> }));
vi.mock('./work-order-detail/WorkOrderDecision', () => ({ useWorkOrderDecision: () => ({ primaryAction: undefined, menuItems: [], dialogs: null }) }));
vi.mock('./work-order-detail/MissingSection', () => ({ MissingSection: () => null }));
vi.mock('./work-order-detail/SiteReportsSection', () => ({ SiteReportsSection: () => <div data-testid="site-reports-stub" /> }));
vi.mock('./work-order-detail/WorkOrderCrewLink', () => ({ WorkOrderCrewLink: () => <div data-testid="crew-stub" /> }));
vi.mock('@/src/hooks/useBillingSteps', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useBillingSteps')>(), useWorkOrderSteps: vi.fn((workOrderId: string | undefined, enabled = true) => { h.reads.steps.push(workOrderId); h.on.steps = enabled; return { data: enabled ? holding.steps : undefined, isPending: !enabled, isLoading: false, isError: false, refetch: vi.fn() }; }) }));
vi.mock('@/src/hooks/useOrgRoleNames', () => ({ useBuiltInRoleName: () => (k: string) => k }));
// The sections block (#2576) has its own tests (SectionsSection.test.tsx); this page test only places it.
vi.mock('./work-order-detail/SectionsSection', () => ({ SectionsSection: (p: { workOrder: { id: string } }) => <div data-testid="sections-stub">{p.workOrder.id}</div> }));
vi.mock('./work-order-detail/ConsumablePlanSection', () => ({
  ConsumablePlanSection: (p: { workOrderId: string; workOrderStatus: string; project: { project_manager_id: string | null } | null }) =>
    <section data-testid="consumable-plan-stub">{`${p.workOrderId}|${p.workOrderStatus}|${p.project?.project_manager_id ?? 'none'}`}</section>,
}));
// the inspections panel is proven by its own test (InspectionsSection.test.tsx); here only that the page carries it for THIS work order
// #2885: the stock panel has its own test (WorkOrderStockBalance.test.tsx); here only that the page carries it for THIS work order
vi.mock('./stock/WorkOrderStockBalance', () => ({ WorkOrderStockBalance: (p: { workOrderId: string; currency: string }) => <div data-testid="wo-stock-stub">{`${p.workOrderId}|${p.currency}`}</div> }));
vi.mock('./work-order-detail/InspectionsSection', () => ({ InspectionsSection: ({ workOrderId }: { workOrderId: string }) => <div data-testid="inspections-section">{workOrderId}</div> }));
vi.mock('./work-order-detail/ResponsiblePersonSection', () => ({ ResponsiblePersonSection: ({ workOrderId }: { workOrderId: string }) => <div data-testid="responsible-person-stub">{workOrderId}</div> }));
// #3490: the strip's position is what this page owns; the safety panel has its own test (SafetySection.test.tsx).
vi.mock('./work-order-detail/SafetySection', async (importOriginal) => ({
  ...await importOriginal<typeof import('./work-order-detail/SafetySection')>(),
  SafetyTodayLink: () => <div data-testid="safety-today-strip" />,
}));
const listModuleLoads = vi.hoisted(() => [] as string[]);
vi.mock('./project-detail/tabs/TasksTab', () => { listModuleLoads.push('tasks'); return ({ default: (p: { projectId: string; workOrderId?: string }) => <div data-testid="wo-tasks-tab-stub">{`${p.projectId}|${p.workOrderId ?? ''}`}</div> }); });
vi.mock('./incidents/IncidentsList', () => { listModuleLoads.push('issues'); return ({ IncidentsList: (p: { scope?: { projectId?: string; workOrderId?: string }; embedded?: boolean }) => <div data-testid="wo-issues-tab-stub">{`${p.scope?.projectId ?? ''}|${p.scope?.workOrderId ?? ''}|${String(Boolean(p.embedded))}`}</div> }); });

vi.mock('./work-order-detail/ClientMaterialSection', () => ({
  ClientMaterialSection: ({ workOrderId, markedRequisitionId }: { workOrderId: string; markedRequisitionId?: string | null }) =>
    <div data-testid="client-material-stub" data-wo={workOrderId} data-marked={markedRequisitionId ?? undefined} />,
}));
// #3853: the counts have their own test (MaterialIndex.test.tsx); this page owns the gates it is given.
vi.mock('./work-order-detail/MaterialIndex', () => ({
  MaterialIndex: (p: { workOrderId: string; showStock: boolean; showClient: boolean }) => <div data-testid="material-index-stub">{`${p.workOrderId}|${p.showStock}|${p.showClient}`}</div>,
}));
vi.mock('./work-order-detail/WorkOrderEquipmentSection', () => ({
  WorkOrderEquipmentSection: (p: { workOrderId: string; workOrderStatus: string; costHref?: string | null }) =>
    <div data-testid="wo-equipment-stub" data-cost-href={p.costHref ?? 'none'}>{`${p.workOrderId}|${p.workOrderStatus}`}</div>,
}));
// #3873: this page owns the order of the cost blocks; the daily target and the revenue plan have their own tests.
const revenuePlan = vi.hoisted(() => ({ on: false, mounts: 0 }));
vi.mock('./work-order-detail/DailyTargetGate', async () => {
  const React = await import('react');
  const { usePlanFigureReport } = await import('./work-order-detail/PlanFiguresContext');
  const Card = () => {
    React.useState(() => ++revenuePlan.mounts);
    usePlanFigureReport('daily', [{ key: 'targetMonth', label: 'Daily target this month', value: '1', caption: '', state: 'value' }], () => undefined);
    return <div data-testid="wo-page-daily-target" />;
  };
  return { DailyTargetGate: () => revenuePlan.on ? <Card /> : null };
});
vi.mock('./work-order-detail/RevenuePlanGate', () => ({ RevenuePlanGate: () => revenuePlan.on ? <div data-testid="wo-page-revenue-plan" /> : null }));
vi.mock('./project-detail/WorkOrderCostVariations', () => ({
  WorkOrderCostVariations: ({ workOrderId }: { workOrderId: string }) => <div data-testid="wo-cost-variations-stub">{workOrderId}</div>,
}));
vi.mock('./materialRequests/WorkOrderUsageWarningBanner', () => ({
  WorkOrderUsageWarningBanner: ({ workOrderId }: { workOrderId: string }) => <div data-testid="wo-usage-warning-stub">{workOrderId}</div>,
}));
vi.mock('./work-order-detail/WorkOrderDocumentActions', () => ({
  WorkOrderDocumentActions: (p: {
    folderDoc: { id: string } | null;
    children: (s: { headerActions: null; folderTree: React.ReactNode; renderRowAction: () => null; hiddenInput: null }) => React.ReactNode;
  }) => p.children({
    headerActions: null,
    folderTree: p.folderDoc ? <div data-testid="wo-folder-stub">{p.folderDoc.id}</div> : null,
    renderRowAction: () => null,
    hiddenInput: null,
  }),
}));

const providerMounts = vi.hoisted(() => ({ count: 0 }));
vi.mock('./work-order-detail/PlanFiguresProvider', async (original) => {
  const { PlanFiguresProvider } = await original<typeof import('./work-order-detail/PlanFiguresProvider')>();
  const React = await import('react');
  return { PlanFiguresProvider: ({ children }: { children: React.ReactNode }) => {
    const [instance] = React.useState(() => ++providerMounts.count);
    return <PlanFiguresProvider><div data-testid="figure-provider-instance" data-instance={instance}>{children}</div></PlanFiguresProvider>;
  } };
});

import WorkOrderDetail from './WorkOrderDetail';

const closeoutItem = (name: string, over: Record<string, unknown> = {}) => ({ id: name, position: 1, name, required: true, startedOn: null, doneOn: null, ownerJobRole: null, dependsOnId: null, ...over });

const RouteSwitch: React.FC = () => {
  const navigate = useNavigate();
  return <button onClick={() => { h.wo = q({ ...WO, id: 'w2', wo_number: 'WO-2' }); navigate('/work-orders/w2/cost'); }}>Switch work order</button>;
};

const CurrentLocation: React.FC = () => {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="current-location">{pathname}{search}{hash}</output>;
};

/** A person closes an issue from the Issues tab — the edit that must move the tab's own badge (#3249). */
const IssueCloser: React.FC = () => {
  const { transition } = useIncidentMutations();
  return <button onClick={() => transition.mutate({ id: 'i1', status: 'Closed' })}>close issue</button>;
};

const WO = {
  id: 'w1', project_id: 'p1', wo_number: 'WO-0007', title: 'Pump install', status: 'Issued', currency: 'IDR', order_value: 1500000, client_po_number: 'PO-9',
  // #3249: the record read carries its project and the three counts.
  project: { id: 'p1', name: 'Plant A', project_manager_id: 'pm-1', client: { id: 'c1', name: 'Acme' } },
  counts: { openTasks: 0, openIssues: 0, materialAlerts: 0 },
};
const ln = (source: string, id: string, disciplineId: string | null) => ({ source, recordId: id, projectId: 'p1', workOrderId: 'w1', disciplineId, occurredOn: '2026-02-01', reference: id, quantity: null, quantityUnit: null });
const bundleWire = (rows: unknown[], error: unknown = null) => ({ data: { costAmounts: { data: error ? null : rows, error }, idleCost: { data: [], error: null, skipped: false }, performance: { data: { enabled: false }, error: null, skipped: false } }, error: null });
/** Opens the page at a full router entry (path, query, or legacy hash). */
const waitForPanel = () => waitFor(() => expect(screen.queryAllByTestId(/^wo-(area|band)-loading$/)).toHaveLength(0), { timeout: 10_000 });
const renderEntry = async (entry: string) => {
  const view = render(
  <QueryClientProvider client={makeTestQueryClient()}>
    <ToastProvider>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/work-orders/:id/:area" element={<><WorkOrderDetail /><CurrentLocation /><RouteSwitch /></>} />
          <Route path="/work-orders/:id" element={<><WorkOrderDetail /><CurrentLocation /><RouteSwitch /></>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>
  </QueryClientProvider>,
  );
  await waitForPanel();
  return view;
};
/** Opens the page, or one of its areas by its path segment (`/work-orders/w1/cost`). */
const openLedgerFromFigures = async () => { await userEvent.click(await screen.findByRole('button', { name: 'Review cost records' }, { timeout: 10_000 })); };
/** The cost ledger is not drawn under the breakdown: these tests open it at its records destination. */
const renderLedger = async () => {
  const view = await renderEntry('/work-orders/w1/cost?costRecords=1');
  await waitFor(() => { const ledger = document.getElementById('work-order-cost-ledger'); expect(ledger?.textContent).toBeTruthy(); expect(ledger!.querySelector('[aria-busy="true"]')).toBeNull(); }, { timeout: 10_000 });
  return view;
};
const renderPage = (area?: string) => renderEntry(`/work-orders/w1${area ? `/${area}` : ''}`);
/** A person opens an area by its tab. */
const openArea = async (name: RegExp) => {
  await act(async () => { await userEvent.click(screen.getByRole('tab', { name })); });
  await waitFor(() => expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true'), { timeout: 10_000 });
  await waitForPanel();
};

beforeEach(async () => {
  revenuePlan.on = false; revenuePlan.mounts = 0;
  h.liveCost = false; h.showRealPerformance = false; h.performanceAllowed = true; h.viewerId = 'u-finance'; h.role = 'Finance'; h.orgId = undefined;
  delayedSurvey.pending = false;
  delayedCheckpoint.pending = false;
  await i18n.changeLanguage('en');
  // One open required item is the usual state of an issued work order, and keeps the header off the billing steps.
  holding.items = [closeoutItem('Closing report')]; holding.steps = []; holding.closeout = {};
  issueWaiting.data = undefined; issueWaiting.isPending = false; issueWaiting.isError = false; issueWaiting.refetch.mockReset(); issueWaiting.calls.length = 0;
  priceVisibility.visible = true;
  scopeRatesRead = vi.spyOn(workOrderListRepository, 'scopeRates').mockResolvedValue({});
  historyCalls.mockClear();
  h.canBilling = true;
  h.stock = false;
  h.pva = { data: undefined, isPending: true, isError: false, refetch: () => undefined };
  h.wo = q(WO);
  h.alloc = q([{ id: 'l1', boq_item_id: 'b1', quantity: 10 }]);
  h.boq = q([{ id: 'b1', rate: 100, item_code: 'A1', unit: 'm', earning_basis: 'measured', description: 'Pipe' }]);
  h.basts = q([{ id: 'a1', work_order_id: 'w1', status: 'Confirmed', is_final: false, acceptance_date: '2026-03-01', document_id: 'd1', lines: [{ boq_item_id: 'b1', quantity: 5 }] },
    { id: 'a2', work_order_id: 'other', status: 'Confirmed', is_final: false, acceptance_date: '2026-03-02', document_id: null, lines: [{ boq_item_id: 'b1', quantity: 9 }] }]);
  h.billing = q([{ workOrderId: 'w1', currency: 'IDR', invoiced: 10, pending: 20, paid: 30, remaining: 40, figuresComplete: true }]);
  h.claimDocs = q([]);
  h.issues = q([]); h.tasks = q(0); h.issuesOn = true;
  h.docs = q([{ id: 'd1', title: 'BAST scan' }, { id: 'd2', title: 'Unrelated' }]);
  h.lines = q({ purchase_order: [ln('purchase_order', 'po1', 'd1'), ln('purchase_order', 'po2', null)], vendor_bill: [], timesheet_entry: [] });
  h.money = q({ purchase_order: { po1: { amount: 100, currency: 'IDR' }, po2: { amount: 50, currency: 'IDR' } } });
  h.links = q({});
  h.labels = q({});
  h.discs = q([{ id: 'd1', code: 'MECH', name: 'Mechanical' }]);
  h.on = {};
  siteDaySettings.on = true; siteDaySettings.pending = false;
  siteDaySettings.modules.length = 0;
  siteDaySettings.dsr.length = 0;
  for (const key of Object.keys(h.reads) as Array<keyof typeof h.reads>) h.reads[key].length = 0;
});

describe('WorkOrderDetail', () => {
  describe('#3852 who holds an issued work order', () => {
    const issued = { ...WO, responsible_person_id: 'engineer-1', responsible_person: { full_name: 'Dewi Engineer' }, project: { ...WO.project, pm: { full_name: 'Maya Manager' } } };
    const line = () => within(screen.getByTestId('record-header')).getByTestId('wo-issued-holder');
    const billingStep = { id: 's1', position: 1, name: 'Send the invoice', ownerRoleKey: 'finance_manager', assigneeName: null, startedOn: '2026-01-02', doneOn: null, skippedOn: null, documents: [] };
    it('names the job role that owns the open required item, not the field engineer', async () => {
      h.wo = q(issued);
      holding.items = [closeoutItem('Test certificate', { ownerJobRole: 'quality_inspector' })];
      holding.steps = [billingStep];
      await renderPage();
      expect(line()).toHaveTextContent('Held by quality_inspector. Next: complete the close-out item “Test certificate”.');
      expect(line()).not.toHaveTextContent('Dewi Engineer');
    });
    it('names the project manager for an open required item with no owner', async () => {
      h.wo = q(issued);
      await renderPage();
      expect(line()).toHaveTextContent('Held by Maya Manager (project manager). Next: complete the close-out item “Closing report”.');
    });
    it('names who holds the current billing step once no required item is open', async () => {
      h.wo = q(issued);
      holding.items = [closeoutItem('Closing report', { doneOn: '2026-01-01' })];
      holding.steps = [billingStep];
      await renderPage();
      expect(line()).toHaveTextContent('Held by finance_manager. Next: complete the billing step “Send the invoice”.');
    });
    it('asks the project manager to close when no required item and no billing step is open', async () => {
      h.wo = q(issued);
      holding.items = [closeoutItem('Closing report', { doneOn: '2026-01-01' })];
      await renderPage();
      expect(line()).toHaveTextContent('Held by Maya Manager (project manager). Next: close this work order.');
    });
    it('names nobody while the close-out items load, and offers a retry when they fail', async () => {
      h.wo = q(issued);
      holding.closeout = { data: undefined, isPending: true };
      const view = await renderPage();
      expect(within(line()).getByRole('status', { name: 'Loading holder' })).toBeInTheDocument();
      view.unmount();
      holding.closeout = { data: undefined, isError: true };
      await renderPage();
      expect(within(line()).getByRole('button', { name: 'Retry' })).toBeVisible();
    });
  });

  it('shows the responsible engineer and the issued next step in the header', async () => {
    holding.items = [];
    h.wo = q({ ...WO, responsible_person_id: 'engineer-1', responsible_person: { full_name: 'Dewi Engineer' }, project: { ...WO.project, pm: { full_name: 'Maya Manager' } } });
    await renderPage();
    expect(within(screen.getByTestId('record-header')).getByTestId('wo-issued-holder')).toHaveTextContent('Held by Dewi Engineer (site engineer). Next: finish the work.');
  });

  it('falls back to the project manager only when no engineer is assigned', async () => {
    holding.items = [];
    h.wo = q({ ...WO, responsible_person_id: null, responsible_person: null, project: { ...WO.project, pm: { full_name: 'Maya Manager' } } });
    await renderPage();
    expect(within(screen.getByTestId('record-header')).getByTestId('wo-issued-holder')).toHaveTextContent('Held by Maya Manager (project manager). Next: finish the work.');
  });

  it('does not substitute the manager when the assigned engineer cannot be read', async () => {
    holding.items = [];
    h.wo = q({ ...WO, responsible_person_id: 'engineer-1', responsible_person: null, project: { ...WO.project, pm: { full_name: 'Maya Manager' } } });
    await renderPage();
    const line = within(screen.getByTestId('record-header')).getByTestId('wo-issued-holder');
    expect(line).toHaveTextContent('Assigned site engineer is not available to show');
    expect(line).not.toHaveTextContent('Maya Manager');
  });

  it('explains when an issued order has neither engineer nor project manager', async () => {
    holding.items = [];
    h.wo = q({ ...WO, responsible_person_id: null, responsible_person: null, project: { ...WO.project, project_manager_id: null, pm: null } });
    await renderPage();
    expect(within(screen.getByTestId('record-header')).getByTestId('wo-issued-holder')).toHaveTextContent('No site engineer or project manager is assigned');
  });

  it('does not claim the project manager is unset when the project is unavailable', async () => {
    h.wo = q({ ...WO, responsible_person_id: null, responsible_person: null, project: null });
    await renderPage();
    expect(within(screen.getByTestId('record-header')).getByTestId('wo-issued-holder')).toHaveTextContent('Project manager is not available to show');
  });

  it('keeps the material alert link in the band below the header', async () => {
    h.wo = q({ ...WO, counts: { ...WO.counts, materialAlerts: 2 } });
    await renderPage();
    const link = screen.getByTestId('ahead-link');
    expect(screen.getByTestId('wo-record-band')).toContainElement(link);
    expect(screen.getByTestId('record-header')).not.toContainElement(link);
    expect(link).toHaveAttribute('href', '/projects/p1/orders?wo=w1');
  });

  it('opens and closes the work order history in one drawer', async () => {
    // The drawer loads the history view on demand. Load that module first so the test measures the drawer, not a cold module transform.
    await import('@/src/components/history/RecordHistory');
    await renderPage();
    expect(historyCalls).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'History' }));
    expect(await screen.findByRole('dialog', { name: 'History' })).toBeVisible();
    await waitFor(() => expect(historyCalls).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'work_order', entityId: 'w1' })));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'History' })).not.toBeInTheDocument());
  });

  it('does not read cancellation history for a non-cancelled order', async () => {
    await renderPage();
    expect(historyCalls).not.toHaveBeenCalled();
  });

  it('#3952 shows the short name and the type in the header when the order has them, and nothing when it has not', async () => {
    h.wo = q({ ...WO, short_name: 'Jetty fab', type_label: 'Fabrication' });
    await renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByTestId('wo-short-name')).toHaveTextContent('Short name Jetty fab');
    expect(within(header).getByTestId('wo-type')).toHaveTextContent('Type Fabrication');
  });

  describe('#3952 changing the short name and the type after issue', () => {
    const named = { ...WO, short_name: 'Jetty fab', work_order_type_id: 't-fab', type_label: 'Fabrication' };
    let listRead: MockInstance<typeof workOrderListRepository.list>;
    let typeRead: MockInstance<typeof workOrderListRepository.types>;
    beforeEach(() => {
      h.orgId = 'o1';
      listRead = vi.spyOn(workOrderListRepository, 'list').mockImplementation(async (kind) => (kind === 'area' ? [{ id: 'a1', code: 'N', name: 'North yard', description: null, archived_at: null }] : []) as never);
      typeRead = vi.spyOn(workOrderListRepository, 'types').mockResolvedValue([{ id: 't-fab', label: 'Fabrication', archived_at: null }] as never);
    });
    afterEach(() => { listRead.mockRestore(); typeRead.mockRestore(); });

    it('is the card directly above the places on the first tab, and the types are read once', async () => {
      h.wo = q(named);
      await renderPage();
      const panel = await screen.findByTestId('wo-name-type');
      const places = await screen.findByTestId('wo-site-location');
      const cards = [...document.querySelectorAll('[data-testid="wo-area-scope"] [data-slot="card"]')];
      expect(cards.slice(0, 2)).toEqual([panel, places]);
      expect(panel).toHaveTextContent('Short nameJetty fab');
      expect(panel).toHaveTextContent('TypeFabrication');
      expect(typeRead).toHaveBeenCalledTimes(1);
    });

    it('reads no type before the first tab is opened', async () => {
      h.wo = q(named);
      await renderPage('documents');
      expect(typeRead).not.toHaveBeenCalled();
      expect(screen.queryByTestId('wo-name-type')).toBeNull();
    });

    it('a save updates the header', async () => {
      const actualRecord = await vi.importActual<typeof import('@/src/hooks/useWorkOrderRecord')>('@/src/hooks/useWorkOrderRecord');
      const { repositories } = await vi.importActual<typeof import('@/src/lib/repositories')>('@/src/lib/repositories');
      let current: Record<string, unknown> = { ...named, org_id: 'o1' };
      const get = vi.spyOn(repositories.workOrder, 'get').mockImplementation(async () => current as never);
      const write = vi.spyOn(repositories.workOrder, 'setTypeShortName').mockImplementation(async (_id, v) => { current = { ...current, short_name: v.shortName }; });
      const previous = vi.mocked(useWorkOrder).getMockImplementation()!;
      vi.mocked(useWorkOrder).mockImplementation(actualRecord.useWorkOrder);
      try {
        await renderPage();
        const header = () => within(screen.getByTestId('record-header')).getByTestId('wo-short-name');
        await waitFor(() => expect(header()).toHaveTextContent('Short name Jetty fab'));
        await userEvent.click(await screen.findByRole('button', { name: 'Change: Short name' }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.clear(within(dialog).getByRole('textbox'));
        await userEvent.type(within(dialog).getByRole('textbox'), 'Tank farm');
        await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(header()).toHaveTextContent('Short name Tank farm');
        expect(write.mock.calls).toEqual([['w1', { shortName: 'Tank farm' }]]);
      } finally {
        vi.mocked(useWorkOrder).mockImplementation(previous);
        get.mockRestore(); write.mockRestore();
      }
    });
  });

  it('#3952 a work order without the new values shows neither', async () => {
    await renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).queryByTestId('wo-short-name')).toBeNull();
    expect(within(header).queryByTestId('wo-type')).toBeNull();
  });

  it('shows the name and all four facts without a details toggle', async () => {
    await renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByRole('heading', { name: 'Pump install' })).toBeVisible();
    expect(within(header).getByText('WO-0007')).toBeVisible();
    for (const label of ['Project', 'Client', 'Order value', 'Progress']) expect(within(header).getByText(label)).toBeVisible();
    expect(within(header).getByTestId('wo-complete')).toHaveTextContent('50%');
    expect(within(header).getByText('Weighted by contract line value')).toBeVisible();
    expect(within(header).queryByTestId('record-header-details-toggle')).toBeNull();
  });

  it('explains a hidden order value without revealing it', async () => {
    priceVisibility.visible = false;
    await renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).queryByTestId('wo-order-value')).toBeNull();
    expect(within(header).queryByText('Order value', { selector: 'div.text-xs' })).toBeNull();
    expect(within(header).getByTestId('record-header-hidden-line')).toHaveTextContent('1 figure hidden for your role: Order value · Ask an administrator for access');
  });

  it('distinguishes loading, unknown and zero figures', async () => {
    h.alloc = q(undefined, { isPending: true });
    h.wo = q({ ...WO, order_value: null });
    const view = await renderPage();
    let header = screen.getByTestId('record-header');
    expect(within(header).getByText('Not yet known')).toBeVisible();
    expect(within(header).getByText('Loading…')).toBeInTheDocument();
    view.unmount();
    h.wo = q({ ...WO, order_value: 0 });
    h.alloc = q([]); h.boq = q([]); h.basts = q([]);
    await renderPage();
    header = screen.getByTestId('record-header');
    expect(within(header).getByText('No order value recorded')).toBeVisible();
    expect(within(header).getByText('Not yet known')).toBeVisible();
  });

  it('shows 0% with its caption when contract lines are allocated and none is accepted yet', async () => {
    h.basts = q([]);
    await renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByTestId('wo-complete')).toHaveTextContent('0%');
    expect(within(header).getByText('No progress accepted yet')).toBeVisible();
  });

  it('does not show stale progress when a source fails', async () => {
    h.basts = q([], { isError: true });
    await renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).queryByTestId('wo-complete')).toBeNull();
    expect(within(header).getByText('Could not load')).toBeVisible();
  });

  it.each([
    ['both dates in the one date format', '2026-01-05', '2026-03-20'],
    ['a dash for a date that is not set', null, null],
  ])('#3846 the header shows %s after the progress', async (_name, start, end) => {
    h.wo = q({ ...WO, start_date: start, end_date: end });
    await renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.getByText('Progress').compareDocumentPosition(header.getByText('Start'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(header.getByText('Start').compareDocumentPosition(header.getByText('End'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(header.getByTestId('wo-start-date').textContent).toBe(start ? formatDay(start) : '—');
    expect(header.getByTestId('wo-end-date').textContent).toBe(end ? formatDay(end) : '—');
  });

  it('#3845 says progress is hidden for the role, with no Retry, when a source is refused', async () => {
    h.basts = q(undefined, { isError: true, error: { code: '42501' } });
    await renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Hidden for your role')).toBeVisible();
    expect(within(header).queryByText('Could not load')).toBeNull();
    expect(within(header).queryByRole('button', { name: /retry|try again/i })).toBeNull();
  });

  it('#3088 waits to read site-location settings until the section approaches the viewport', async () => {
    const callbacks: IntersectionObserverCallback[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) { callbacks.push(callback); }
      observe() {}
      disconnect() {}
    });
    const view = render(
      <QueryClientProvider client={makeTestQueryClient()}><ToastProvider>
        <MemoryRouter initialEntries={['/work-orders/w1']}>
          <Routes><Route path="/work-orders/:id" element={<WorkOrderDetail />} /></Routes>
        </MemoryRouter>
      </ToastProvider></QueryClientProvider>,
    );
    try {
      expect(await screen.findByTestId('scope-lines', {}, { timeout: 10_000 })).toBeVisible();
      expect(siteDaySettings.dsr).toEqual([]);
      act(() => callbacks.forEach(callback => callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)));
      await waitFor(() => expect(siteDaySettings.dsr).toContain(true), { timeout: 10_000 });
    } finally {
      view.unmount();
      vi.unstubAllGlobals();
    }
  });

  it('#3088 opens a direct site-location link without waiting for scrolling', async () => {
    vi.stubGlobal('IntersectionObserver', class {
      observe() {}
      disconnect() {}
    });
    const view = render(
      <QueryClientProvider client={makeTestQueryClient()}><ToastProvider>
        <MemoryRouter initialEntries={['/work-orders/w1#site-location']}>
          <Routes><Route path="/work-orders/:id" element={<WorkOrderDetail />} /></Routes>
        </MemoryRouter>
      </ToastProvider></QueryClientProvider>,
    );
    try {
      await waitFor(() => expect(siteDaySettings.dsr).toContain(true), { timeout: 10_000 });
    } finally {
      view.unmount();
      vi.unstubAllGlobals();
    }
  });

  it('#3088 shows the scope while the independent checkpoint flag loads', async () => {
    delayedCheckpoint.pending = true;
    const view = render(
      <QueryClientProvider client={makeTestQueryClient()}><ToastProvider>
        <MemoryRouter initialEntries={['/work-orders/w1']}>
          <Routes><Route path="/work-orders/:id" element={<WorkOrderDetail />} /></Routes>
        </MemoryRouter>
      </ToastProvider></QueryClientProvider>,
    );
    try {
      expect(await screen.findByTestId('scope-lines', {}, { timeout: 10_000 })).toBeVisible();
      expect(screen.queryByTestId('checkpoint-flag-stub')).not.toBeInTheDocument();
    } finally {
      delayedCheckpoint.pending = false;
      view.unmount();
    }
  });

  it('shows billing figures while a later survey section is still loading', async () => {
    delayedSurvey.pending = true;
    const view = render(
      <QueryClientProvider client={makeTestQueryClient()}><ToastProvider>
        <MemoryRouter initialEntries={['/work-orders/w1/billing']}>
          <Routes><Route path="/work-orders/:id/:area" element={<WorkOrderDetail />} /></Routes>
        </MemoryRouter>
      </ToastProvider></QueryClientProvider>,
    );
    try {
      expect(await screen.findByTestId('billing-invoiced')).toHaveTextContent('10');
    } finally {
      delayedSurvey.pending = false;
      view.unmount();
    }
  });
  it('loads site-location settings when the section mounts and skips them on Documents', async () => {
    const scope = await renderPage();
    expect(siteDaySettings.modules[0]).toBe(true);
    expect(siteDaySettings.dsr[0]).toBe(true);
    scope.unmount();

    siteDaySettings.modules.length = 0;
    siteDaySettings.dsr.length = 0;
    await renderPage('documents');
    expect(siteDaySettings.modules).toEqual([false]);
    expect(siteDaySettings.dsr).toEqual([]);
  });

  it('loads the DSR settings only for the scope panel while sharing module settings with other panels', async () => {
    await renderPage('material');
    expect(siteDaySettings.modules[0]).toBe(true);
    expect(siteDaySettings.dsr).toEqual([]);
  });

  it('does not load the issue and task list modules when opening scope', async () => {
    await renderPage();
    expect(listModuleLoads).not.toContain('issues');
    expect(listModuleLoads).not.toContain('tasks');
  });
  it('retries the shared scope read once, alongside acceptances', async () => {
    const allocations = q(undefined, { isError: true });
    const boq = q(undefined, { isError: true });
    const acceptances = q(undefined, { isError: true });
    h.alloc = allocations; h.boq = boq; h.basts = acceptances;
    await renderPage();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Retry' }));
    expect(allocations.refetch).toHaveBeenCalledTimes(1);
    expect(boq.refetch).not.toHaveBeenCalled();
    expect(acceptances.refetch).toHaveBeenCalledTimes(1);
  });
  it('starts each lower section read only when its section is shown', async () => {
    const observers: Array<() => void> = [];
    const margins: string[] = [];
    class Observer {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        margins.push(options?.rootMargin ?? '');
        observers.push(() => callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
      }
      observe() {} disconnect() {} unobserve() {} takeRecords() { return []; }
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    try {
      await renderPage();
      expect(screen.queryByTestId('sections-stub')).not.toBeInTheDocument();
      expect(screen.queryByTestId('crew-stub')).not.toBeInTheDocument();
      expect(screen.queryByTestId('site-reports-stub')).not.toBeInTheDocument();
      expect(observers).toHaveLength(4);
      expect(margins).toEqual(['0px', '0px', '0px', '0px']);
      act(() => observers[0]());
      await waitFor(() => expect(siteDaySettings.dsr).toContain(true), { timeout: 10_000 });
      expect(screen.queryByTestId('sections-stub')).not.toBeInTheDocument();
      act(() => observers[1]());
      expect(screen.getByTestId('sections-stub')).toHaveTextContent('w1');
      expect(screen.queryByTestId('crew-stub')).not.toBeInTheDocument();
      expect(screen.queryByTestId('site-reports-stub')).not.toBeInTheDocument();
      act(() => observers[2]());
      expect(screen.getByTestId('crew-stub')).toBeInTheDocument();
      act(() => observers[3]());
      expect(screen.getByTestId('site-reports-stub')).toBeInTheDocument();
    } finally { vi.unstubAllGlobals(); }
  });

  it('marks the header as first content on every area, so the deferred reads of the Billing area can start', async () => {
    const view = await renderPage('billing');
    expect(view.container.querySelector('[data-first-content="ready"]')).toHaveTextContent('WO-0007');
  });

  it('shows the work order header before starting the Checks detail reads', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    try {
      const view = await renderPage('checks');
      expect(screen.getByTestId('wo-order-value')).toBeInTheDocument();
      expect(view.container.querySelector('[data-first-content="ready"]')).toHaveTextContent('WO-0007');
      expect(h.reads.alloc.at(-1)).toBeUndefined();
      expect(h.reads.boq.at(-1)).toBeUndefined();
      expect(h.reads.acceptances.at(-1)).toEqual([undefined]);
      expect(h.on.steps).toBe(false);
      expect(screen.queryByTestId('inspections-section')).not.toBeInTheDocument();
      expect(screen.queryByTestId('safety-today-strip')).not.toBeInTheDocument();
      act(() => { frames.shift()?.(0); });
      expect(h.on.steps).toBe(false);
      act(() => { frames.shift()?.(16); });
      await waitFor(() => expect(screen.getByTestId('inspections-section')).toHaveTextContent('w1'));
      expect(screen.getByTestId('safety-today-strip')).toBeInTheDocument();
      expect(h.reads.alloc.at(-1)).toBe('w1');
      expect(h.reads.boq.at(-1)).toBe('w1');
      expect(h.reads.acceptances.at(-1)).toEqual(['w1']);
      expect(h.on.steps).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });

  it('#2919 every route prefetch is also read by the work order page on its first render', async () => {
    const record = await vi.importActual<typeof import('@/src/hooks/useWorkOrderRecord')>('@/src/hooks/useWorkOrderRecord');
    vi.mocked(useWorkOrder).mockImplementationOnce(record.useWorkOrder);
    vi.mocked(useWorkOrderAllocations).mockImplementationOnce(record.useWorkOrderAllocations);
    vi.mocked(useWorkOrderBoq).mockImplementationOnce(record.useWorkOrderBoq);
    const acceptances = await vi.importActual<typeof import('@/src/hooks/useWorkOrderAcceptances')>('@/src/hooks/useWorkOrderAcceptances');
    vi.mocked(useWorkOrderAcceptancesFor).mockImplementationOnce(acceptances.useWorkOrderAcceptancesFor);
    const client = new QueryClient();
    const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue(undefined);
    const wasOnline = onlineManager.isOnline();
    onlineManager.setOnline(false);
    h.orgId = 'o1';
    try {
      preloadWorkOrder(client, h.orgId, 'w1');
      const page = render(
        <QueryClientProvider client={client}>
          <ToastProvider>
            <MemoryRouter initialEntries={['/work-orders/w1']}>
              <Routes><Route path="/work-orders/:id" element={<WorkOrderDetail />} /></Routes>
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>,
      );
      try {
        const prefetchedKeys = prefetch.mock.calls.map(([options]) => options.queryKey);
        // #3063, #3733: the record, its allocations with contract lines, and its acceptances start from the route.
        expect(prefetchedKeys).toHaveLength(3);
        expect(prefetchedKeys).toContainEqual(['work-order-acceptances', 'o1', 'work-order', 'w1']);
        expect(prefetchedKeys).toContainEqual(['work-order-lines', 'o1', 'wo', 'w1', 'scope']);
        expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual(expect.arrayContaining(prefetchedKeys));
      } finally {
        page.unmount();
      }
    } finally {
      client.clear();
      h.orgId = undefined;
      onlineManager.setOnline(wasOnline);
    }
  });


  it('#2895 the reads that need only the route id start together with the record read, not after it', async () => {
    h.wo = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    await renderPage();
    // the record is still loading — the page shows its loading shell and no header yet
    expect(screen.queryByTestId('wo-order-value')).toBeNull();
    // every read keyed by the work-order id is already in flight with that id
    expect(h.reads.steps).toEqual(['w1']);
    expect(h.reads.alloc).toEqual(['w1']);
    expect(h.reads.claimDocs).toEqual(['w1']);
    // #3249: the tab counts ride the record read, so the page reads no list at all; each tab's list reads when it shows
    expect(h.reads.tasks).toEqual([]);
    expect(h.reads.issues).toEqual([]);
    expect(h.reads.costLines).toEqual(['w1']);
    // the other tabs' reads carry the same id and no record dependency; #3079 keeps them off until their tab shows
    expect(h.reads.billedMonths).toEqual([['w1', false]]);
    expect(h.reads.disciplines).toEqual([false]);
  });

  it('draws the header-shaped skeleton while the record loads, with a back link and no generic detail silhouette', async () => {
    h.wo = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    await renderPage();
    expect(screen.getByTestId('record-shell-skeleton')).toBeInTheDocument();
    expect(document.querySelector('[data-skeleton-shape="detail"]')).toBeNull();
  });

  it('gives the project fact the whole row on a phone', async () => {
    await renderPage();
    expect(within(screen.getByTestId('record-header')).getByText('Project').parentElement).toHaveClass('max-sm:col-span-full');
  });

  it('#3079 first load reads only what the first tab shows; the others wait for their tab', async () => {
    await renderPage();
    // Scope tab: the record, its lines and scope figures, the open counts on the tab strip. Nothing from the other tabs.
    expect(h.on).toEqual({ steps: false, claimDocs: false, billing: false, billedMonths: false, docs: false, costLines: false, disciplines: false, pva: false });
  });
  it.each([
    ['Cost and plan', { costLines: true, disciplines: true, pva: true }],
    ['Billing', { billing: true, billedMonths: true }],
    ['Inspections and close-out', { steps: true }],
    ['Documents and safety', { claimDocs: true, docs: true }],
  ])('#3079 opening %s starts exactly its own reads', async (name, expected) => {
    await renderPage();
    await openArea(new RegExp(`^${name}`));
    await waitFor(() => expect(Object.entries(h.on).filter(([, v]) => v).map(([k]) => k).sort()).toEqual(Object.keys(expected).sort()));
  });
  it('#3079 a deep link to a tab reads only that tab, and the first tab then reads nothing extra', async () => {
    await renderPage('cost');
    expect(Object.entries(h.on).filter(([, v]) => v).map(([k]) => k).sort()).toEqual(['costLines', 'disciplines', 'pva']);
  });
  it('#3249 the tab count costs the first load no list read, and the scope header figure is still drawn', async () => {
    await renderPage();
    expect(h.reads.issues).toEqual([]);
    expect(h.reads.tasks).toEqual([]);
    expect(screen.getByTestId('wo-complete')).toBeTruthy();
  });

  it('#3249 opening the Issues tab shows its own scoped list, and the Tasks tab its own', async () => {
    await renderPage();
    await openArea(/^Issues/);
    expect(screen.getByTestId('wo-issues-tab-stub')).toBeTruthy();
    await openArea(/^Tasks/);
    expect(screen.getByTestId('wo-tasks-tab-stub')).toBeTruthy();
  });

  it('#3079 pointing at a tab starts its reads before it opens, and the tab already open prefetches nothing', async () => {
    h.orgId = 'o1';
    const client = makeTestQueryClient();
    const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue(undefined);
    render(<QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/work-orders/w1']}><Routes><Route path="/work-orders/:id" element={<WorkOrderDetail />} /></Routes></MemoryRouter></ToastProvider></QueryClientProvider>);
    try {
      await userEvent.hover(screen.getByRole('tab', { name: /Site and scope/ }));
      expect(prefetch).not.toHaveBeenCalled();
      await userEvent.hover(screen.getByRole('tab', { name: /^Cost and plan/ }));
      expect(prefetch.mock.calls.map(([o]) => o.queryKey[0]).sort()).toEqual(['cost-disciplines', 'work-order-cost-lines', 'work-order-plan-vs-actual']);
    } finally { h.orgId = undefined; }
  });
  it('W5 the billing read names this work order, and pointing at Billing prefetches the same one-order key', async () => {
    h.billingFor.length = 0;
    h.orgId = 'o1';
    const client = makeTestQueryClient();
    const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue(undefined);
    render(<QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/work-orders/w1']}><Routes><Route path="/work-orders/:id" element={<WorkOrderDetail />} /></Routes></MemoryRouter></ToastProvider></QueryClientProvider>);
    try {
      expect(h.billingFor.every((id) => id === 'w1')).toBe(true);
      await userEvent.hover(screen.getByRole('tab', { name: /^Billing/ }));
      expect(prefetch.mock.calls.map(([o]) => o.queryKey)).toContainEqual(['work-order-billing', 'o1', expect.any(String), 'work-order', 'w1']);
    } finally { h.orgId = undefined; }
  });
  it('#1126/#3282 one area shows at a time; a tab opens another and the path segment keeps it for Back and sharing', async () => {
    await renderPage();
    expect(screen.getByRole('tab', { name: /Site and scope/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('scope-pct-b1')).toBeTruthy();
    expect(screen.queryByTestId('billing-invoiced')).toBeNull();
    await openArea(/^Billing/);
    expect(screen.getByTestId('billing-invoiced')).toBeTruthy();
    expect(screen.queryByTestId('scope-pct-b1')).toBeNull();
    expect(screen.getByTestId('current-location').textContent).toBe('/work-orders/w1/billing');
  });
  it('#3282 redirects legacy #wo-<area> hash links and aliases to canonical path segments while keeping query params', async () => {
    const r1 = await renderEntry('/work-orders/w1?section=s1#wo-material');
    h.stock = true;
    r1.unmount();
    const r2 = await renderEntry('/work-orders/w1?section=s1#wo-material');
    expect(screen.getByRole('tab', { name: /^Materials/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('current-location').textContent).toBe('/work-orders/w1/material?section=s1');
    r2.unmount();

    const r3 = await renderEntry('/work-orders/w1#wo-closeout');
    expect(screen.getByRole('tab', { name: /Inspections and close-out/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('inspections-section')).toBeTruthy();
    expect(screen.getByTestId('current-location').textContent).toBe('/work-orders/w1/checks');
    r3.unmount();

    await renderEntry('/work-orders/w1/inspections');
    expect(screen.getByRole('tab', { name: /Inspections and close-out/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('current-location').textContent).toBe('/work-orders/w1/checks');
  });
  it('#3282 splits Issues and Tasks into separate tabs, each with its own count', async () => {
    h.wo = q({ ...WO, counts: { openTasks: 2, openIssues: 1, materialAlerts: 0 } });
    await renderPage();
    expect(screen.getByRole('tab', { name: /^Issues 1$/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Tasks 2$/ })).toBeTruthy();
  });
  it('#3282 reads the record through the shared shell, with navigation in the top bar', async () => {
    h.wo = q({ ...WO, project: { ...WO.project, name: 'Harbour' } });
    await renderPage();
    expect(screen.getByTestId('record-shell')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pump install' })).toBeInTheDocument();
    expect(screen.getByTestId('wo-area-tabs')).toBeTruthy();
    expect(screen.getByTestId('wo-area-select')).toBeTruthy();
  });
  it('keeps the help control at the end of the tab row on the first tab too, defining the header facts', async () => {
    await renderPage();
    const help = await screen.findByRole('button', { name: /^About / });
    expect(screen.getByTestId('wo-area-tabs')).toContainElement(help);
  });
  it('places the page help control beside the tab row', async () => {
    await renderPage('cost');
    const help = await screen.findByRole('button', { name: 'About Cost and plan' });
    expect(screen.getByTestId('wo-area-tabs')).toContainElement(help);
    expect(screen.getByTestId('record-header')).not.toContainElement(help);
    expect(screen.getByTestId('wo-area-cost')).not.toContainElement(help);
  });
  it('#3490 keeps the safety strip after the section row and outside the open area', async () => {
    await renderPage();
    const strip = screen.getByTestId('safety-today-strip');
    const tabs = screen.getByTestId('wo-area-tabs');
    expect(tabs).not.toContainElement(strip);
    expect(screen.getByTestId('wo-area-scope')).not.toContainElement(strip);
    // The section navigation follows the record header, with safety evidence below it.
    expect(tabs.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The band closes with the panel gap, and the open area adds no top padding of its own, so no empty band shows between them.
    expect(screen.getByTestId('wo-record-band').className).toContain('mb-[var(--space-panel-gap)]');
    expect(screen.getByTestId('wo-area-scope').className).not.toMatch(/\bpt-/);
  });
  it('#3282 places ResponsiblePersonSection in the Scope tab', async () => {
    await renderPage();
    expect(screen.getByTestId('responsible-person-stub').textContent).toBe('w1');
  });
  it('#1126 the Issues and Tasks tabs say how many are open before they are opened, from the record read (#3249)', async () => {
    // Neither list has been read: the count rides the record read, so each tab counts before its list lands.
    h.wo = q({ ...WO, counts: { openTasks: 3, openIssues: 1, materialAlerts: 0 } });
    await renderPage();
    expect(screen.getByRole('tab', { name: /^Issues 1$/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Tasks 3$/ })).toBeTruthy();
    expect(h.reads.tasks).toEqual([]);
    expect(h.reads.issues).toEqual([]);
  });
  it('#3249 closing an issue updates the count the tab shows: the edit refreshes the record read the badge rides', async () => {
    // The page runs its REAL record hook and the REAL incident mutations over a spied repository, so the
    // whole chain is exercised: write → invalidation → record refetch → the tab label shows the new count.
    const actualRecord = await vi.importActual<typeof import('@/src/hooks/useWorkOrderRecord')>('@/src/hooks/useWorkOrderRecord');
    const { repositories } = await vi.importActual<typeof import('@/src/lib/repositories')>('@/src/lib/repositories');
    const get = vi.spyOn(repositories.workOrder, 'get');
    const transition = vi.spyOn(repositories.incident, 'transition');
    const row = (openIssues: number) => ({ ...WO, counts: { openTasks: 1, openIssues, materialAlerts: 0 } });
    let current = row(1);
    get.mockImplementation(async () => current as unknown as Awaited<ReturnType<typeof repositories.workOrder.get>>);
    // The write lands server-side; the refreshed record read then returns what was committed.
    transition.mockImplementation(async () => { current = row(0); });
    h.orgId = 'o1';
    vi.mocked(useWorkOrder).mockImplementation(actualRecord.useWorkOrder);
    // The app's own freshness window: within it the read moves only through the invalidation.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000, refetchOnWindowFocus: false } } });
    client.setQueryData(['work-order', 'o1', 'w1'], current);
    const page = render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/work-orders/w1']}>
            <Routes><Route path="/work-orders/:id" element={<><WorkOrderDetail /><IssueCloser /></>} /></Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );
    try {
      expect(await screen.findByRole('tab', { name: /^Issues 1$/ })).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'close issue' }));
      expect(await screen.findByRole('tab', { name: /^Issues$/ })).toBeTruthy();
    } finally {
      page.unmount();
      vi.mocked(useWorkOrder).mockImplementation(() => h.wo as ReturnType<typeof useWorkOrder>);
      get.mockRestore();
      transition.mockRestore();
      h.orgId = undefined;
      client.clear();
    }
  });
  it('AC-WOS-001 places the sections block for this work order', async () => {
    await renderPage();
    expect(screen.getByTestId('sections-stub').textContent).toBe('w1');
  });
  it('FR-CUS-014 the consumable plan section is mounted for a stock-enabled organisation, with the work order\'s PROJECT as the permission record', async () => {
    h.stock = true;
    await renderPage('material');
    expect(screen.getByTestId('consumable-plan-stub').textContent).toBe('w1|Issued|pm-1');
  });
  it('#2885 the work order page shows the stock held for this work order when the stock module is on, so stock roles need no Contract area', async () => {
    h.stock = true;
    await renderPage('material');
    expect(screen.getByTestId('wo-stock-stub').textContent).toMatch(/^w1\|/);
  });
  it('#3848 the Material tab links to the material report beside the stock heading', async () => {
    h.stock = true;
    await renderPage('material');
    expect(within(screen.getByTestId('wo-stock')).getByRole('link', { name: 'Material completion' })).toHaveAttribute('href', '/work-orders/w1/material-completion');
    expect(within(screen.getByTestId('wo-stock')).getByRole('link', { name: 'Open stock' })).toHaveAttribute('href', '/stock');
  });
  it('#2885 and no stock panel when the stock module is off', async () => {
    await renderPage('material');
    expect(screen.queryByTestId('wo-stock-stub')).toBeNull();
  });
  it('FR-CUS-014 and is absent when the stock module is off', async () => {
    await renderPage('material');
    expect(screen.queryByTestId('consumable-plan-stub')).toBeNull();
  });
  it('FR-TPI-017 carries the third-party inspections section for this work order', async () => {
    await renderPage('checks');
    expect((await screen.findByTestId('inspections-section')).textContent).toBe('w1');
  });
  it('PU16 a posted stock issue says it is not part of project cost, and a transfer that it is still on hand, never "Not yet costed"', async () => {
    const { rollupProject } = await import('@/src/lib/workOrderPlanVsActual');
    h.lines = q({ stock_document: [ln('stock_document', 'iss1', null), ln('stock_document', 'trf1', null), ln('stock_document', 'drf1', null)] });
    const stockLine = (recordId: string, reason: string) => ({ source: 'stock_document', recordId, projectId: 'p1', workOrderId: 'w1', disciplineId: null, occurredOn: null, reference: null, currency: null, amount: null, reason, quantity: null, quantityUnit: null, personId: null });
    h.pva = { isPending: false, isError: false, refetch: () => undefined,
      data: { workOrders: [], plans: [], split: null, rollup: rollupProject({ workOrders: [], lines: [], plans: [], split: null, restricted: false } as never), costLines: [stockLine('iss1', 'outside-basis'), stockLine('trf1', 'transfer'), stockLine('drf1', 'not-posted')] } };
    await renderLedger();
    expect(screen.getByTestId('cost-line-iss1')).toHaveTextContent('Not part of project actuals');
    expect(screen.getByTestId('cost-line-trf1')).toHaveTextContent('Moved to site, still on hand');
    expect(screen.getByTestId('cost-line-drf1')).toHaveTextContent('Not posted or approved yet');
    expect(screen.queryByText('Not yet costed')).toBeNull();
  });
  it('passes a failed category read to the cost panel, with a retry of that read only', async () => {
    const { rollupProject } = await import('@/src/lib/workOrderPlanVsActual');
    const workOrders = [{ id: 'w1', woNumber: 'WO-0007', title: 'Pump install', status: 'Issued', currency: 'IDR', revenue: '1000.00', revenueComplete: true }];
    h.pva = q({ workOrders, plans: [], split: null, rollup: rollupProject({ workOrders, lines: [], plans: [], split: null, restricted: false } as never) });
    const refetch = vi.fn();
    categoryRead.over = { data: undefined, isError: true, error: new Error('network'), refetch };
    try {
      await renderPage('cost');
      const panel = within(screen.getByTestId('wo-page-pva'));
      expect(panel.getByText('Cost by category could not be loaded.')).toBeInTheDocument();
      await userEvent.click(panel.getByRole('button', { name: /retry/i }));
      expect(refetch).toHaveBeenCalledTimes(1);
    } finally { categoryRead.over = null; }
  });
  it('AC-WPVA-016 shows the plan-vs-actual panel for this work order, and hides it from a role that may not view plans', async () => {
    const { rollupProject } = await import('@/src/lib/workOrderPlanVsActual');
    const workOrders = [{ id: 'w1', woNumber: 'WO-0007', title: 'Pump install', status: 'Issued', currency: 'IDR', revenue: '1000.00', revenueComplete: true }];
    const line = { source: 'vendor_bill', recordId: 'r1', projectId: 'p1', workOrderId: 'w1', disciplineId: null, occurredOn: null, reference: null, currency: 'IDR', amount: '300.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null };
    h.pva = { isPending: false, isError: false, refetch: () => undefined,
      data: { workOrders, plans: [], split: null, rollup: rollupProject({ workOrders, lines: [line], plans: [], split: null, restricted: false } as never) } };
    const { unmount } = await renderPage('cost');
    expect(screen.getByTestId('wo-page-pva-direct').textContent).toMatch(/300/);
    unmount();
    h.canBilling = false;
    await renderPage('cost');
    expect(screen.queryByTestId('wo-page-pva')).toBeNull();
    // The page says once that cost and plan are hidden, and the cost records stay one link away.
    expect(screen.getAllByRole('status').filter((el) => el.textContent?.includes('Cost and plan are hidden'))).toHaveLength(1);
    expect(document.getElementById('work-order-cost-ledger')).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Open cost records' }));
    expect(document.getElementById('work-order-cost-ledger')).not.toBeNull();
  });
  it('AC-WORP-001 shows number, title, status, project and order value', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Pump install');
    expect(within(screen.getByTestId('record-header')).getByText('WO-0007')).toBeVisible();
    // The project is reachable from the record: its trail crumb and the header's project stat both link it.
    expect(screen.getAllByText('Plant A').map((el) => el.closest('a')?.getAttribute('href'))).toContain('/projects/p1');
    expect(screen.getByTestId('wo-order-value').textContent).toMatch(/1\.500\.000|1,500,000/);
  });
  it('FR-CSR-018 mounts the Client material section even if the complete allocation read fails, for a role that may view it', async () => {
    h.alloc = q(undefined, { isError: true });
    const { unmount } = await renderPage('material');
    expect(screen.getByTestId('client-material-stub').getAttribute('data-wo')).toBe('w1');
    unmount();
    h.canBilling = false;
    await renderPage('material');
    expect(screen.queryByTestId('client-material-stub')).toBeNull();
  });
  it('#3853 the Material tab opens with links to the sections this person sees, before the sections themselves', async () => {
    h.stock = true;
    const { unmount } = await renderPage('material');
    const index = await screen.findByTestId('material-index-stub');
    expect(index.textContent).toBe('w1|true|true');
    expect(document.getElementById('wo-material-stock')).toHaveTextContent('Stock for this work order');
    expect(index.compareDocumentPosition(screen.getByTestId('wo-stock')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    h.stock = false;
    await renderPage('material');
    expect((await screen.findByTestId('material-index-stub')).textContent).toBe('w1|false|true');
  });
  it('#3853 the link of a pickup task marks its client requisition', async () => {
    await renderEntry('/work-orders/w1/material?csr=r7');
    expect(screen.getByTestId('client-material-stub').dataset.marked).toBe('r7');
  });
  it('AC-WOC-003 a Draft shows its checks before issue; an issued work order does not', async () => {
    const { unmount } = await renderPage();
    expect(screen.queryByTestId('wo-checks-stub')).toBeNull();
    unmount();
    h.wo = q({ ...WO, wo_number: null, status: 'Draft' });
    await renderPage();
    expect((await screen.findByTestId('wo-checks-stub')).textContent).toBe('w1');
  });
  it('AC-WOC-002 a cancelled work order stays readable with the reason it was cancelled', async () => {
    h.wo = q({ ...WO, status: 'Cancelled', cancel_reason: 'Client withdrew the order' });
    await renderPage();
    const header = screen.getByTestId('record-header');
    expect(header.firstElementChild).toHaveTextContent('Client withdrew the order');
    expect(header.firstElementChild).toHaveTextContent('Cancelled');
    expect(screen.getByText('Pump install')).toBeTruthy();
  });
  it('a cancelled order names a replacement as the next step only to a role that may create one', async () => {
    h.wo = q({ ...WO, status: 'Cancelled', cancel_reason: 'Client withdrew the order' });
    const view = await renderPage();
    expect(screen.getByTestId('wo-issue-waiting')).toHaveTextContent('Held by no one. Next: create a replacement work order if the work continues.');
    view.unmount();
    h.canBilling = false;
    await renderPage();
    expect(screen.getByTestId('wo-issue-waiting')).toHaveTextContent('Held by no one. No next step.');
  });
  it('AC-WORP-001 a Draft shows "not yet numbered"', async () => {
    h.wo = q({ ...WO, wo_number: null, status: 'Draft' });
    await renderPage();
    expect(screen.getByText('Not yet numbered')).toBeTruthy();
  });
  it('AC-WORP-002 an unreadable id shows not-found, same as a random id', async () => {
    h.wo = q(null);
    await renderPage();
    expect(screen.getByText('Work order not found')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Work orders/i })).toBeVisible();
  });
  it('AC-WORP-005 scope shows accepted quantity and percent from confirmed acceptances of THIS work order', async () => {
    await renderPage();
    expect(screen.getByTestId('scope-pct-b1').textContent).toBe('50%');
  });
  it('#3191 scope lines show the rate of the gated read to a person who sees prices, in the work order currency', async () => {
    h.orgId = 'o1';
    scopeRatesRead.mockResolvedValue({ b1: { areaRate: '8.5', contractRate: '5' } });
    await renderPage();
    expect(await screen.findByTestId('scope-rate-b1')).toHaveTextContent('8.5');
    expect(screen.getByRole('columnheader', { name: 'Rate (IDR)' })).toBeInTheDocument();
    expect(scopeRatesRead).toHaveBeenCalledWith('w1');
  });
  it('#3191 a person who may not see prices gets the scope table without rates, and the rates are never asked for', async () => {
    h.orgId = 'o1'; priceVisibility.visible = false;
    scopeRatesRead.mockResolvedValue({ b1: { areaRate: '8.5', contractRate: '5' } });
    scopeRatesRead.mockClear();
    await renderPage();
    expect(screen.getByTestId('scope-pct-b1')).toBeInTheDocument();
    expect(screen.queryByText(/Rate \(/)).toBeNull();
    expect(screen.queryByTestId('scope-value-b1')).toBeNull();
    expect(scopeRatesRead).not.toHaveBeenCalled();
  });
  it('#1126 the header says how far the work order has got, value-weighted over its contract lines', async () => {
    await renderPage();
    expect(within(screen.getByTestId('record-header')).getByTestId('wo-complete')).toHaveTextContent('50%');
  });
  it('AC-WORP-006 costs group by source and discipline with No discipline for the unlabelled record', async () => {
    await renderLedger();
    const po = screen.getByTestId('cost-group-purchase_order');
    expect(po).toHaveTextContent('purchase_order');
    expect(screen.getByText('Mechanical')).toBeTruthy();
    expect(screen.getByText('No discipline')).toBeTruthy();
    expect(screen.getByTestId('cost-total-purchase_order')).toBeTruthy();
    expect(screen.queryByTestId('cost-group-vendor_bill')).toBeNull();
  });
  it('links a purchase cost to its resolved source record', async () => {
    h.links = q({ 'purchase_order:po1': '/procurement/purchase-1/timeline#cost-po1' });
    await renderLedger();
    expect(screen.getByRole('link', { name: 'po1' }).getAttribute('href')).toBe('/procurement/purchase-1/timeline#cost-po1');
  });
  it('does not link stock costs until the work-order cost build is ready', async () => {
    h.lines = q({ stock_document: [ln('stock_document', 'stock1', null)] });
    await renderLedger();
    expect(screen.queryByRole('link', { name: 'stock1' })).toBeNull();
    expect(screen.getByText('Line amount not shown')).toBeTruthy();
  });
  it('M6 a costed stock issue and timesheet line show their amount, never "Not yet costed"', async () => {
    h.lines = q({ stock_document: [ln('stock_document', 'stock1', null)], timesheet_entry: [ln('timesheet_entry', 'hour1', null)] });
    h.money = q({ stock_document: { stock1: { amount: 1200, currency: 'USD' } }, timesheet_entry: { hour1: { amount: 495, currency: 'USD' } } });
    await renderLedger();
    expect(within(screen.getByTestId('cost-line-stock1').closest('tr')!).getByText('$1,200')).toBeTruthy();
    expect(within(screen.getByTestId('cost-line-hour1').closest('tr')!).getByText('$495')).toBeTruthy();
    expect(screen.queryByText('Not yet costed')).toBeNull();
    expect(screen.queryByText('Line amount not shown')).toBeNull();

  });
  it('identifies a timesheet by person and week, and uses the standard whole-unit money display', async () => {
    h.lines = q({ timesheet_entry: [{ ...ln('timesheet_entry', 'hour1', null), reference: null }], purchase_order: [ln('purchase_order', 'po1', 'd1')] });
    h.labels = q({ hour1: { person: 'Morgan Lee', weekStart: '2026-10-26' } });
    h.money = q({ purchase_order: { po1: { amount: 45000, currency: 'USD' } } });
    await renderLedger();
    expect(screen.getByTestId('cost-line-hour1').textContent).toMatch(/Morgan Lee.*26 Oct/);
    expect(within(screen.getByTestId('cost-line-hour1')).queryByRole('link')).toBeNull();
    expect(screen.getByTestId('cost-total-purchase_order').textContent).toBe('$45,000');
  });
  it('uses a readable fallback when the timesheet identity is unavailable', async () => {
    h.lines = q({ timesheet_entry: [{ ...ln('timesheet_entry', 'hour1', null), reference: null }] });
    await renderLedger();
    expect(screen.getByTestId('cost-line-hour1').textContent).toContain('Timesheet');
    expect(screen.getByTestId('cost-line-hour1').textContent).not.toContain('hour1');
  });
  it('names an approved no-login attendance day as attendance, never by its id, and does not call its amount unavailable', async () => {
    h.lines = q({ attendance_day: [{ ...ln('attendance_day', 'att1', null), reference: null, quantity: 8, quantityUnit: 'hours' }] });
    h.money = q({});
    await renderLedger();
    const line = screen.getByTestId('cost-line-att1');
    expect(line.textContent).toContain('Attendance');
    expect(line.textContent).not.toContain('att1');
    expect(within(screen.getByTestId('cost-group-attendance_day')).queryByText('Amount unavailable')).toBeNull();
  });
  it('explains when costs have no available amount', async () => {
    h.lines = q({ timesheet_entry: [ln('timesheet_entry', 'hour1', null)] });
    h.money = q({});
    await renderLedger();
    expect(screen.getByText('Line amount not shown')).toBeTruthy();
  });
  it('#1126 a cost record whose name is its code reads once, and its hours read in the reader\'s language', async () => {
    h.lines = q({ equipment_usage: [{ ...ln('equipment_usage', 'eq1', null), reference: 'CR-1 · CR-1', quantity: 7.5, quantityUnit: 'hours' }] });
    h.money = q({ equipment_usage: { eq1: { amount: 100, currency: 'IDR' } } });
    await renderLedger();
    const line = screen.getByTestId('cost-line-eq1');
    expect(line.textContent).toContain('CR-1');
    expect(line.textContent).not.toContain('CR-1 · CR-1');
    expect(within(line.closest('tr')!).getByText('7.5 hours')).toBeTruthy();
  });
  it('AC-WORP-007 a caller who cannot read purchase money sees records with no total and a restricted note', async () => {
    h.money = q({ purchase_order: null });
    await renderLedger();
    expect(screen.getByTestId('cost-restricted-purchase_order')).toBeTruthy();
    expect(screen.queryByTestId('cost-total-purchase_order')).toBeNull();
    expect(screen.getByTestId('cost-line-po1')).toBeTruthy();
  });
  it('AC-WORP-008 billing figures are the shipped work_order_billing row, and the acceptance list is this work order only', async () => {
    await renderPage('billing');
    expect(screen.getByTestId('billing-invoiced').textContent).toMatch(/10/);
    expect(screen.getByTestId('billing-remaining').textContent).toMatch(/40/);
    expect(screen.getByTestId('acceptance-a1')).toBeTruthy();
    expect(screen.queryByTestId('acceptance-a2')).toBeNull();
  });
  it('does not claim that pending issue and task integrations are empty', async () => {
    await renderPage('issues');
    expect(screen.queryByTestId('wo-issues-empty')).toBeNull();
    expect(screen.queryByTestId('wo-tasks-empty')).toBeNull();
  });
  it('opens a linked file in the document viewer', async () => {
    h.docs = q([{ id: 'd1', title: 'BAST scan', file_path: 'file.pdf', status: 'Draft' }]);
    await renderPage('documents');
    await userEvent.click(screen.getByRole('button', { name: 'BAST scan' }));
    expect(viewerOpen).toHaveBeenCalledWith(expect.objectContaining({ name: 'BAST scan' }));
  });
  it('includes documents attached to the work order through time and materials sign-off', async () => {
    h.claimDocs = q(['d2']);
    await renderPage('documents');
    expect(within(screen.getByTestId('wo-documents')).getByText('Unrelated')).toBeTruthy();
  });
  it('lists only the documents this work order points to', async () => {
    await renderPage('documents');
    const docs = screen.getByTestId('wo-documents');
    expect(within(docs).getByText('BAST scan')).toBeTruthy();
    expect(within(docs).queryByText('Unrelated')).toBeNull();
  });
  it('does not report zero progress or no documents when acceptances fail, and retries the failed read', async () => {
    const refetch = vi.fn();
    h.basts = q(undefined, { isError: true, refetch });
    await renderPage();
    expect(screen.queryByTestId('scope-pct-b1')).toBeNull();
    await userEvent.click(within(screen.getByTestId('record-header')).getByRole('button', { name: /retry|try again/i }));
    expect(refetch).toHaveBeenCalled();
    await openArea(/Documents and safety/);
    expect(screen.queryByText('No visible documents are linked to this work order yet.')).toBeNull();
    for (const button of screen.getAllByRole('button', { name: /retry|try again/i })) await userEvent.click(button);
  });
  it('reports and retries a failed cost money read instead of silently omitting totals', async () => {
    const refetch = vi.fn();
    h.money = q(undefined, { isError: true, refetch });
    await renderLedger();
    expect(screen.getByText('The costs could not be loaded.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(refetch).toHaveBeenCalled();
  });
  it('AC-WORP-009 one failing section shows its own error with retry; the rest render', async () => {
    const refetch = vi.fn();
    h.lines = q(undefined, { isError: true, refetch });
    await renderLedger();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(refetch).toHaveBeenCalled();
    await openArea(/Site and scope/);
    expect(screen.getByTestId('scope-pct-b1')).toBeTruthy();
    await openArea(/^Billing/);
    expect(screen.getByTestId('billing-invoiced')).toBeTruthy();
  });
  it('hides billing figures for a caller who may not see billing, still listing acceptances', async () => {
    h.canBilling = false;
    await renderPage('billing');
    expect(screen.queryByTestId('billing-invoiced')).toBeNull();
    expect(screen.getByTestId('acceptance-a1')).toBeTruthy();
  });
  it('links an empty scope to the project work orders area', async () => {
    h.alloc = q([]);
    await renderPage();
    expect(screen.getByRole('link', { name: 'Allocate lines on the project' }).getAttribute('href')).toBe('/projects/p1/orders?wo=w1');
  });
  it('keeps cost variations and usage warnings reachable from the work order detail areas', async () => {
    await renderPage('cost');
    expect(screen.getByTestId('wo-cost-variations-stub')).toHaveTextContent('w1');
    await openArea(/Materials/);
    expect(screen.getByTestId('wo-usage-warning-stub')).toHaveTextContent('w1');
  });
  it('FR-WORP-027 empty sections say so, never blank', async () => {
    h.alloc = q([]); h.lines = q({}); h.basts = q([]);
    await renderPage();
    expect(screen.getByText(/No contract lines are allocated/)).toBeTruthy();
    await openArea(/Cost and plan/);
    // The empty cost tab is one message from the breakdown, not a second empty ledger under it.
    expect(screen.queryByText(/No costs are visible to you/)).toBeNull();
    await openArea(/^Billing/);
    expect(screen.getByText('No acceptances yet.')).toBeTruthy();
    await openArea(/Documents and safety/);
    expect(screen.getByText(/No visible documents are linked/)).toBeTruthy();
  });
  it('AC-WORP-011 the Bahasa Indonesia catalogue has every English key, translated', async () => {
    const read = (l: string) => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${l}/workOrders.json`), 'utf8'));
    const flat = (o: Record<string, unknown>, pre = ''): Record<string, string> =>
      Object.entries(o).reduce((acc, [k, v]) => (typeof v === 'object' && v ? { ...acc, ...flat(v as Record<string, unknown>, `${pre}${k}.`) } : { ...acc, [`${pre}${k}`]: String(v) }), {});
    const en = flat(read('en')); const id = flat(read('id'));
    expect(Object.keys(id).sort()).toEqual(Object.keys(en).sort());
    expect(Object.entries(id).filter(([, v]) => v.trim() === '')).toEqual([]);
    // Every page string is translated: no key whose Bahasa text is still the English sentence (placeholders-only strings excepted).
    // #3846: the approved Bahasa text of these two is the same word as in English.
    const sameWord = ['scope.area', 'scope.radius'];
    expect(Object.keys(en).filter((k) => /[a-z]{4,}/i.test(en[k].replace(/\{\{.*?\}\}/g, '')) && en[k] === id[k] && !sameWord.includes(k))).toEqual([]);
  });
  // #3282: Issues and Tasks tabs render the full scoped lists (IncidentsList and TasksTab).
  it('#3282 Issues tab renders the scoped IncidentsList and hides the tab when the incidents module is off', async () => {
    const { unmount } = await renderPage('issues');
    expect(screen.getByTestId('wo-issues-tab-stub').textContent).toBe('p1|w1|true');
    unmount();
    h.issuesOn = false;
    await renderPage('issues');
    expect(screen.queryByRole('tab', { name: /^Issues/ })).toBeNull();
    expect(screen.queryByTestId('wo-issues-tab-stub')).toBeNull();
  });

  it('#3282 Tasks tab renders the full TasksTab scoped to this work order', async () => {
    await renderPage('tasks');
    expect(screen.getByTestId('wo-tasks-tab-stub').textContent).toBe('p1|w1');
  });

  // #1122 Waiting 3: a Draft work order names the people it is assigned to for the issue step, not a static role list.
  describe('who a Draft is assigned to (AC-WAIT-070/073)', () => {
    it('reads the route for drafts even when prices are hidden', async () => {
      priceVisibility.visible = false;
      h.wo = q({ ...WO, status: 'Draft', order_value: null, order_value_set_by: null });
      await renderPage();
      expect(issueWaiting.calls.at(-1)).toEqual(['work_order_issue', 'w1', true]);
    });

    it.each(['Project Manager', 'Engineer'])('shows the actual holders and next step to %s', async (role) => {
      h.role = role;
      h.wo = q({ ...WO, status: 'Draft', order_value_set_by: 'u-price' });
      issueWaiting.data = {
        approvers: [{ id: 'u-fin', name: 'Ani Finance', role: 'Finance' }, { id: 'u-pm', name: 'Budi PM', role: 'Project Manager' }],
        routeKind: 'work_order_issue',
      };
      await renderPage();
      const header = screen.getByTestId('record-header');
      expect(within(header).getByTestId('wo-issue-waiting')).toHaveTextContent('Held by Ani Finance or Budi PM, Finance or Project Manager. Next: issue work order.');
    });

    it('#3852 names the roles, once and without the Admin, when many people can issue it', async () => {
      h.role = 'Engineer';
      h.canBilling = false;
      h.wo = q({ ...WO, status: 'Draft', order_value_set_by: 'u-price' });
      issueWaiting.data = {
        approvers: [...Array.from({ length: 8 }, (_, i) => ({ id: `u${i}`, name: `Person ${i}`, role: i < 4 ? 'Finance' : 'Executive' })), { id: 'u-admin', name: 'Ada Admin', role: 'Admin' }],
        routeKind: 'work_order_issue',
      };
      await renderPage();
      expect(screen.getByTestId('wo-issue-waiting')).toHaveTextContent('Held by Finance or Executive. Next: issue work order.');
      expect(screen.getByTestId('wo-issue-waiting')).not.toHaveTextContent(/Admin|Person|Only/);
    });

    it('shows the next step without a person when the database names nobody', async () => {
      h.wo = q({ ...WO, status: 'Draft', order_value_set_by: 'u-price' });
      issueWaiting.data = { approvers: [], routeKind: 'work_order_issue' };
      await renderPage();
      const line = screen.getByTestId('wo-issue-waiting');
      expect(line).toHaveTextContent('Next: issue work order.');
      expect(line).not.toHaveTextContent('Held by');
      expect(line).not.toHaveTextContent('Only');
    });

    it('shows the next step without a person when the route answer is empty', async () => {
      h.wo = q({ ...WO, status: 'Draft', order_value_set_by: 'u-price' });
      issueWaiting.data = undefined;
      await renderPage();
      const line = screen.getByTestId('wo-issue-waiting');
      expect(line).toHaveTextContent('Next: issue work order.');
      expect(line).not.toHaveTextContent('Held by');
    });

    it('offers a retry when the route could not be read, and adds nothing while it is pending', async () => {
      h.wo = q({ ...WO, status: 'Draft', order_value_set_by: 'u-price' });
      issueWaiting.isPending = true;
      const view = await renderPage();
      expect(within(screen.getByTestId('record-header')).getByRole('status', { name: 'Loading holder' })).toBeInTheDocument();
      view.unmount();
      issueWaiting.isPending = false; issueWaiting.isError = true;
      await renderPage();
      expect(within(screen.getByTestId('record-header')).getByText('Could not load who holds this record.')).toBeVisible();
      await userEvent.setup().click(within(screen.getByTestId('record-header')).getByRole('button', { name: 'Retry' }));
      expect(issueWaiting.refetch).toHaveBeenCalled();
    });
  });

  it('TC-PA-13 shows direct work-order documents and isolates the work-order folder root from the list', async () => {
    h.docs = q([
      { id: 'd-folder', title: 'WO-0007 Pump install', work_order_id: 'w1', source: 'onedrive', ms_item_kind: 'folder', ms_drive_id: 'drv', ms_item_id: 'it', ms_web_url: 'https://contoso.sharepoint.com/wo' },
      { id: 'd-direct', title: 'Site inspection', work_order_id: 'w1', source: null, file_path: null, status: 'Draft' },
      { id: 'd-other', title: 'Other work order doc', work_order_id: 'w-other', source: null, file_path: null, status: 'Draft' },
    ]);
    await renderPage('documents');
    expect(screen.getByTestId('wo-folder-stub').textContent).toBe('d-folder');
    const docs = screen.getByTestId('wo-documents');
    expect(within(docs).getByText('Site inspection')).toBeTruthy();
    expect(within(docs).queryByText('WO-0007 Pump install')).toBeNull();
    expect(within(docs).queryByText('Other work order doc')).toBeNull();
  });
});

it('hides the cost region while keeping its records at a linked destination', async () => {
  priceVisibility.visible = false;
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'own-equipment', null)] });
  h.money = q({ equipment_usage: null });
  await renderPage('cost');
  expect(screen.queryByTestId('cost-group-equipment_usage')).not.toBeInTheDocument();
  expect(screen.getAllByRole('status').filter((el) => el.textContent?.includes('Cost and plan are hidden'))).toHaveLength(1);
  await userEvent.click(screen.getByRole('link', { name: 'Open cost records' }));
  expect(await screen.findByTestId('cost-group-equipment_usage')).toBeVisible();
  expect(screen.getByTestId('cost-line-own-equipment')).toBeVisible();
  expect(screen.getByTestId('cost-restricted-equipment_usage')).toBeVisible();
});

it('does not draw the cost ledger under the breakdown until a link opens it', async () => {
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'eq1', null)] });
  await renderPage('cost');
  expect(screen.queryByTestId('cost-group-equipment_usage')).toBeNull();
  expect(document.getElementById('work-order-cost-ledger')).toBeNull();
});

it('clears the machine filter when navigating to another work order', async () => {
  const { rollupProject } = await import('@/src/lib/workOrderPlanVsActual');
  const workOrders = [{ id: 'w1', woNumber: 'WO-1', title: 'One', status: 'Issued', currency: 'IDR', revenue: '100.00', revenueComplete: true }];
  const entry = { ...ln('equipment_usage', 'eq1', null), reference: 'EQ-1', currency: 'IDR', amount: '10.00', reason: 'counted', personId: null };
  h.pva = q({ workOrders, plans: [], split: null, rollup: rollupProject({ workOrders, lines: [entry], plans: [], split: null, restricted: false } as never) });
  h.lines = q({ equipment_usage: [entry] });
  h.links = q({ 'equipment_usage:eq1': '/equipment/assets/a' });
  await renderPage('cost');
  await userEvent.click(within(await screen.findByTestId('wo-category-equipment', {}, { timeout: 10_000 })).getByRole('button'));
  await userEvent.click(within(screen.getByTestId('wo-category-item-equipment-0')).getByRole('button'));
  await userEvent.click(screen.getByRole('button', { name: /View 1 lines in cost ledger/i }));
  expect(screen.getByTestId('cost-machine-filter')).toBeVisible();
  const instance = screen.getByTestId('figure-provider-instance').getAttribute('data-instance');
  await userEvent.click(within(screen.getByTestId('wo-category-equipment')).getByRole('button'));
  expect(screen.getByTestId('cost-machine-filter')).toBeVisible();
  expect(screen.getByTestId('figure-provider-instance')).toHaveAttribute('data-instance', instance);
  await userEvent.click(screen.getByRole('button', { name: 'Switch work order' }));
  expect(screen.queryByTestId('cost-machine-filter')).toBeNull();
  expect(screen.getByTestId('figure-provider-instance')).not.toHaveAttribute('data-instance', instance);
});

it('shares the direct project cost request across prefetch and the opened cost tab, then refreshes on reopen', async () => {
  const { supabase } = await import('@/src/lib/supabase/client');
  const { workOrderFinanceRepository } = await import('@/src/lib/repositories/workOrderFinance');
  h.liveCost = true; h.orgId = 'o1';
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'e1', null)] });
  const row = { source: 'equipment_usage', record_id: 'e1', project_id: 'p1', work_order_id: 'w1', discipline_id: null,
    occurred_on: null, reference: null, currency: 'IDR', amount: '12345.00', reason: 'counted', quantity: null, quantity_unit: null, person_id: null };
  const rpc = vi.spyOn(supabase, 'rpc').mockImplementation((() => Promise.resolve(bundleWire([row]))) as never);
  const plan = vi.spyOn(workOrderFinanceRepository, 'projectPlanVsActual').mockImplementation(async (_project, _billing, readCost) => {
    const lines = await readCost!();
    return { workOrders: [], plans: [], split: null, costLines: lines, rollup: { restricted: true } } as never;
  });
  try {
    await renderPage();
    await userEvent.hover(screen.getByRole('tab', { name: /^Cost and plan/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    await openArea(/^Cost and plan/);
    expect(rpc).toHaveBeenCalledTimes(1);
    await openArea(/^Site and scope/);
    await openArea(/^Cost and plan/);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
  } finally { plan.mockRestore(); rpc.mockRestore(); }
});

it('keeps a hidden-price role on one refused cost read and shows no amount', async () => {
  const { supabase } = await import('@/src/lib/supabase/client');
  h.liveCost = true; h.orgId = 'o1'; h.canBilling = false; priceVisibility.visible = false;
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'e1', null)] });
  const rpc = vi.spyOn(supabase, 'rpc').mockImplementation((() => Promise.resolve(bundleWire([], { code: '42501', message: 'not authorized' }))) as never);
  try {
    await renderEntry('/work-orders/w1/cost?costRecords=1');
    await waitFor(() => expect(screen.getByTestId('cost-restricted-equipment_usage')).toBeVisible());
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('work_order_cost_tab_bundle', { p_project_id: 'p1', p_include_idle: false, p_include_performance: false });
    expect(screen.queryByText(/12,345/)).toBeNull();
  } finally { rpc.mockRestore(); }
});

it('starts a fresh scoped read when the viewer, role or organisation changes', async () => {
  const { supabase } = await import('@/src/lib/supabase/client');
  const { workOrderFinanceRepository } = await import('@/src/lib/repositories/workOrderFinance');
  h.liveCost = true; h.orgId = 'o1';
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'e1', null)] });
  const row = { source: 'equipment_usage', record_id: 'e1', project_id: 'p1', work_order_id: 'w1', discipline_id: null,
    occurred_on: null, reference: null, currency: 'IDR', amount: '12345.00', reason: 'counted', quantity: null, quantity_unit: null, person_id: null };
  const rpc = vi.spyOn(supabase, 'rpc').mockImplementation((() => Promise.resolve(bundleWire([row]))) as never);
  const plan = vi.spyOn(workOrderFinanceRepository, 'projectPlanVsActual').mockImplementation(async (_p, _b, read) => ({ workOrders: [], plans: [], split: null, costLines: await read!(), rollup: { restricted: true } }) as never);
  const client = makeTestQueryClient();
  const tree = () => <QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/work-orders/w1/cost']}><Routes><Route path="/work-orders/:id/:area" element={<WorkOrderDetail />} /></Routes></MemoryRouter></ToastProvider></QueryClientProvider>;
  try {
    const view = render(tree());
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    h.viewerId = 'different'; view.rerender(tree());
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    h.role = 'Executive'; view.rerender(tree());
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(3));
    h.orgId = 'o2'; view.rerender(tree());
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(4));
    priceVisibility.visible = false; h.canBilling = false; view.rerender(tree());
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(5));
    expect(screen.queryByTestId('cost-group-equipment_usage')).toBeNull();
  } finally { plan.mockRestore(); rpc.mockRestore(); }
});

it('retries a failed shared cost request from the cost section', async () => {
  const { supabase } = await import('@/src/lib/supabase/client');
  h.liveCost = true; h.orgId = 'o1'; h.canBilling = false;
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'e1', null)] });
  let calls = 0;
  const row = { source: 'equipment_usage', record_id: 'e1', project_id: 'p1', work_order_id: 'w1', discipline_id: null,
    occurred_on: null, reference: null, currency: 'IDR', amount: '12345.00', reason: 'counted', quantity: null, quantity_unit: null, person_id: null };
  const rpc = vi.spyOn(supabase, 'rpc').mockImplementation((() => Promise.resolve(++calls === 1 ? { data: null, error: { code: 'NETWORK_DOWN', message: 'offline' } } : bundleWire([row]))) as never);
  try {
    await renderLedger();
    await screen.findByText('The costs could not be loaded.');
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => expect(screen.getByTestId('cost-group-equipment_usage')).toHaveTextContent('12,345'));
    expect(rpc).toHaveBeenCalledTimes(2);
  } finally { rpc.mockRestore(); }
});

it('refreshes the displayed record amount after the project plan query is invalidated', async () => {
  const { supabase } = await import('@/src/lib/supabase/client');
  const { workOrderFinanceRepository } = await import('@/src/lib/repositories/workOrderFinance');
  h.liveCost = true; h.orgId = 'o1';
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'e1', null)] });
  let amount = '12345.00';
  const rpc = vi.spyOn(supabase, 'rpc').mockImplementation((() => Promise.resolve(bundleWire([{ source: 'equipment_usage', record_id: 'e1', project_id: 'p1', work_order_id: 'w1', discipline_id: null, occurred_on: null, reference: null, currency: 'IDR', amount, reason: 'counted', quantity: null, quantity_unit: null, person_id: null }]))) as never);
  const plan = vi.spyOn(workOrderFinanceRepository, 'projectPlanVsActual').mockImplementation(async (_p, _b, read) => ({ workOrders: [], plans: [], split: null, costLines: await read!(), rollup: { restricted: true } }) as never);
  const client = makeTestQueryClient();
  try {
    render(<QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/work-orders/w1/cost?costRecords=1']}><Routes><Route path="/work-orders/:id/:area" element={<WorkOrderDetail />} /></Routes></MemoryRouter></ToastProvider></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId('cost-group-equipment_usage')).toHaveTextContent('12,345'));
    amount = '54321.00';
    await act(async () => { await client.invalidateQueries({ queryKey: ['work-order-plan-vs-actual', 'o1'] }); });
    await waitFor(() => expect(screen.getByTestId('cost-group-equipment_usage')).toHaveTextContent('54,321'));
    expect(rpc).toHaveBeenCalledTimes(2);
  } finally { plan.mockRestore(); rpc.mockRestore(); }
});

it('opens the route with plan, idle and performance from one bundle and refreshes after idle invalidation', async () => {
  const { supabase } = await import('@/src/lib/supabase/client');
  const { AuthContext } = await import('@/src/auth/AuthContext');
  const { workOrderFinanceRepository, assemble } = await import('@/src/lib/repositories/workOrderFinance');
  h.liveCost = true; h.showRealPerformance = true; h.orgId = 'o1';
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'e1', null)] });
  let amount = '12345.00';
  let failIdle = false;
  const rpc = vi.spyOn(supabase, 'rpc').mockImplementation((() => Promise.resolve({ data: {
    costAmounts: { data: [{ source: 'equipment_usage', record_id: 'e1', project_id: 'p1', work_order_id: 'w1', discipline_id: null, occurred_on: null, reference: null, currency: 'IDR', amount, reason: 'counted', quantity: null, quantity_unit: null, person_id: null }], error: null },
    idleCost: failIdle ? { data: null, error: { code: 'XX001', message: 'idle failed', details: null }, skipped: false } : { data: [{ work_order_id: 'w1', reason_id: 'r1', reason_label: 'Weather', minutes: 60, hours: '1.00', hourly_cost: '100.00', amount, currency: 'IDR', reason: 'counted', people_amount: null, equipment_amount: null, headcount_hours: null }], error: null, skipped: false },
    performance: { data: { enabled: true, as_of: '2026-01-01', bands: { low: '0.90', high: '1.10' }, rows: [{ work_order_id: 'w1', wo_number: 'WO-0007', title: 'Pump install', status: 'Issued', currency: 'IDR', as_of: '2026-01-01', start_date: null, end_date: null, bac: '1000.00', ev: '100.00', unrated_lines: 0, pv: '100.00', ac: amount, ac_status: 'complete', undated_cost_lines: 0 }], truncated: false, omitted: 0 }, error: null, skipped: false },
  }, error: null })) as never);
  const bundleCalls = () => (rpc as unknown as { mock: { calls: Array<[string, unknown]> } }).mock.calls.filter(([name]) => name === 'work_order_cost_tab_bundle');
  const plan = vi.spyOn(workOrderFinanceRepository, 'projectPlanVsActual').mockImplementation(async (_p, _b, read) => assemble([{ id: 'w1', wo_number: 'WO-0007', title: 'Pump install', status: 'Issued', currency: 'IDR' }], [], await read!(), [], null, null));
  const client = makeTestQueryClient();
  try {
    render(<QueryClientProvider client={client}><AuthContext.Provider value={{ currentUser: { id: 'u-finance', org_id: 'o1', role: 'Finance' } } as never}><ToastProvider><MemoryRouter initialEntries={['/work-orders/w1']}><Routes><Route path="/work-orders/:id/:area?" element={<WorkOrderDetail />} /></Routes></MemoryRouter></ToastProvider></AuthContext.Provider></QueryClientProvider>);
    await userEvent.hover(screen.getByRole('tab', { name: /^Cost and plan/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    await openArea(/^Cost and plan/);
    await waitFor(() => expect(screen.getByTestId('wo-page-pva-idle-r1')).toHaveTextContent('12,345'));
    expect(screen.getByTestId('wo-page-performance-ac')).toHaveTextContent('12,345');
    expect(bundleCalls()).toEqual([['work_order_cost_tab_bundle', { p_project_id: 'p1', p_include_idle: true, p_include_performance: true }]]);
    amount = '54321.00';
    await act(async () => { await client.invalidateQueries({ queryKey: ['idle-cost', 'o1'] }); });
    await waitFor(() => expect(screen.getByTestId('wo-page-pva-idle-r1')).toHaveTextContent('54,321'));
    await waitFor(() => expect(screen.getByTestId('wo-page-performance-ac')).toHaveTextContent('54,321'));
    await waitFor(() => expect(screen.getByTestId('wo-page-pva-direct')).toHaveTextContent('54,321'));
    expect(bundleCalls()).toHaveLength(2);
    failIdle = true;
    await act(async () => { await client.invalidateQueries({ queryKey: ['idle-cost', 'o1'] }); });
    await waitFor(() => expect(client.getQueryCache().findAll({ queryKey: ['idle-cost', 'o1'] }).some((query) => query.state.status === 'error')).toBe(true));
    expect(screen.getByTestId('wo-page-performance-ac')).toHaveTextContent('54,321');
    await openLedgerFromFigures();
    expect(screen.getByTestId('cost-group-equipment_usage')).toHaveTextContent('54,321');
    failIdle = false;
    await userEvent.click(screen.getByRole('button', { name: /^retry$/i }));
    await waitFor(() => expect(screen.getByTestId('wo-page-pva-idle-r1')).toHaveTextContent('54,321'));
    expect(bundleCalls()).toHaveLength(4);
    client.setQueryData(['org-performance-settings', 'o1'], { enabled: true });
    amount = '99999.00';
    await act(async () => { await client.invalidateQueries({ queryKey: ['org-performance-settings', 'o1'] }); });
    await waitFor(() => expect(screen.getByTestId('wo-page-performance-ac')).toHaveTextContent('99,999'));
    await waitFor(() => expect(screen.getByTestId('wo-page-pva-direct')).toHaveTextContent('99,999'));
    expect(bundleCalls()).toHaveLength(5);
  } finally { plan.mockRestore(); rpc.mockRestore(); }
});

it.each(['role', 'module'])('does not request bundled performance when the %s gate is off', async (gate) => {
  const { supabase } = await import('@/src/lib/supabase/client');
  const { workOrderFinanceRepository } = await import('@/src/lib/repositories/workOrderFinance');
  h.liveCost = true; h.orgId = 'o1';
  h.performanceAllowed = gate !== 'role'; siteDaySettings.on = gate !== 'module';
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'e1', null)] });
  const row = { source: 'equipment_usage', record_id: 'e1', project_id: 'p1', work_order_id: 'w1', discipline_id: null, occurred_on: null, reference: null, currency: 'IDR', amount: '12345.00', reason: 'counted', quantity: null, quantity_unit: null, person_id: null };
  const rpc = vi.spyOn(supabase, 'rpc').mockImplementation((() => Promise.resolve(bundleWire([row]))) as never);
  const plan = vi.spyOn(workOrderFinanceRepository, 'projectPlanVsActual').mockImplementation(async (_p, _b, read) => ({ workOrders: [], plans: [], split: null, costLines: await read!(), rollup: { restricted: true } }) as never);
  try {
    await renderPage('cost');
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('work_order_cost_tab_bundle', { p_project_id: 'p1', p_include_idle: true, p_include_performance: false }));
    expect(rpc).toHaveBeenCalledTimes(1);
  } finally { plan.mockRestore(); rpc.mockRestore(); }
});

it('waits for an unresolved module gate before choosing bundle sections', async () => {
  const { supabase } = await import('@/src/lib/supabase/client');
  const { workOrderFinanceRepository } = await import('@/src/lib/repositories/workOrderFinance');
  h.liveCost = true; h.orgId = 'o1'; siteDaySettings.pending = true;
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'e1', null)] });
  const row = { source: 'equipment_usage', record_id: 'e1', project_id: 'p1', work_order_id: 'w1', discipline_id: null, occurred_on: null, reference: null, currency: 'IDR', amount: '12345.00', reason: 'counted', quantity: null, quantity_unit: null, person_id: null };
  const rpc = vi.spyOn(supabase, 'rpc').mockImplementation((() => Promise.resolve(bundleWire([row]))) as never);
  const plan = vi.spyOn(workOrderFinanceRepository, 'projectPlanVsActual').mockImplementation(async (_p, _b, read) => ({ workOrders: [], plans: [], split: null, costLines: await read!(), rollup: { restricted: true } }) as never);
  const client = makeTestQueryClient();
  const tree = () => <QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/work-orders/w1/cost?costRecords=1']}><Routes><Route path="/work-orders/:id/:area" element={<WorkOrderDetail />} /></Routes></MemoryRouter></ToastProvider></QueryClientProvider>;
  try {
    const view = render(tree());
    expect(rpc).not.toHaveBeenCalled();
    siteDaySettings.pending = false; siteDaySettings.on = false; view.rerender(tree());
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('work_order_cost_tab_bundle', { p_project_id: 'p1', p_include_idle: true, p_include_performance: false }));
    expect(rpc).toHaveBeenCalledTimes(1);
  } finally { plan.mockRestore(); rpc.mockRestore(); }
});

it('prefetches the right bundle after the module gate settles during a hover', async () => {
  const { supabase } = await import('@/src/lib/supabase/client');
  const { workOrderFinanceRepository } = await import('@/src/lib/repositories/workOrderFinance');
  h.liveCost = true; h.orgId = 'o1'; siteDaySettings.pending = true;
  h.lines = q({ equipment_usage: [ln('equipment_usage', 'e1', null)] });
  const row = { source: 'equipment_usage', record_id: 'e1', project_id: 'p1', work_order_id: 'w1', discipline_id: null, occurred_on: null, reference: null, currency: 'IDR', amount: '12345.00', reason: 'counted', quantity: null, quantity_unit: null, person_id: null };
  const rpc = vi.spyOn(supabase, 'rpc').mockImplementation((() => Promise.resolve(bundleWire([row]))) as never);
  const plan = vi.spyOn(workOrderFinanceRepository, 'projectPlanVsActual').mockImplementation(async (_p, _b, read) => ({ workOrders: [], plans: [], split: null, costLines: await read!(), rollup: { restricted: true } }) as never);
  const client = makeTestQueryClient();
  const tree = () => <QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/work-orders/w1/documents']}><Routes><Route path="/work-orders/:id/:area?" element={<WorkOrderDetail />} /></Routes></MemoryRouter></ToastProvider></QueryClientProvider>;
  try {
    const view = render(tree());
    await userEvent.hover(screen.getByRole('tab', { name: /^Cost and plan/ }));
    expect(siteDaySettings.modules.at(-1)).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
    siteDaySettings.pending = false; siteDaySettings.on = false; view.rerender(tree());
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('work_order_cost_tab_bundle', { p_project_id: 'p1', p_include_idle: true, p_include_performance: false }));
    await openArea(/^Cost and plan/);
    expect(rpc).toHaveBeenCalledTimes(1);
  } finally { plan.mockRestore(); rpc.mockRestore(); }
});

describe('#3873 the daily target and the machine days are close at hand', () => {
  const loadCost = async () => {
    const { rollupProject } = await import('@/src/lib/workOrderPlanVsActual');
    const workOrders = [{ id: 'w1', woNumber: 'WO-1', title: 'One', status: 'Issued', currency: 'IDR', revenue: '100.00', revenueComplete: true }];
    const usage = (id: string, reference: string, quantity: number) => ({ ...ln('equipment_usage', id, null), reference, quantity, quantityUnit: 'hours', currency: 'IDR', amount: '10.00', reason: 'counted', personId: null });
    const lines = [usage('eq1', 'Welder', 8), usage('eq2', 'Welder', 6), usage('eq3', 'Crane', 5)];
    h.pva = q({ workOrders, plans: [], split: null, rollup: rollupProject({ workOrders, lines, plans: [], split: null, restricted: false } as never) });
    h.lines = q({ equipment_usage: lines });
    h.links = q({ 'equipment_usage:eq1': '/equipment/assets/a', 'equipment_usage:eq2': '/equipment/assets/a', 'equipment_usage:eq3': '/equipment/assets/b' });
  };
  const order = () => [...screen.getByTestId('wo-area-cost').querySelectorAll('[data-testid]')].map((el) => el.getAttribute('data-testid'))
    .filter((id) => ['wo-cost-figures', 'wo-plan-figures', 'wo-page-daily-target', 'wo-page-pva-categories', 'wo-page-revenue-plan', 'wo-cost-variations-stub'].includes(id!));

  it('puts the plan strip and the daily target between the cost figures and the cost by category', async () => {
    revenuePlan.on = true;
    await loadCost();
    await renderPage('cost');
    await screen.findByTestId('wo-plan-figures');
    expect(order()).toEqual(['wo-cost-figures', 'wo-plan-figures', 'wo-page-daily-target', 'wo-page-pva-categories', 'wo-page-revenue-plan', 'wo-cost-variations-stub']);
  });
  it('reads as before when the organisation has no revenue plan', async () => {
    await loadCost();
    await renderPage('cost');
    await screen.findByTestId('wo-page-pva-categories');
    expect(order()).toEqual(['wo-cost-figures', 'wo-page-pva-categories', 'wo-cost-variations-stub']);
  });
  it('keeps the daily target while the cost read is still running, failed, or closed to the role', async () => {
    revenuePlan.on = true;
    const loading = await renderPage('cost');
    expect(await screen.findByTestId('wo-page-daily-target')).toBeInTheDocument();
    loading.unmount();
    h.pva = q(undefined, { isError: true });
    const failed = await renderPage('cost');
    expect(await screen.findByTestId('wo-page-daily-target')).toBeInTheDocument();
    failed.unmount();
    priceVisibility.visible = false; h.canBilling = false;
    await renderPage('cost');
    expect(await screen.findByTestId('wo-page-daily-target')).toBeInTheDocument();
  });
  it('gives the equipment section the cost address only when the role sees cost and plan', async () => {
    const view = await renderPage('material');
    expect((await screen.findByTestId('wo-equipment-stub')).dataset.costHref).toBe('/work-orders/w1/cost');
    view.unmount();
    h.canBilling = false; h.stock = true;
    await renderPage('material');
    expect((await screen.findByTestId('wo-equipment-stub')).dataset.costHref).toBe('none');
  });
  it('?machine= opens the cost list on that machine, with its total, and "Show all costs" still clears it', async () => {
    await loadCost();
    await renderEntry('/work-orders/w1/cost?machine=a');
    expect(await screen.findByTestId('cost-machine-filter')).toHaveTextContent('Welder');
    expect(screen.getByTestId('cost-machine-total-Welder-hours')).toHaveTextContent('14');
    expect(screen.getByTestId('cost-line-eq1')).toBeVisible();
    expect(screen.queryByTestId('cost-line-eq3')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show all costs' }));
    expect(screen.queryByTestId('cost-machine-filter')).toBeNull();
    expect(screen.getByTestId('cost-line-eq3')).toBeVisible();
  });
  it('waits for the machine links before it draws the filtered list', async () => {
    await loadCost();
    h.links = q(undefined, { isPending: true });
    await renderEntry('/work-orders/w1/cost?machine=a');
    await waitFor(() => expect(document.getElementById('work-order-cost-ledger')).not.toBeNull());
    expect(screen.queryByText(/equipment\/assets/)).toBeNull();
  });
});

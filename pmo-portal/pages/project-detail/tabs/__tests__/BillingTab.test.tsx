import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { DocumentViewerContext, type DocumentViewerApi } from '@/src/components/documents';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { formatNumberMax2 } from '@/src/lib/format';
import { setActiveLocale, setActiveOrgTimezone, resetActiveLocale } from '@/src/lib/locale/activeLocale';
import { parseMissingKeyHandler } from '@/src/lib/i18n';

vi.mock('@/src/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/ui')>();
  const ButtonWithVariant = (props: React.ComponentProps<typeof actual.Button>) => {
    const buttonProps = { ...props, 'data-variant': props.variant ?? 'primary' } as React.ComponentProps<typeof actual.Button>;
    return React.createElement(actual.Button, buttonProps);
  };
  return { ...actual, Button: ButtonWithVariant };
});
vi.mock('@/src/components/blocks/ActionButton', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/blocks/ActionButton')>();
  const ButtonWithVariant = (props: React.ComponentProps<typeof actual.Button>) => {
    const buttonProps = { ...props, 'data-variant': props.variant ?? 'primary' } as React.ComponentProps<typeof actual.Button>;
    return React.createElement(actual.Button, buttonProps);
  };
  return { ...actual, Button: ButtonWithVariant };
});

const h = vi.hoisted(() => ({
  docEnabled: [] as Array<boolean | undefined>,
  role: 'Finance' as string,
  effectiveRole: null as string | null,
  userId: 'u-fin',
  connected: true,
  revenueMode: null as 'native' | 'erp' | null,
  tmInvoice: vi.fn(),
  createBoq: vi.fn(),
  loadItems: vi.fn(),
  routeReady: true,
  billing: { data: null as unknown, isPending: false, isError: false, refetch: vi.fn() },
  boq: [] as unknown[],
  claims: [] as unknown[],
  docs: [] as unknown[],
  docsState: { isPending: false, isError: false, refetch: vi.fn() },
  ordersState: { isPending: false, isError: false, refetch: vi.fn() },
  boqPending: false,
  claimsPending: false,
  tmClaims: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  tmMutation: vi.fn().mockResolvedValue(undefined),
  overdue: [] as unknown[],
  m: {} as Record<string, { mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>,
  trace: vi.fn().mockResolvedValue({ stages: [], retention: null, deadline: null }),
}));
// #1457: the invoice-overdue figure is bounded by the org's business day (fixed here per test file).
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-06-01', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.effectiveRole ?? h.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'org-1' } }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never, ctx: Record<string, unknown> = {}) => can(action, entity, { realRole: h.role, ...ctx } as never) };
});
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ connected: h.connected, loadOptions: h.loadItems }) }));
// Who raises invoices follows the ERP connection unless a test pins it.
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => h.revenueMode ?? (h.connected ? 'erp' : 'native') }));
vi.mock('@/src/hooks/useOwnershipCacheSync', () => ({ useRevenueRouteReady: () => h.routeReady }));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useProjectBilling: () => h.billing,
  useBoqItems: () => ({ data: h.boq, isPending: h.boqPending, isError: false, refetch: vi.fn() }),
  useProjectClaims: () => ({ data: h.claims, isPending: h.claimsPending, isError: false, refetch: vi.fn() }),
  useProgressBillingMutations: () => h.m,
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [], ...h.ordersState }) }));
vi.mock('@/src/hooks/useWorkOrderAcceptances', () => ({
  useWorkOrderLines: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectWorkOrderLines: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useDocuments', () => ({ useDocuments: (_p: string, enabled?: boolean) => { h.docEnabled.push(enabled); return { data: h.docs, ...h.docsState }; } }));
// #2522: the claim drawer's billing stages; a claim with no stage plan renders nothing.
vi.mock('@/src/hooks/useBillingStages', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useBillingStages')>(),
  useBillingReconciliation: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useClaimBillingTrace: () => ({ data: { stages: [], retention: null, deadline: null }, isPending: false, isError: false, refetch: vi.fn() }),
  useBillingStageMutations: () => ({ attachDocument: { mutateAsync: vi.fn(), isPending: false }, completeStage: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useEquipment', () => ({ useEquipmentAssetPages: () => ({ data: { pages: [{ rows: [] }] }, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(), total: 0 }) }));
vi.mock('@/src/hooks/useTimeAndMaterials', () => ({
  useTmRateLines: () => ({ data: { rows: [], truncated: false }, isPending: false, isError: false, refetch: vi.fn() }),
  useTmRateAssignees: () => ({ data: { rows: [], truncated: false }, isPending: false, isError: false, refetch: vi.fn() }),
  useTmClaims: () => h.tmClaims,
  useTmClaimPreview: () => ({ data: { rows: [], truncated: false }, isPending: false, isError: false, refetch: vi.fn() }),
  useTmClaimSources: () => ({ data: { rows: [], truncated: false, totalCount: 0 }, isPending: false, isError: false, refetch: vi.fn() }),
  useDeselectTmSource: () => ({ mutateAsync: h.tmMutation, isPending: false }),
  useSaveTmRateLine: () => ({ mutateAsync: h.tmMutation, isPending: false }),
  useSetTmRateAssignee: () => ({ mutateAsync: h.tmMutation, isPending: false }),
  useEndTmRateAssignee: () => ({ mutateAsync: h.tmMutation, isPending: false }),
  useEndTmRateLine: () => ({ mutateAsync: h.tmMutation, isPending: false }),
  useAssembleTmClaim: () => ({ mutateAsync: h.tmMutation, isPending: false }),
  usePrepareTmSignoff: () => ({ mutateAsync: h.tmMutation, isPending: false }),
  useWithdrawTmSignoff: () => ({ mutateAsync: h.tmMutation, isPending: false }),
  useConfirmTmSignoff: () => ({ mutateAsync: h.tmMutation, isPending: false }),
  useInvoiceTmClaimNative: () => ({ mutateAsync: h.tmInvoice, isPending: false }),
}));
// #1278: the import wizard parses a real .xlsx; the journey drives the preview -> apply steps from a parsed sheet.
vi.mock('@/src/lib/import', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/lib/import')>()), parseWorkbook: vi.fn() }));
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { repositories: { ...actual.repositories,
    progressBilling: { ...actual.repositories.progressBilling, createBoq: h.createBoq, listBoq: async () => [] },
    billingStages: { ...actual.repositories.billingStages, overdueStepsByClaim: async () => h.overdue, trace: h.trace },
  } };
});
import { parseWorkbook } from '@/src/lib/import';
import BillingTab from '../BillingTab';
import { summarizeInvoiceSettlement } from '@/src/lib/invoiceSettlement';

const FACTS = {
  currency: 'IDR', contractNet: 1_000_000, workBilled: 250_000, dpBilled: 200_000, dpRecovered: 40_000, notSubmitted: 40_000,
  assessment: { month: '2026-10-01', pctComplete: 60 }, claimedByBoqItem: { b1: 5, b2: 6 }, assessedByBoqItem: { b1: 6 },
  earnedValue: 0, contractLines: [],
};
const BOQ = [
  { id: 'b1', org_id: 'o', project_id: 'p1', earning_basis: 'unit_rate', line_no: null, import_key: null, item_code: 'SURVEY', description: 'Route survey', unit: 'km', quantity: 10, rate: 50000, created_at: '' },
  { id: 'b2', org_id: 'o', project_id: 'p1', earning_basis: 'unit_rate', line_no: null, import_key: null, item_code: 'STATION', description: 'Station build', unit: 'unit', quantity: 5, rate: 100000, created_at: '' },
];
const claim = (id: string, extra: Record<string, unknown> = {}) => ({
  id, org_id: 'o', project_id: 'p1', work_order_id: null, kind: 'progress', currency: 'IDR', gross_amount: 200000,
  down_payment_amount: null, recovery_pct: null, dp_recovery_amount: 40000, dp_item_code: 'DP-ITEM', created_by: 'u-fin',
  created_at: '2026-10-01T00:00:00Z', withdrawn_by: null, withdrawn_at: null, lines: [], evidence: [], invoice: null, ...extra,
});
const CLAIMS = [
  claim('k1'),
  claim('k2', { evidence: [{ id: 'ev-1', document_id: 'doc-1', document_status: 'Issued', document_revision: 'A' }] }),
  claim('k3', { invoice: { si_number: 'ACC-SINV-1', status: 'Unpaid', amount: 160000 } }),
];
const DOCS = [{ id: 'doc-1', org_id: 'o', project_id: 'p1', code: null, category: 'Report', title: 'Progress report', revision: 'A', status: 'Issued', doc_date: null, author_id: null, file_path: 'docs/report.pdf', created_at: '' }];
// C5/C6: summary figures are whole bare numbers; the currency and tax basis sit once in the summary heading.
const money = (value: number) => formatNumberMax2(value);

beforeEach(() => {
  vi.clearAllMocks();
  h.docEnabled.length = 0;
  h.role = 'Finance'; h.effectiveRole = null; h.userId = 'u-fin'; h.connected = true; h.routeReady = true;
  h.billing = { data: FACTS, isPending: false, isError: false, refetch: vi.fn() };
  h.boq = BOQ; h.claims = CLAIMS; h.docs = DOCS;
  h.docsState = { isPending: false, isError: false, refetch: vi.fn() };
  h.ordersState = { isPending: false, isError: false, refetch: vi.fn() };
  h.boqPending = false; h.claimsPending = false;
  h.tmClaims = { data: { rows: [], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
  h.tmMutation.mockReset().mockResolvedValue(undefined);
  h.revenueMode = null; h.tmInvoice.mockReset().mockResolvedValue('tm-1');
  h.overdue = [];
  h.trace.mockReset().mockResolvedValue({ stages: [], retention: null, deadline: null });
  h.m = Object.fromEntries(['createBoq', 'updateBoq', 'deleteBoq', 'recordAssessment', 'createClaim', 'attachEvidence', 'withdrawClaim', 'raiseInvoice', 'raiseNativeInvoice']
    .map((name) => [name, { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false }]));
});

function renderTab(clientId: string | null = 'c1', initialEntry = '/', mode: 'full' | 'contract-tools' | 'contract-time-materials' = 'full', open?: DocumentViewerApi['open']) {
  const content = <><BillingTab projectId="p1" currency="IDR" clientId={clientId} projectManagerId="pm-1" mode={mode} /><RouteSearch /></>;
  render(<QueryClientTestProvider><MemoryRouter initialEntries={[initialEntry]}><ToastProvider>{open ? <DocumentViewerContext.Provider value={{ open, close: vi.fn() }}>{content}</DocumentViewerContext.Provider> : content}</ToastProvider></MemoryRouter></QueryClientTestProvider>);
  return userEvent.setup();
}

const RouteSearch = () => {
  const location = useLocation();
  return <output data-testid="billing-route-search" aria-hidden="true">{location.search}</output>;
};

// #891: the withdrawn-claim refusal headline is LOCALIZED — assertions pin the REAL shipped copy.
const readCatalogue = (lng: 'en' | 'id') =>
  JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/common.json`), 'utf8')) as Record<string, unknown>;
const readProjectCatalogue = (lng: 'en' | 'id') =>
  JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/project.json`), 'utf8')) as Record<string, unknown>;
const readStatusCatalogue = (lng: 'en' | 'id') =>
  JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/status.json`), 'utf8')) as Record<string, unknown>;

async function renderTabLocalized(lng: 'en' | 'id') {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng,
    fallbackLng: 'en',
    defaultNS: 'common',
    fallbackNS: 'common',
    ns: ['common', 'project', 'status'],
    resources: {
      en: { common: readCatalogue('en'), project: readProjectCatalogue('en'), status: readStatusCatalogue('en') },
      id: { common: readCatalogue('id'), project: readProjectCatalogue('id'), status: readStatusCatalogue('id') },
    },
    parseMissingKeyHandler,
    returnEmptyString: false,
  });
  render(
    <QueryClientTestProvider><I18nextProvider i18n={i18n}>
      <MemoryRouter><ToastProvider><BillingTab projectId="p1" currency="IDR" clientId="c1" projectManagerId="pm-1" /></ToastProvider></MemoryRouter>
    </I18nextProvider></QueryClientTestProvider>,
  );
  return { user: userEvent.setup(), i18n };
}

describe('BillingTab', () => {
  it('#2895 New claim renders while its sources still load, and each source keeps its own loading line', () => {
    h.routeReady = false; // the claims card owns the primary action while the invoice route is not ready
    h.boqPending = true; h.claimsPending = true;
    h.billing = { data: null, isPending: true, isError: false, refetch: vi.fn() };
    h.ordersState = { isPending: true, isError: false, refetch: vi.fn() };
    renderTab();
    expect(screen.getByRole('button', { name: 'New claim' })).toBeInTheDocument();
    expect(screen.getByText('Loading contract lines…')).toBeInTheDocument();
    expect(screen.getByText('Loading billing figures…')).toBeInTheDocument();
    expect(screen.getByText('Loading claims…')).toBeInTheDocument();
    expect(screen.getByText('Loading customer orders…')).toBeInTheDocument();
  });

  it('AC-BSX-011 the overdue-step marker names the step and the days over on the claim row (#2680)', async () => {
    h.overdue = [{ claimId: 'k1', stepName: 'Client review', daysOver: 3 }];
    renderTab();
    expect(await screen.findByText('Client review overdue by 3 days')).toBeInTheDocument();
  });

  it('document-preview AC-016 shows a billing evidence title that opens the shared viewer', async () => {
    const open = vi.fn<DocumentViewerApi['open']>();
    const user = renderTab('c1', '/', 'full', open);
    await user.click(screen.getAllByRole('button', { name: /Open Progress claim from/ })[1]);
    const drawer = within(screen.getByRole('dialog'));
    await user.click(drawer.getByRole('button', { name: 'Preview Progress report' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].key).toBe('project-document:doc-1');
  });

  it('document-preview AC-017 never shows a raw id for unreadable billing evidence', async () => {
    h.docs = [];
    const user = renderTab();
    await user.click(screen.getAllByRole('button', { name: /Open Progress claim from/ })[1]);
    const drawer = within(screen.getByRole('dialog'));
    expect(drawer.getByText('Document not available')).toBeInTheDocument();
    expect(drawer.queryByText('doc-1')).toBeNull();
    expect(drawer.queryByRole('button', { name: /Preview/ })).toBeNull();
  });

  it('C21 keeps the eligible row invoice action secondary while New claim remains the primary action', async () => {
    h.routeReady = false;
    const user = renderTab();
    const newClaim = screen.getByRole('button', { name: 'New claim' });
    const raiseInvoice = within(screen.getByTestId('claim-actions-k2')).getByRole('button', { name: 'Raise invoice' });

    expect(newClaim).toHaveAttribute('data-variant', 'primary');
    expect(raiseInvoice).toHaveAttribute('data-variant', 'outline');

    await user.click(raiseInvoice);
    const raiseDialog = await screen.findByRole('dialog');
    expect(within(raiseDialog).getByText("Raise this claim's invoice?")).toBeInTheDocument();
    await user.click(within(raiseDialog).getByRole('button', { name: 'Cancel' }));
    await user.click(newClaim);
    expect(await screen.findByRole('dialog', { name: 'New billing claim' })).toBeInTheDocument();
  });

  it('renders an unpaid claim invoice status from the project translation catalog', async () => {
    const { i18n } = await renderTabLocalized('id');

    expect(i18n.getResource('id', 'project', 'projectDetail.billing.claims.status.unpaid')).toBe('Belum dibayar');
    expect(screen.getByText('ACC-SINV-1 · Belum dibayar')).toBeInTheDocument();
  });

  const settles = (status: string, amount: number, erp_outstanding_amount: number | null) => ({
    status, amount, erp_outstanding_amount, currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0,
  });

  // Changed field (#2204, FR-SET-006): dev read `paid` 2,000 here (fully-Paid invoices only). Callers showed Paid only
  // when every balance was known, so 2,000 was never rendered; the rule now states settled as unknown.
  it('AC-1402 AC-SET-004 #2204 counts no partial or status-based paid amount when any submitted invoice balance is unknown', () => {
    const invoices = [
      settles('Unpaid', 10_000.01, 4_000.01),
      settles('Paid', 2_000, 0),
      settles('Unpaid', 5_000, null),
      settles('Draft', 500, null),
      settles('Cancelled', 900, 0),
    ];

    expect(summarizeInvoiceSettlement(invoices)).toEqual({
      denomination: 'single',
      currency: 'IDR',
      documentTotal: 17_000.01,
      gross: 17_000.01,
      outstanding: null,
      settled: null,
      balancesKnown: false,
    });
  });

  it('AC-1402 #2204 adds partial payments only when every invoice balance is known', () => {
    expect(summarizeInvoiceSettlement([
      settles('Unpaid', 10_000.01, 4_000.01),
      settles('Paid', 2_000, 0),
    ])).toEqual({ denomination: 'single', currency: 'IDR', documentTotal: 12_000.01, gross: 12_000.01, settled: 8_000, outstanding: 4_000.01, balancesKnown: true });
  });

  it('W6 on the Contract tab the document register is read only once a claim drawer or evidence dialog opens', async () => {
    renderTab('c1', '/', 'contract-time-materials');
    expect(h.docEnabled.length).toBeGreaterThan(0);
    expect(h.docEnabled.every((enabled) => enabled === false)).toBe(true);
    cleanup();
    h.docEnabled.length = 0;
    renderTab('c1', '/projects/p1/contract?open=k1&openType=billingClaim', 'contract-time-materials');
    expect(h.docEnabled.every((enabled) => enabled === false)).toBe(true);
    cleanup();
    h.docEnabled.length = 0;
    renderTab('c1', '/projects/p1/contract?open=k1&openType=billingClaim', 'contract-tools');
    await waitFor(() => expect(h.docEnabled).toContain(true));
  });

  it('AC-PB-008 the summary shows contract, billed, assessed, the gap, DP held, not yet billed and not submitted, net of tax', () => {
    renderTab();
    expect(screen.getByRole('heading', { name: /Billing summary/ })).toHaveTextContent('IDR · excl. tax');
    expect(screen.getByTestId('billing-contract')).not.toHaveTextContent(/\.00|Rp|IDR/);
    expect(screen.getByTestId('billing-contract')).toHaveTextContent(money(1_000_000));
    expect(screen.getByTestId('billing-billed')).toHaveTextContent(money(250_000));
    expect(screen.getByTestId('billing-assessed')).toHaveTextContent(money(600_000));
    expect(screen.getByTestId('billing-gap')).toHaveTextContent(money(350_000));
    expect(screen.getByTestId('billing-dp-held')).toHaveTextContent(money(160_000));
    expect(screen.getByTestId('billing-remaining')).toHaveTextContent(money(750_000));
    expect(screen.getByTestId('billing-not-submitted')).toHaveTextContent(money(40_000));
  });

  it('AC-1402 an Engineer does not see contract totals, claim amounts, or BoQ rates on a direct billing route', () => {
    h.role = 'Engineer';
    renderTab('c1', '/projects/p1/billing?open=k1&openType=billingClaim');

    expect(screen.queryByTestId('billing-contract')).not.toBeInTheDocument();
    expect(screen.queryByText(money(50_000))).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Billing claims' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
  });

  it("AC-PB-008 the not-submitted figure says it counts claims only — never mistaken for the Work orders tab's not yet submitted, which also counts draft invoices (#785 Discover)", () => {
    renderTab();
    expect(screen.getByTestId('billing-not-submitted').closest('div')).toHaveTextContent('Claims raised, not yet submitted');
  });

  it('AC-PB-008 with no assessment the assessed and gap figures are omitted, not shown as a placeholder', () => {
    h.billing = { ...h.billing, data: { ...FACTS, assessment: null, assessedByBoqItem: {} } };
    renderTab();
    expect(screen.queryByTestId('billing-assessed')).toBeNull();
    expect(screen.queryByText('No assessment yet')).toBeNull();
    expect(screen.queryByTestId('billing-gap')).toBeNull();
  });

  it('AC-PB-008 a failed read shows the error, never zeros', () => {
    h.billing = { data: undefined, isPending: false, isError: true, refetch: vi.fn() };
    renderTab();
    expect(screen.getByText('Billing could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByTestId('billing-billed')).toBeNull();
  });

  it('FR-STK-050 the material allowance editor is offered to the project\'s own PM and Finance, not to an Engineer or another PM', async () => {
    i18next.addResourceBundle('en', 'stock', { allowance: { action: 'Material allowance' } }, true, true);
    const offered = () => screen.queryAllByRole('button', { name: 'Material allowance' }).length > 0;
    h.role = 'Finance'; h.userId = 'u-fin';
    const a = render(<QueryClientTestProvider><MemoryRouter><ToastProvider><BillingTab projectId="p1" currency="IDR" clientId="c1" projectManagerId="pm-1" /></ToastProvider></MemoryRouter></QueryClientTestProvider>);
    expect(offered()).toBe(true);
    a.unmount();
    h.role = 'Project Manager'; h.userId = 'pm-1';
    const b = render(<QueryClientTestProvider><MemoryRouter><ToastProvider><BillingTab projectId="p1" currency="IDR" clientId="c1" projectManagerId="pm-1" /></ToastProvider></MemoryRouter></QueryClientTestProvider>);
    expect(offered()).toBe(true);
    b.unmount();
    h.role = 'Project Manager'; h.userId = 'pm-2';
    const c = render(<QueryClientTestProvider><MemoryRouter><ToastProvider><BillingTab projectId="p1" currency="IDR" clientId="c1" projectManagerId="pm-1" /></ToastProvider></MemoryRouter></QueryClientTestProvider>);
    expect(offered()).toBe(false);
    c.unmount();
    h.role = 'Engineer'; h.userId = 'u-eng';
    render(<QueryClientTestProvider><MemoryRouter><ToastProvider><BillingTab projectId="p1" currency="IDR" clientId="c1" projectManagerId="pm-1" /></ToastProvider></MemoryRouter></QueryClientTestProvider>);
    expect(offered()).toBe(false);
  });

  it('FR-STK-050 the material allowance editor is not offered while an Admin views as another role (view-only)', () => {
    i18next.addResourceBundle('en', 'stock', { allowance: { action: 'Material allowance' } }, true, true);
    h.role = 'Admin'; h.userId = 'u-admin'; h.effectiveRole = 'Engineer';
    render(<QueryClientTestProvider><MemoryRouter><ToastProvider><BillingTab projectId="p1" currency="IDR" clientId="c1" projectManagerId="pm-1" /></ToastProvider></MemoryRouter></QueryClientTestProvider>);
    expect(screen.queryAllByRole('button', { name: 'Material allowance' })).toHaveLength(0);
  });

  it('AC-PB-008 the BoQ shows assessed, claimed and left-to-claim quantities and flags over-claiming', () => {
    renderTab();
    expect(screen.getByTestId('boq-assessed-b1')).toHaveTextContent('6');
    expect(screen.getByTestId('boq-claimed-b1')).toHaveTextContent('5');
    expect(screen.getByTestId('boq-remaining-b1')).toHaveTextContent('5');
    expect(screen.getByTestId('boq-assessed-b2')).toHaveTextContent('—');
    expect(screen.getByTestId('boq-remaining-b2')).toHaveTextContent('Over-claimed');
  });

  it('shows fractional lump-sum claimed and remaining as percentages in the table and detail', async () => {
    h.boq = [{ ...BOQ[0], earning_basis: 'lump_sum', unit: 'lot', quantity: 1 }];
    h.billing = { ...h.billing, data: { ...FACTS, claimedByBoqItem: { b1: 0.4 } } };
    const user = renderTab();
    expect(screen.getByTestId('boq-claimed-b1')).toHaveTextContent('40%');
    expect(screen.getByTestId('boq-remaining-b1')).toHaveTextContent('60%');
    await user.click(screen.getByRole('button', { name: /Open SURVEY/ }));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText('40%')).toBeInTheDocument();
    expect(within(drawer).getByText('60%')).toBeInTheDocument();
  });

  it('AC-1402 opens a claim drawer from the row with sourced amounts and evidence', async () => {
    const user = renderTab();
    await user.click(screen.getAllByRole('button', { name: /Open Progress claim from/ })[0]);

    expect(screen.getByRole('heading', { name: 'Progress' })).toBeInTheDocument();
    expect(screen.getByTestId('billing-route-search')).toHaveTextContent('open=k1&openType=billingClaim');
    expect(screen.getByText('No evidence attached yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open full page' })).toBeInTheDocument();
  });

  // #2893: the drawer's stage list waited for the claims list to arrive before its own read even started —
  // reads one after another. The claim id is already in the deep link, so the stage read starts with the
  // tab's own reads, before the claims data lands.
  it('#2893 a deep-linked claim starts its billing-stage read before the claims list arrives', () => {
    h.claims = [];
    renderTab('c1', '/projects/p1/billing?open=k1&openType=billingClaim');
    expect(h.trace).toHaveBeenCalledWith('k1', 'p1');
    // no claim deep link: the stage read is not asked at all
    expect(h.trace).toHaveBeenCalledTimes(1);
  });

  it('#2893 without a claim deep link the billing-stage read is not asked', () => {
    h.claims = [];
    renderTab('c1', '/projects/p1/billing');
    expect(h.trace).not.toHaveBeenCalled();
  });

  it('C4: the evidence row names the document, the revision and the status, never the stored id', async () => {
    const user = renderTab();
    const opens = screen.getAllByRole('button', { name: /Open Progress claim from/ });
    await user.click(opens[1]);
    const drawer = screen.getByRole('dialog');
    // The register title is the label, and the row opens THAT document in the register.
    expect(within(drawer).getByRole('button', { name: 'Preview Progress report' })).toBeInTheDocument();
    expect(within(drawer).getByText('rev A')).toBeInTheDocument();
    const evidenceStatus = within(drawer).getByText('Issued');
    expect(evidenceStatus).toBeInTheDocument();
    expect(evidenceStatus.parentElement).toHaveClass('whitespace-nowrap');
    // The stored row is machinery: a UUID and a status code are not words a person reads.
    expect(within(drawer).queryByText('doc-1')).toBeNull();
  });

  it('C4: in Indonesian the evidence status is Indonesian too (status map, not the stored value)', async () => {
    const { user } = await renderTabLocalized('id');
    const opens = screen.getAllByRole('button', { name: /Buka klaim Progres/ });
    await user.click(opens[1]);
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByRole('button', { name: 'Preview Progress report' })).toBeInTheDocument();
    expect(within(drawer).getByText('Diterbitkan')).toBeInTheDocument();
    expect(within(drawer).queryByText('Issued')).toBeNull();
  });

  it.each(['full', 'contract-time-materials'] as const)('AC-TM-016 opens the existing invoice confirmation with a signed-off T&M claim preselected from %s mode', async (mode) => {
    h.claims = [claim('tm-1', {
      kind: 'time_materials', gross_amount: 400000, dp_recovery_amount: 0,
      evidence: [{ id: 'tm-evidence', document_id: 'doc-1', document_status: 'active', document_revision: 'A' }],
    })];
    h.tmClaims = { data: { rows: [{
      id: 'tm-1', work_order_id: null, period_from: '2026-11-01', period_to: '2026-11-30', status: 'SignedOff',
      currency: 'IDR', gross_amount: 400000, prepared_by: 'u-pm', signoff_prepared_by: 'u-pm', confirmed_by: 'u-fin',
      confirm_basis: 'standard', document_id: 'doc-1', note: null, created_at: '2026-11-03T00:00:00Z', lines: [],
    }], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
    const user = renderTab('c1', '/', mode);

    await user.click(await screen.findByRole('button', { name: /Create invoice/ }));

    const dialog = screen.getByRole('dialog', { name: "Raise this claim's invoice?" });
    expect(within(dialog).getByTestId('raise-figures')).toHaveTextContent(/Claimed\s*IDR/);
  });

  describe('#1817 an organisation with no ERP invoices a signed-off T&M claim in PMO', () => {
    const tmRow = (status: string) => ({
      id: 'tm-1', work_order_id: null, period_from: '2026-11-01', period_to: '2026-11-30', status,
      currency: 'IDR', gross_amount: 400000, prepared_by: 'u-pm', signoff_prepared_by: 'u-pm', confirmed_by: status === 'SignedOff' ? 'u-fin' : null,
      confirm_basis: 'standard', document_id: 'doc-1', note: null, created_at: '2026-11-03T00:00:00Z', lines: [],
    });
    const given = (status: string, claimExtra: Record<string, unknown> = {}) => {
      h.connected = false;
      h.claims = [claim('tm-1', {
        kind: 'time_materials', gross_amount: 400000, dp_recovery_amount: 0,
        evidence: [{ id: 'tm-evidence', document_id: 'doc-1', document_status: 'active', document_revision: 'A' }], ...claimExtra,
      })];
      h.tmClaims = { data: { rows: [tmRow(status)], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
    };

    it('AC-TM-020 UI: no ERP, a signed-off unraised T&M claim shows "Create invoice" to Finance', async () => {
      given('SignedOff');
      renderTab();
      expect(await screen.findByRole('button', { name: /Create invoice/ })).toBeInTheDocument();
    });

    it('AC-TM-020 UI: confirm calls the native mutation, not the ERP raise', async () => {
      given('SignedOff');
      const user = renderTab();
      await user.click(await screen.findByRole('button', { name: /Create invoice/ }));
      const dialog = screen.getByRole('dialog', { name: 'Create this claim\'s invoice?' });
      expect(within(dialog).getByText(/A draft invoice is created in PMO from this claim/)).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Create invoice' }));
      expect(h.tmInvoice).toHaveBeenCalledExactlyOnceWith('tm-1');
      expect(h.m.raiseInvoice.mutateAsync).not.toHaveBeenCalled();
      expect(await findToastAnnouncement('status', 'Invoice drafted in PMO')).toBeInTheDocument();
    });

    it('AC-TM-021 UI: no button for a Draft claim, a withdrawn claim or an already-invoiced claim', async () => {
      given('Draft');
      renderTab();
      await screen.findByText(/Rate card/i);
      expect(screen.queryByRole('button', { name: /Create invoice/ })).toBeNull();
    });

    it.each([
      ['withdrawn', { withdrawn_at: '2026-11-04T00:00:00Z' }],
      ['already invoiced', { invoice: { si_number: null, pmo_number: null, status: 'Draft', amount: 400000 } }],
    ])('AC-TM-021 UI: no button for a %s claim', async (_name, extra) => {
      given('SignedOff', extra);
      renderTab();
      await screen.findByText(/Rate card/i);
      expect(screen.queryByRole('button', { name: /Create invoice/ })).toBeNull();
    });

    it('AC-TM-021 UI: an invoiced claim row reads the invoice status, then the PMO invoice number once approved', async () => {
      given('SignedOff', { invoice: { si_number: null, pmo_number: 'INV-2611060001', status: 'Unpaid', amount: 400000 } });
      renderTab();
      expect(await screen.findByText('Invoiced · INV-2611060001')).toBeInTheDocument();
    });

    // An Engineer never sees the money section at all (canViewMoney), so only the Project Manager reaches the gate.
    it('AC-TM-023 UI: no button for a Project Manager', async () => {
      given('SignedOff');
      h.role = 'Project Manager'; h.userId = 'pm-2';
      renderTab();
      await screen.findByText(/Rate card/i);
      expect(screen.queryByRole('button', { name: /Create invoice/ })).toBeNull();
    });

    it('AC-TM-021 UI: a "claim already invoiced" refusal says so in plain words', async () => {
      const { AppError } = await import('@/src/lib/appError');
      given('SignedOff');
      h.tmInvoice.mockRejectedValue(new AppError('this claim already has an invoice', 'claim-already-invoiced'));
      const user = renderTab();
      await user.click(await screen.findByRole('button', { name: /Create invoice/ }));
      await user.click(within(screen.getByRole('dialog', { name: 'Create this claim\'s invoice?' })).getByRole('button', { name: 'Create invoice' }));
      expect(await findToastAnnouncement('alert', 'This claim already has an invoice.')).toBeInTheDocument();
    });

    it('AC-TM-020 UI: with an ERP connected the ERP raise is used and the native one is never called', async () => {
      given('SignedOff');
      h.connected = true;
      const user = renderTab();
      await user.click(await screen.findByRole('button', { name: /Create invoice/ }));
      await user.click(screen.getByRole('button', { name: 'Create ERP invoice' }));
      expect(h.m.raiseInvoice.mutateAsync).toHaveBeenCalledWith({ claimId: 'tm-1', customerId: 'c1', intent: { id: 'tm-1', idempotencyKey: expect.any(String) } });
      expect(h.tmInvoice).not.toHaveBeenCalled();
    });
  });

  it('AC-1402 restores a billing record drawer from the open URL', async () => {
    renderTab('c1', '/projects/p1/billing?open=b1&openType=billingBoq');

    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('heading', { name: 'Route survey' })).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Open full page' })).toBeInTheDocument();
  });

  it('AC-PB-008 a claim without evidence can be evidenced but not raised', () => {
    renderTab();
    const actions = within(screen.getByTestId('claim-actions-k1'));
    expect(actions.getByRole('button', { name: 'Attach evidence' })).toBeInTheDocument();
    expect(actions.getByText('Attach evidence before raising')).toBeInTheDocument();
    expect(actions.queryByRole('button', { name: 'Raise invoice' })).toBeNull();
    expect(screen.getByTestId('claim-evidence-k1')).toHaveTextContent('0');
    expect(screen.getByTestId('claim-evidence-k2')).toHaveTextContent('1');
  });

  it("AC-PB-009 raising confirms the server's figures and dispatches for the project's client", async () => {
    const user = renderTab();
    await user.click(within(screen.getByTestId('claim-actions-k2')).getByRole('button', { name: 'Raise invoice' }));
    expect(screen.getByTestId('raise-figures')).toHaveTextContent(money(200_000));
    expect(screen.getByTestId('raise-figures')).toHaveTextContent(money(40_000));
    expect(screen.getByTestId('raise-figures')).toHaveTextContent(money(160_000));
    await user.click(screen.getByRole('button', { name: 'Create ERP invoice' }));
    expect(h.m.raiseInvoice.mutateAsync).toHaveBeenCalledWith({ claimId: 'k2', customerId: 'c1', intent: { id: 'k2', idempotencyKey: expect.any(String) } });
  });

  it('AC-PB-009 a refused raise leaves the claim not raised', async () => {
    h.m.raiseInvoice.mutateAsync.mockRejectedValue(new Error('ERP unreachable'));
    const user = renderTab();
    await user.click(within(screen.getByTestId('claim-actions-k2')).getByRole('button', { name: 'Raise invoice' }));
    await user.click(screen.getByRole('button', { name: 'Create ERP invoice' }));
    expect(await screen.findAllByText('Not raised')).toHaveLength(2);
    expect(screen.getByText(/ACC-SINV-1/)).toBeInTheDocument();
  });

  it('AC-PB-009 a withdrawn-claim refusal (SQLSTATE 55000, carried by dispatchClient) toasts the specific headline, never the generic one', async () => {
    const { AppError } = await import('@/src/lib/appError');
    h.m.raiseInvoice.mutateAsync.mockRejectedValue(
      new AppError('this progress claim was withdrawn, so no invoice can be raised for it', '55000'),
    );
    const user = renderTab();
    await user.click(within(screen.getByTestId('claim-actions-k2')).getByRole('button', { name: 'Raise invoice' }));
    await user.click(screen.getByRole('button', { name: 'Create ERP invoice' }));
    const toast = await findToastAnnouncement('alert', "This claim was withdrawn. Its invoice can't be raised.");
    expect(toast).toHaveTextContent("This claim was withdrawn. Its invoice can't be raised.");
    expect(toast).not.toHaveTextContent('Update failed');
  });

  it('AC-PB-009 the withdrawn-claim refusal headline is localized — Bahasa (id) under an id session', async () => {
    const { AppError } = await import('@/src/lib/appError');
    h.m.raiseInvoice.mutateAsync.mockRejectedValue(
      new AppError('this progress claim was withdrawn, so no invoice can be raised for it', '55000'),
    );
    const { user } = await renderTabLocalized('id');
    await user.click(within(screen.getByTestId('claim-actions-k2')).getByRole('button', { name: 'Terbitkan invoice' }));
    await user.click(screen.getByRole('button', { name: 'Buat invoice ERP' }));
    const toast = await findToastAnnouncement('alert', 'Tagihan ini telah ditarik. Invoice-nya tidak dapat diterbitkan.');
    expect(toast).toHaveTextContent('Tagihan ini telah ditarik. Invoice-nya tidak dapat diterbitkan.');
    expect(toast).not.toHaveTextContent('Update failed');
  });

  describe('#2624 a progress claim with an open billing stage (FR-BST-020)', () => {
    const STAGE_MSG = 'Complete every billing stage of this claim before raising its invoice.';
    it('AC-BST-005 UI: the claim offers no Raise invoice and names the open stage as the reason, never the withdrawn message', async () => {
      h.claims = [claim('k2', { evidence: [{ id: 'ev-1', document_id: 'doc-1', document_status: 'Issued', document_revision: 'A' }], open_stage_count: 1 })];
      const user = renderTab();
      const actions = within(screen.getByTestId('claim-actions-k2'));
      expect(actions.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
      expect(actions.getByText(STAGE_MSG)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /Open Progress claim from/ }));
      const drawer = within(screen.getByRole('dialog'));
      expect(drawer.queryByRole('button', { name: 'Raise invoice' })).not.toBeInTheDocument();
      expect(drawer.getByText(STAGE_MSG)).toBeInTheDocument();
      expect(drawer.queryByText(/withdrawn/i)).not.toBeInTheDocument();
      expect(actions.queryByText(/withdrawn/i)).not.toBeInTheDocument();
    });
    it('AC-BST-005 UI: once every stage is complete the claim offers Raise invoice again', () => {
      h.claims = [claim('k2', { evidence: [{ id: 'ev-1', document_id: 'doc-1', document_status: 'Issued', document_revision: 'A' }], open_stage_count: 0 })];
      renderTab();
      expect(within(screen.getByTestId('claim-actions-k2')).getByRole('button', { name: 'Raise invoice' })).toBeInTheDocument();
    });
    it('AC-BST-005 UI: a billing-stages-incomplete refusal toasts the stage reason, never "withdrawn"', async () => {
      const { AppError } = await import('@/src/lib/appError');
      h.m.raiseInvoice.mutateAsync.mockRejectedValue(new AppError('complete every billing stage', 'billing-stages-incomplete'));
      const user = renderTab();
      await user.click(within(screen.getByTestId('claim-actions-k2')).getByRole('button', { name: 'Raise invoice' }));
      await user.click(screen.getByRole('button', { name: 'Create ERP invoice' }));
      const toast = await findToastAnnouncement('alert', STAGE_MSG);
      expect(toast).toHaveTextContent(STAGE_MSG);
      expect(toast).not.toHaveTextContent('withdrawn');
    });
    it('AC-BST-005 UI: the stage reason is localized — Bahasa (id)', async () => {
      h.claims = [claim('k2', { evidence: [{ id: 'ev-1', document_id: 'doc-1', document_status: 'Issued', document_revision: 'A' }], open_stage_count: 2 })];
      await renderTabLocalized('id');
      expect(within(screen.getByTestId('claim-actions-k2')).getByText('Selesaikan semua tahap penagihan klaim ini sebelum menerbitkan invoice-nya.')).toBeInTheDocument();
    });
  });

  it('keeps evidence unavailable while documents load and offers retry after failure', async () => {
    h.docsState = { isPending: true, isError: false, refetch: vi.fn() };
    const user = renderTab();
    await user.click(within(screen.getByTestId('claim-actions-k1')).getByRole('button', { name: 'Attach evidence' }));
    expect(screen.queryByText(/No issued or approved document/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Evidence document')).not.toBeInTheDocument();
  });

  it('offers document retry instead of an empty evidence state on read failure', async () => {
    h.docsState = { isPending: false, isError: true, refetch: vi.fn() };
    const user = renderTab();
    await user.click(within(screen.getByTestId('claim-actions-k1')).getByRole('button', { name: 'Attach evidence' }));
    expect(screen.queryByText(/No issued or approved document/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(h.docsState.refetch).toHaveBeenCalled();
  });

  it('#2895 offers New claim while customer orders load, and the card still names the loading source', () => {
    h.routeReady = false;
    h.ordersState = { isPending: true, isError: false, refetch: vi.fn() };
    renderTab();
    // #2895: the primary action no longer hides behind the five source reads; the claim form (and its
    // disabled submit) is what refuses a claim whose sources have not landed — see "retains a claim draft".
    expect(screen.getByRole('button', { name: 'New claim' })).toBeInTheDocument();
    expect(screen.getByText('Loading customer orders…')).toBeInTheDocument();
  });

  it('retains a claim draft while a required source fails and recovers', async () => {
    h.routeReady = false;
    const user = userEvent.setup();
    const tree = () => <QueryClientTestProvider><MemoryRouter><ToastProvider><BillingTab projectId="p1" currency="IDR" clientId="c1" projectManagerId="pm-1" /></ToastProvider></MemoryRouter></QueryClientTestProvider>;
    const view = render(tree());
    await user.click(screen.getByRole('button', { name: 'New claim' }));
    const dialog = screen.getByRole('dialog', { name: 'New billing claim' });
    await user.type(within(dialog).getByLabelText(/SURVEY.*Route survey/), '2.5');
    h.ordersState.isPending = true;
    view.rerender(tree());
    expect(within(screen.getByRole('dialog')).getByLabelText(/SURVEY.*Route survey/)).toHaveValue('2.5');
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create claim' })).toBeDisabled();
    h.ordersState.isPending = false;
    h.ordersState.isError = true;
    view.rerender(tree());
    expect(within(screen.getByRole('dialog')).getByLabelText(/SURVEY.*Route survey/)).toHaveValue('2.5');
    expect(within(screen.getByRole('dialog')).getByText("Couldn't load customer orders")).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create claim' })).toBeDisabled();
    fireEvent.submit(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create claim' }).closest('form')!);
    expect(h.m.createClaim.mutateAsync).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /retry/i }));
    expect(h.ordersState.refetch).toHaveBeenCalled();
    h.ordersState.isError = false;
    view.rerender(tree());
    expect(within(screen.getByRole('dialog')).getByLabelText(/SURVEY.*Route survey/)).toHaveValue('2.5');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create claim' }));
    expect(h.m.createClaim.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ boqItemId: 'b1', quantity: 2.5 }] }));
  });

  it('#2895 offers retry for failed customer-order data, with the card error state beside the action', async () => {
    h.routeReady = false;
    h.ordersState = { isPending: false, isError: true, refetch: vi.fn() };
    const user = renderTab();
    // #2895: the action stays; the per-source error (and the form's disabled submit, "retains a claim
    // draft") is what stops a claim whose source failed. Retry stays on the card.
    expect(screen.getByRole('button', { name: 'New claim' })).toBeInTheDocument();
    expect(screen.getByText("Couldn't load customer orders")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.ordersState.refetch).toHaveBeenCalled();
  });

  it('AC-PB-008 attaching evidence sends the claim and the chosen document', async () => {
    const user = renderTab();
    await user.click(within(screen.getByTestId('claim-actions-k1')).getByRole('button', { name: 'Attach evidence' }));
    await user.click(screen.getByRole('combobox', { name: 'Evidence document' }));
    await user.click(await screen.findByRole('option', { name: 'Progress report (Issued, rev A)' }));
    await user.click(screen.getByRole('button', { name: 'Attach' }));
    expect(h.m.attachEvidence.mutateAsync).toHaveBeenCalledWith({ claimId: 'k1', documentId: 'doc-1' });
  });

  it("AC-PB-008 the project's PM records progress and edits the BoQ but has no billing buttons", () => {
    h.role = 'Project Manager'; h.userId = 'pm-1';
    renderTab();
    expect(screen.getByRole('button', { name: 'Record progress' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add line' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New claim' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Attach evidence' })).toBeNull();
  });

  it('AC-PB-008 another PM does not record progress on this project', () => {
    h.role = 'Project Manager'; h.userId = 'pm-2';
    renderTab();
    expect(screen.queryByRole('button', { name: 'Record progress' })).toBeNull();
  });

  it('AC-PB-008 Finance can start an invoice without ERP, and the start offers the contract-line claim', async () => {
    h.connected = false;
    const user = renderTab();
    expect(screen.queryByRole('button', { name: 'New claim' })).toBeNull();
    const summaryHeader = screen.getByRole('heading', { name: /Billing summary/ }).parentElement?.parentElement;
    await user.click(within(summaryHeader!).getByRole('button', { name: 'Raise invoice' }));
    expect(await screen.findByRole('button', { name: /Quantity or progress claim/ })).toBeInTheDocument();
  });

  describe('AC-PBL-NAT-004 UI: an organisation with no ERP bills a progress claim in PMO (#2465)', () => {
    beforeEach(() => { h.connected = false; });

    it('offers evidence and withdraw on an open claim, and the raise once it has evidence', () => {
      renderTab();
      const noEvidence = within(screen.getByTestId('claim-actions-k1'));
      expect(noEvidence.getByRole('button', { name: 'Attach evidence' })).toBeInTheDocument();
      expect(noEvidence.getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
      expect(noEvidence.queryByRole('button', { name: 'Raise invoice' })).toBeNull();
      const evidenced = within(screen.getByTestId('claim-actions-k2'));
      expect(evidenced.getByRole('button', { name: 'Raise invoice' })).toBeInTheDocument();
    });

    it('creates the invoice with the PMO mutation, never the ERP raise or the T&M one', async () => {
      const user = renderTab();
      await user.click(within(screen.getByTestId('claim-actions-k2')).getByRole('button', { name: 'Raise invoice' }));
      const dialog = screen.getByRole('dialog', { name: "Create this claim's invoice?" });
      expect(within(dialog).getByTestId('raise-figures')).toHaveTextContent('Net');
      await user.click(within(dialog).getByRole('button', { name: 'Create invoice' }));
      expect(h.m.raiseNativeInvoice.mutateAsync).toHaveBeenCalledExactlyOnceWith('k2');
      expect(h.m.raiseInvoice.mutateAsync).not.toHaveBeenCalled();
      expect(h.tmInvoice).not.toHaveBeenCalled();
      expect(await findToastAnnouncement('status', 'Invoice drafted in PMO')).toBeInTheDocument();
    });

    it('withdraws an open claim without an ERP', async () => {
      const user = renderTab();
      await user.click(within(screen.getByTestId('claim-actions-k1')).getByRole('button', { name: 'Withdraw' }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Withdraw claim' }));
      expect(h.m.withdrawClaim.mutateAsync).toHaveBeenCalledExactlyOnceWith('k1');
    });

    it('names a claim recovered in full in plain words', async () => {
      const { AppError } = await import('@/src/lib/appError');
      h.m.raiseNativeInvoice.mutateAsync.mockRejectedValue(new AppError('the invoice total must be above zero', 'invoice-total-invalid'));
      const user = renderTab();
      await user.click(within(screen.getByTestId('claim-actions-k2')).getByRole('button', { name: 'Raise invoice' }));
      await user.click(within(screen.getByRole('dialog', { name: "Create this claim's invoice?" })).getByRole('button', { name: 'Create invoice' }));
      expect(await findToastAnnouncement('alert', "This claim's net is zero, so there is nothing to invoice. Withdraw it.")).toBeInTheDocument();
    });

    it('offers nothing to a person who may not raise a customer invoice', () => {
      h.role = 'Project Manager'; h.userId = 'pm-2';
      renderTab();
      expect(screen.queryByRole('button', { name: 'Attach evidence' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Raise invoice' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
    });

    it('offers nothing while the project has no client to invoice', () => {
      renderTab(null);
      expect(screen.queryByRole('button', { name: 'Attach evidence' })).toBeNull();
    });
  });

  it('AC-PB-008 Finance gets no billing buttons when the project has no client', () => {
    renderTab(null);
    expect(screen.queryByRole('button', { name: 'New claim' })).toBeNull();
  });

  describe('SUB-B subtraction', () => {
    const QUIET = { ...FACTS, dpBilled: 0, dpRecovered: 0, notSubmitted: 0, assessment: null, assessedByBoqItem: {} };

    it('SUB-B the default summary shows only contract, billed and not-yet-billed; zero or unknown figures are omitted', () => {
      h.billing = { ...h.billing, data: QUIET };
      renderTab();
      expect(screen.getByTestId('billing-contract')).toHaveTextContent(money(1_000_000));
      expect(screen.getByTestId('billing-billed')).toHaveTextContent(money(250_000));
      expect(screen.getByTestId('billing-remaining')).toHaveTextContent(money(750_000));
      for (const id of ['billing-assessed', 'billing-gap', 'billing-dp-held', 'billing-not-submitted']) {
        expect(screen.queryByTestId(id)).toBeNull();
      }
    });

    it('SUB-B a non-zero assessed, DP-held or not-submitted figure appears again, and "excl. tax" is said once on the summary head', () => {
      renderTab();
      for (const id of ['billing-assessed', 'billing-gap', 'billing-dp-held', 'billing-not-submitted']) {
        expect(screen.getByTestId(id)).toBeInTheDocument();
      }
      expect(screen.getAllByText(/excl\. tax/)).toHaveLength(1);
      expect(screen.getByRole('heading', { name: /Billing summary/ })).toHaveTextContent('excl. tax');
      expect(screen.getByTestId('billing-billed')).not.toHaveTextContent('excl. tax');
    });

    it('SUB-B with no BoQ and no claims, both cards sit inside one closed "Quantity billing" disclosure', () => {
      h.boq = []; h.claims = [];
      renderTab();
      const details = screen.getByText('Quantity billing').closest('details') as HTMLDetailsElement;
      expect(details).not.toBeNull();
      expect(details.open).toBe(false);
      expect(within(details).getByText('Bill of quantities')).toBeInTheDocument();
      expect(within(details).getByText('Billing claims')).toBeInTheDocument();
    });

    it('SUB-B once there is a BoQ line or a claim, the cards render plainly without the disclosure', () => {
      renderTab();
      expect(screen.queryByText('Quantity billing')).toBeNull();
      expect(screen.getByText('Bill of quantities').closest('details')).toBeNull();
    });

    it('M18 "New claim" is hidden while "Raise invoice" is offered, and shown when it is not', () => {
      renderTab();
      const summaryHeader = screen.getByRole('heading', { name: /Billing summary/ }).parentElement?.parentElement;
      expect(within(summaryHeader!).getByRole('button', { name: 'Raise invoice' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'New claim' })).toBeNull();
    });

    it('SUB-B Finance without a resolved revenue route keeps the "New claim" button', () => {
      h.routeReady = false;
      renderTab();
      const summaryHeader = screen.getByRole('heading', { name: /Billing summary/ }).parentElement?.parentElement;
      expect(within(summaryHeader!).queryByRole('button', { name: 'Raise invoice' })).toBeNull();
      expect(screen.getByRole('button', { name: 'New claim' })).toBeInTheDocument();
    });
  });

  it('AC-1278 round A item 1: a unit rate shows its exact value — 2.5 stays 2.5, 1.75 stays 1.75, a whole rate stays whole', () => {
    const rateRow = (id: string, itemCode: string, description: string, rate: number) => ({
      id, org_id: 'o', project_id: 'p1', earning_basis: 'unit_rate', line_no: null, import_key: null,
      item_code: itemCode, description, unit: 'm', quantity: 4, rate, created_at: '',
    });
    h.boq = [
      rateRow('r1', 'FRAC', 'Half rate', 2.5),
      rateRow('r2', 'QUART', 'Quarter rate', 1.75),
      rateRow('r3', 'WHOLE', 'Whole rate', 40),
    ];
    renderTab();
    // Item 7: the currency is named once, in the header — never repeated on the figures.
    expect(screen.getByText('Rate (IDR)')).toBeInTheDocument();
    expect(within(screen.getByText('Half rate').closest('tr')!).getByText('2.5')).toBeInTheDocument();
    expect(within(screen.getByText('Quarter rate').closest('tr')!).getByText('1.75')).toBeInTheDocument();
    expect(within(screen.getByText('Whole rate').closest('tr')!).getByText('40')).toBeInTheDocument();
  });

  it('AC-1278 round A item 1: the line drawer shows the exact unit rate with the currency named once', () => {
    h.boq = [{ id: 'r1', org_id: 'o', project_id: 'p1', earning_basis: 'unit_rate', line_no: null, import_key: null, item_code: 'FRAC', description: 'Half rate', unit: 'm', quantity: 4, rate: 2.5, created_at: '' }];
    renderTab('c1', '/?open=r1&openType=billingBoq');
    const drawer = document.querySelector('[data-drawer-panel]');
    expect(drawer).not.toBeNull();
    const rateLabels = within(drawer as HTMLElement).getAllByText('Rate (IDR)');
    expect(rateLabels.length).toBeGreaterThan(0);
    expect(within(rateLabels[0].closest('div')!).getByText('2.5')).toBeInTheDocument();
  });

  it('AC-1278 imports contract lines from a sheet: preview refuses the bad row with zero writes, apply writes only the valid one', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Key', 'Item code', 'Description', 'Unit', 'Quantity', 'Rate'],
      rows: [['L-1', 'SVC-1', 'Trenching', 'm', '12.5', '40'], ['L-2', 'SVC-2', 'Cabling', 'm', '0', '40']],
    });
    h.createBoq.mockResolvedValue({ id: 'new' });
    const user = renderTab();
    await user.click(screen.getByRole('button', { name: 'Import lines' }));
    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), new File(['x'], 'lines.xlsx'));
    await user.click(await screen.findByRole('button', { name: /^next/i }));
    expect(await screen.findByText(/Quantity must be a number above 0/)).toBeInTheDocument();
    expect(h.createBoq).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /^import 1 /i })).toBeEnabled()); // the already-there read finishes first
    await user.click(screen.getByRole('button', { name: /^import 1 /i }));
    await waitFor(() => expect(h.createBoq).toHaveBeenCalledTimes(1));
    expect(h.createBoq).toHaveBeenCalledWith('p1', expect.objectContaining({ importKey: 'L-1', quantity: 12.5, rate: 40 }));
  });

  it('draws one page of a long bill of quantities and reaches the rest (#3851)', async () => {
    h.boq = Array.from({ length: 120 }, (_, i) => ({ ...BOQ[0], id: `long-${i + 1}`, item_code: `LONG-${i + 1}`, description: `Long line ${i + 1}` }));
    const user = renderTab();
    const table = () => screen.getByText('Bill of quantities').closest('[data-slot="card"]') as HTMLElement;
    expect(within(table()).getAllByRole('row')).toHaveLength(51);
    await user.click(within(table()).getByRole('button', { name: 'Page 3' }));
    expect(within(table()).getAllByRole('row')).toHaveLength(21);
    expect(within(table()).getByText(/Long line 120/)).toBeInTheDocument();
  });

  it('AC-1278 one overlay at a time: Import from the lines drawer closes the drawer, and Cancel brings it back with focus on Import lines', async () => {
    const user = renderTab('c1', '/', 'contract-tools');
    await user.click(screen.getByRole('button', { name: 'Edit contract lines' }));
    expect(await screen.findByRole('dialog', { name: 'Bill of quantities' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Import lines' }));
    // the import is the only dialog open: the drawer stepped aside
    expect(await screen.findByRole('dialog', { name: /import contract lines/i })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: 'Bill of quantities' })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(await screen.findByRole('dialog', { name: 'Bill of quantities' })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Import lines' })).toHaveFocus());
  });

  describe('#2462 the contract lines drawer fits its table', () => {
    const FULL = { ...FACTS, contractLines: BOQ.map((row) => ({
      boqItemId: row.id, earningBasis: 'unit_rate', lineNo: null, orderedQuantity: 4, acceptedQuantity: 3, closedFinal: 0, earnedQuantity: 3, contractBalance: 1, allocations: [],
    })) };
    const openLines = async () => {
      i18next.addResourceBundle('en', 'stock', { allowance: { action: 'Material allowance' } }, true, true);
      h.billing = { data: FULL, isPending: false, isError: false, refetch: vi.fn() };
      const user = renderTab('c1', '/', 'contract-tools');
      await user.click(screen.getByRole('button', { name: 'Edit contract lines' }));
      return { user, drawer: await screen.findByRole('dialog', { name: 'Bill of quantities' }) };
    };
    const scrollingBody = (drawer: HTMLElement) => drawer.querySelector<HTMLElement>('.overflow-y-auto')!;

    it('is the widest preset and shows every figure column once, with no column of action buttons', async () => {
      const { drawer } = await openLines();
      expect(drawer.className).toContain('md:w-[min(1200px,96vw)]');
      const headers = within(drawer).getAllByRole('columnheader').map((th) => th.textContent?.trim()).filter(Boolean);
      expect(headers).toEqual(['Item', 'Contract', 'Rate (IDR)', 'Ordered', 'Not yet ordered', 'Accepted (BAST)', 'Assessed', 'Earned', 'Claimed', 'Left to claim', 'Actions']);
      const line = within(drawer).getAllByRole('row')[1];
      // "Actions" is the row menu's own header: the row holds the open control and the menu, no other button.
      expect(within(line).queryByRole('button', { name: 'Edit' })).toBeNull();
      expect(within(line).queryByRole('button', { name: 'Delete' })).toBeNull();
      expect(within(line).queryByRole('button', { name: 'Material allowance' })).toBeNull();
    });

    it('draws stacked cards, never a sideways table, once its room is under 720 px', async () => {
      const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 700, 400));
      try {
        const { drawer } = await openLines();
        expect(within(drawer).queryByRole('table')).toBeNull();
        expect(drawer.querySelector('[data-dt-cards]')).not.toBeNull();
      } finally { box.mockRestore(); }
    });

    it('offers Edit, Material allowance and Delete in the row menu, each with the action it had as a button', async () => {
      h.role = 'Project Manager'; h.userId = 'pm-1';
      const { user, drawer } = await openLines();
      const openMenu = async () => user.click(within(within(drawer).getAllByRole('row')[1]).getByRole('button', { name: /actions/i }));
      await openMenu();
      expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual(['Edit', 'Material allowance', 'Delete']);
      await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete line' }));
      await waitFor(() => expect(h.m.deleteBoq.mutateAsync).toHaveBeenCalledExactlyOnceWith('b1'));
      await openMenu();
      await user.click(await screen.findByRole('menuitem', { name: 'Material allowance' }));
      expect(await screen.findByRole('dialog', { name: /Material allowance|allowance/i })).toBeInTheDocument();
    });

    it('leaves Material allowance out of the row menu for a manager of another project', async () => {
      h.role = 'Project Manager'; h.userId = 'pm-2';
      const { user, drawer } = await openLines();
      await user.click(within(within(drawer).getAllByRole('row')[1]).getByRole('button', { name: /actions/i }));
      expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual(['Edit', 'Delete']);
    });

    it('keeps Import lines and Add line in the foot, outside the part that scrolls', async () => {
      const { user, drawer } = await openLines();
      const add = within(drawer).getByRole('button', { name: 'Add line' });
      const importLines = within(drawer).getByRole('button', { name: 'Import lines' });
      expect(scrollingBody(drawer)).not.toContainElement(add);
      expect(scrollingBody(drawer)).not.toContainElement(importLines);
      expect(add).toHaveAttribute('data-variant', 'primary');
      await user.click(add);
      expect(await screen.findByRole('dialog', { name: 'Add a bill of quantities line' })).toBeInTheDocument();
    });

    it('shows no foot and no row action to a role that may not change contract lines', async () => {
      h.role = 'Engineer'; h.userId = 'u-eng';
      const { drawer } = await openLines();
      expect(within(drawer).queryByRole('button', { name: 'Add line' })).toBeNull();
      expect(within(drawer).queryByRole('button', { name: 'Import lines' })).toBeNull();
      expect(within(drawer).queryByRole('button', { name: /^(Row actions|Actions for )/ })).toBeNull();
      expect(scrollingBody(drawer).nextElementSibling).toBeNull();
    });

    it('keeps the foot while the contract has no lines yet', async () => {
      h.boq = [];
      const { drawer } = await openLines();
      expect(within(drawer).getByText('No bill of quantities yet')).toBeInTheDocument();
      expect(within(drawer).getByRole('button', { name: 'Add line' })).toBeInTheDocument();
    });
  });

  it('AC-1278 offers the import to a role that may create contract lines, and hides it from a Viewer', () => {
    h.role = 'Project Manager';
    const first = renderTab();
    expect(screen.getByRole('button', { name: 'Import lines' })).toBeInTheDocument();
    cleanup();
    h.role = 'Viewer';
    renderTab();
    expect(screen.queryByRole('button', { name: 'Import lines' })).toBeNull();
    void first;
  });

  it('AC-1278 pasted rows import through the same preview-then-apply path as an upload', async () => {
    h.createBoq.mockResolvedValue({ id: 'new' });
    const user = renderTab();
    await user.click(screen.getByRole('button', { name: 'Import lines' }));
    await user.click(screen.getByLabelText(/paste rows copied/i));
    await user.paste('Key\tItem code\tDescription\tUnit\tQuantity\tRate\nL-1\tSVC-1\tTrenching\tm\t12.5\t40\nL-2\tSVC-2\tCabling\tm\t0\t40');
    await user.click(screen.getByRole('button', { name: /use pasted rows/i }));
    await user.click(await screen.findByRole('button', { name: /^next/i }));
    expect(await screen.findByText(/Quantity must be a number above 0/)).toBeInTheDocument();
    expect(h.createBoq).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /^import 1 /i })).toBeEnabled()); // the already-there read finishes first
    await user.click(screen.getByRole('button', { name: /^import 1 /i }));
    await waitFor(() => expect(h.createBoq).toHaveBeenCalledTimes(1));
    expect(h.createBoq).toHaveBeenCalledWith('p1', expect.objectContaining({ importKey: 'L-1' }));
  });

  /**
   * #2088 (WIG, Locale & i18n) — the progress dialog's default month must be the ORGANIZATION's
   * current month, not the viewer device's: month-end entries at 03:00 on the 1st (UTC+7) belong
   * to the new month, while the device day can still be the last of the previous month.
   */
  it('#2088: the progress dialog defaults to the organization month, not the device month', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // 2026-06-30 20:00 UTC == 2026-07-01 03:00 in the org zone (Pacific/Kiritimati, UTC+14);
      // the device zone (+07) still reads 2026-06-30.
      vi.setSystemTime(new Date('2026-06-30T20:00:00Z'));
      setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Pacific/Kiritimati' });
      setActiveOrgTimezone('Pacific/Kiritimati');
      h.role = 'Project Manager'; h.userId = 'pm-1';
      renderTab();

      fireEvent.click(screen.getByRole('button', { name: 'Record progress' }));

      expect(await screen.findByLabelText(/^Month/)).toHaveValue('2026-07');
    } finally {
      vi.useRealTimers();
      resetActiveLocale();
    }
  });
});

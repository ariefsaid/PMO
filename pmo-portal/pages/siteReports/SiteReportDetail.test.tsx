import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { DsrContractItem, DsrReportDetail } from '@/src/lib/db/dailySiteReports';

const load = (lng: 'en' | 'id', ns: string) => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/${ns}.json`), 'utf8'));
function makeI18n(lng: 'en' | 'id') {
  const i18n = i18next.createInstance();
  const bundle = (l: 'en' | 'id') => ({
    common: load(l, 'common'),
    siteReport: load(l, 'siteReport'),
    status: load(l, 'status'),
    waitingList: load(l, 'waitingList'),
  });
  void i18n.init({
    lng,
    fallbackLng: 'en',
    fallbackNS: 'common',
    ns: ['common', 'siteReport', 'status', 'waitingList'],
    defaultNS: 'siteReport',
    resources: { en: bundle('en'), id: bundle('id') },
    initAsync: false,
    interpolation: { escapeValue: false },
  });
  return i18n;
}

/** #1522 site report record page: what each role is offered, and what the day shows (AC-DSR-004/005/008/011/013). */
const h = vi.hoisted(() => ({
  lineChanges: [] as unknown[],
  columns: [] as unknown[],
  columnsFail: false,
  refetchColumns: vi.fn(),
  photoUrl: vi.fn(),
  detail: null as unknown,
  sameDay: [] as unknown[],
  detailPending: false,
  detailError: false,
  settingsStrict: [] as boolean[],
  pageReads: new Set<string>(),
  hoursReads: [] as (string | undefined)[],
  dayHoursReads: [] as (string | undefined)[],
  names: undefined as unknown as Array<{ id: string; full_name: string }> | undefined,
  observeDetailCache: false,
  revenue: [] as unknown[], revenuePending: false, revenueError: false, retryRevenue: vi.fn(),
  equipment: [] as unknown[],
  peopleHours: '8',
  userId: 'eng',
  builtInRoleKey: null as string | null,
  supervisedWos: [] as string[],
  qsRevenue: true,
  realRole: 'Engineer',
  pm: 'pm' as string | null,
  pmName: 'Rina Wati' as string | null,
  noItems: false,
  stockOn: false,
  stockFacts: null as unknown,
  stockError: false,
  searchItems: vi.fn(),
  getItems: vi.fn(),
  allItemsRead: vi.fn(),
  getReport: vi.fn(),
  route: null as unknown,
  routeError: false,
  routeIdCalls: [] as (string | null | undefined)[],
  sectionReads: [] as (string | undefined)[],
  stages: {} as Record<string, string[]>,
  stageReads: [] as boolean[],
  stepsError: false,
  stepsRefetch: vi.fn(),
  stagesFail: false,
  stagesRefetch: vi.fn(),
  steps: undefined as undefined | { checkStep: boolean; enterRoles: string[]; checkRoles: string[]; validateRoles: string[]; checkerSeesRevenue: boolean; builtInRolesEnabled: boolean },
  m: {
    save: { mutateAsync: vi.fn(), isPending: false }, submit: { mutateAsync: vi.fn(), isPending: false },
    validate: { mutateAsync: vi.fn(), isPending: false }, returnReport: { mutateAsync: vi.fn(), isPending: false },
    withdraw: { mutateAsync: vi.fn(), isPending: false },
    correct: { mutateAsync: vi.fn(), isPending: false }, uploadPhoto: { mutateAsync: vi.fn(), isPending: false },
    removePhoto: { mutateAsync: vi.fn(), isPending: false },
    saveCheck: { mutateAsync: vi.fn(), isPending: false }, markChecked: { mutateAsync: vi.fn(), isPending: false },
  },
}));
vi.mock('@/src/hooks/useItemStages', () => ({ useItemStages: (_w: string, _d: string, enabled: boolean) => { h.stageReads.push(enabled); return { data: enabled && !h.stagesFail ? h.stages : undefined, isError: enabled && h.stagesFail, refetch: h.stagesRefetch }; } }));
vi.mock('@/src/hooks/useDailyReportSteps', () => ({ useDailyReportSteps: () => { h.pageReads.add('steps'); return { data: h.steps, isPending: false, isError: h.stepsError, refetch: h.stepsRefetch }; } }));
vi.mock('@/src/hooks/useWorkOrderSections', () => ({
  useWorkOrderSectionRollup: (id: string | undefined) => { h.sectionReads.push(id); return { data: [{ sectionId: 'section-a', code: 'A', name: 'Front A', archivedAt: null }] }; },
}));
vi.mock('@/src/hooks/useDailySiteReports', () => ({
  useMySupervisedWorkOrders: () => ({ data: h.supervisedWos }),
  useDailySiteReport: (id: string) => {
    const cached = useQuery({
      queryKey: ['daily-site-reports', 'o1', 'detail', id],
      enabled: false,
      subscribed: h.observeDetailCache,
    });
    return { data: h.observeDetailCache ? cached.data ?? h.detail : h.detail, isPending: h.detailPending, isError: h.detailError, refetch: vi.fn() };
  },
  useDsrLineChanges: (_id: string, enabled: boolean) => ({ data: enabled ? h.lineChanges : undefined, isSuccess: true }),
  useDailySiteReportRevenue: (_id: string, enabled: boolean) => ({ data: enabled ? h.revenue : undefined, isPending: h.revenuePending, isError: h.revenueError, refetch: h.retryRevenue }),
  useWorkOrderValidatedRevenue: (_id: string, enabled: boolean) => ({ data: enabled ? 140 : undefined }),
  useDsrLookups: (_workOrderId: string, reportId: string, need: { items: boolean }) => {
    h.hoursReads.push(reportId);
    if (need.items) h.allItemsRead();
    return {
      idle: { data: [{ id: 'ir1', label: 'Weather' }] }, weather: { data: [{ id: 'wx1', label: 'Rain' }] },
      items: { data: need.items && !h.noItems ? ITEMS : [] },
      hours: { data: { peopleHours: h.peopleHours, equipment: h.equipment } },
    };
  },
  useDailySiteReportMutations: () => h.m,
  dsrKeys: { detail: (org: string | undefined, id: string | undefined) => ['daily-site-reports', org, 'detail', id] },
}));
vi.mock('@/src/hooks/useAttendanceSecondRecords', () => ({
  useReportDayHours: (reportId?: string) => (h.dayHoursReads.push(reportId), { data: { detail: false, mayEnter: false, mayDecide: false, workers: [] }, isPending: false, isError: false, refetch: vi.fn() }),
  useSecondRecordMutations: () => ({ enter: { mutate: vi.fn(), isPending: false }, decide: { mutate: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProject: () => ({
    data: h.pm !== undefined ? { id: 'p1', name: 'Pipeline', project_manager_id: h.pm, pm: h.pmName ? { full_name: h.pmName } : null } : null,
  }),
}));
vi.mock('@/src/hooks/useDsrValidationRoute', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/hooks/useDsrValidationRoute')>();
  return {
    ...actual,
    useDsrValidationRoute: (reportId: string | null | undefined) => {
      h.routeIdCalls.push(reportId);
      return { data: h.route, isPending: false, isError: h.routeError, refetch: vi.fn() };
    },
  };
});
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: {
  listItemsPage: async (f: { search?: string; ids?: string[] }) => {
    const all = [{ id: 'si1', code: 'PIP-01', name: 'Steel pipe', description: '2 in galvanised', unit_id: 'u1' }, { id: 'si2', code: 'PIP-02', name: 'Steel pipe', description: '4 in black', unit_id: 'u1' }];
    const rows = all.filter((r) => (!f.ids || f.ids.includes(r.id)) && `${r.code} ${r.name} ${r.description}`.toLowerCase().includes((f.search ?? '').toLowerCase()));
    return { rows, total: rows.length };
  },
  listUnits: async () => [{ id: 'u1', code: 'm' }],
} }, dailySiteReport: {
  photoUrl: (path: string) => h.photoUrl(path), get: (id: string) => h.getReport(id), lineChanges: async () => h.lineChanges,
  list: async () => ({ rows: h.sameDay, hasMore: false }),
  searchContractItems: (input: { workOrderId: string; query: string; offset: number }) => h.searchItems(input),
  getContractItems: (workOrderId: string, ids: readonly string[]) => h.getItems(workOrderId, ids),
} } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1', built_in_role: h.builtInRoleKey } }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => (h.pageReads.add('names'), { data: h.names }) }));
vi.mock('@/src/hooks/useDailyReportValidateRoles', () => ({ useDailyReportValidateRoles: () => (h.pageReads.add('validateRoles'), { data: [] }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));

vi.mock('@/src/hooks/useLineColumns', () => ({ useLineColumns: () => ({ data: h.columnsFail ? undefined : h.columns, isError: h.columnsFail, refetch: h.refetchColumns }) }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: (name: string) => (h.pageReads.add(name), { data: h.qsRevenue }) }));
vi.mock('@/src/hooks/useDsrStockIssue', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useDsrStockIssue')>(),
  useDsrStockSettings: (_enabled?: boolean, strict?: boolean) => (h.settingsStrict.push(strict === true), { data: { enabled: h.stockOn, items: 'all' } }),
  useDsrStockPreviewFacts: (_input: unknown, enabled: boolean) => ({ isError: enabled && h.stockError, data: enabled ? h.stockFacts : undefined }),
}));

import SiteReportDetail from './SiteReportDetail';
import { siteReportFormFromDetail } from './siteReportForm';

const ITEMS: DsrContractItem[] = [
  { id: 'l1', boq_item_id: 'b1', item_code: 'W-1', description: 'Weld', unit: 'm', catalogue_item_id: 'cat1' },
  { id: 'l2', boq_item_id: 'b2', item_code: 'X-9', description: 'Unpriced', unit: 'ea', catalogue_item_id: null },
];

const make = (status: string, extra: Partial<DsrReportDetail['report']> = {}): DsrReportDetail => ({
  report: {
    id: 'r1', org_id: 'o1', project_id: 'p1', work_order_id: 'w1', work_date: '2026-03-10', status: status as DsrReportDetail['report']['status'], updated_at: '2026-03-10T10:00:00Z',
    version: 1, supersedes_id: null, superseded_at: null, correction_reason: null, author_id: 'eng', submitted_at: null, validated_by: null,
    validated_at: null, returned_reason: null, variant_id: null, start_time: '07:00:00', end_time: '17:30:00', total_minutes: 630,
    weather_id: null, weather_note: null, note: null, crew_id: null, person_id: null, area_id: null, ...extra,
  },
  get project() { return { id: 'p1', name: 'Pipeline', project_manager_id: h.pm, pm: h.pmName ? { full_name: h.pmName } : null }; },
  workOrder: { label: 'WO-1 · Pipe run', currency: 'USD', orderValue: 1000 },
  progress: [
    { id: 'pl1', position: 1, work_order_line_id: 'l1', sub_stage: null, quantity: 10, unit: 'm' },
    { id: 'pl2', position: 2, work_order_line_id: 'l2', sub_stage: null, quantity: 2, unit: 'ea' },
  ],
  idle: [], consumables: [],
  photos: [{ id: 'ph1', kind: 'paper_form', file_path: 'o1/r1/x/form.jpg', created_at: '2026-03-10T10:00:00Z' }],
  events: [
    { id: 'e1', action: 'created', actor_id: 'eng', reason: null, at: '2026-03-10T08:00:00Z' },
    { id: 'e2', action: 'returned', actor_id: 'fin', reason: 'Quantity looks too high', at: '2026-03-11T08:00:00Z' },
  ],
});

const renderPage = (lng: 'en' | 'id' = 'en') => render(
  <I18nextProvider i18n={makeI18n(lng)}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/site-reports/r1']}>
        <ToastProvider><Routes><Route path="/site-reports/:reportId" element={<SiteReportDetail />} /></Routes></ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>
  </I18nextProvider>,
);

const chooseReportAction = async (label: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'Report actions' }));
  await userEvent.click(screen.getByRole('menuitem', { name: label }));
};

beforeEach(() => {
  h.lineChanges = []; h.columns = []; h.columnsFail = false; h.refetchColumns.mockReset(); h.photoUrl.mockReset(); h.photoUrl.mockResolvedValue('https://files.example/form.jpg');
  h.observeDetailCache = false;
  h.detailPending = false; h.detailError = false; h.settingsStrict = []; h.pageReads.clear(); h.hoursReads = []; h.dayHoursReads = [];
  h.sameDay = []; h.revenuePending = false; h.revenueError = false; h.builtInRoleKey = null; h.supervisedWos = []; h.qsRevenue = true;
  h.userId = 'eng'; h.realRole = 'Engineer'; h.pm = 'pm'; h.pmName = 'Rina Wati'; h.noItems = false; h.equipment = []; h.peopleHours = '8';
  h.route = { routeKind: 'finance_admin', approvers: [] };
  h.steps = undefined;
  h.stages = {};
  h.stageReads = []; h.stepsError = false; h.stepsRefetch.mockClear(); h.stagesFail = false; h.stagesRefetch.mockClear();
  h.routeError = false;
  h.routeIdCalls = [];
  h.sectionReads = [];
  h.revenue = [{ line_id: 'pl1', rate: 5, rate_source: 'catalogue', amount: 50, frozen: false }, { line_id: 'pl2', rate: null, rate_source: null, amount: null, frozen: false }];
  Object.values(h.m).forEach((x) => x.mutateAsync.mockReset());
  h.getReport.mockReset();
  h.allItemsRead.mockClear();
  h.stockOn = false;
  h.stockFacts = null;
  h.stockError = false;
  h.searchItems.mockReset().mockImplementation(async ({ query }: { query: string }) => ({
    rows: h.noItems ? [] : ITEMS.filter((item) => `${item.item_code} ${item.description}`.toLowerCase().includes(query.toLowerCase())),
    hasMore: false,
  }));
  h.getItems.mockReset().mockImplementation(async (_workOrderId: string, ids: readonly string[]) =>
    ITEMS.filter(({ id }) => ids.includes(id)));
  window.localStorage.clear();
});

describe('site report record — walk fixes', () => {
  it('leads with the returned reason and puts draft save in the actions menu', async () => {
    h.detail = make('returned', { returned_reason: 'Please revise' });
    renderPage();
    // The reason sits directly under the header and above the lines, and the primary action says "Resubmit" (approved sr-returned).
    const reason = screen.getByTestId('dsr-returned');
    expect(screen.getByRole('heading', { level: 1 }).compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(reason.compareDocumentPosition(screen.getByTestId('dsr-progress')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(reason).toHaveTextContent('Please revise');
    expect(screen.getByRole('button', { name: 'Resubmit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Report actions' }));
    expect(screen.getByRole('menuitem', { name: 'Save draft' })).toBeInTheDocument();
  });

  it('skips section choices for an empty read-only report and keeps them for an empty editable draft', () => {
    h.detail = { ...make('validated'), progress: [] };
    const view = renderPage();
    expect(h.sectionReads.at(-1)).toBeUndefined();
    view.unmount();
    h.detail = { ...make('draft'), progress: [] };
    renderPage();
    expect(h.sectionReads.at(-1)).toBe('w1');
  });
  it('starts the day hours reads from the URL id while the report is still loading (#3757)', () => {
    h.detail = null;
    h.detailPending = true;
    renderPage();
    expect(h.hoursReads).toContain('r1');
    expect(h.dayHoursReads).toContain('r1');
  });
  it('starts the organisation settings together while the report is still loading, so they stay one read (#3019)', () => {
    h.detail = null;
    h.detailPending = true;
    renderPage();
    expect(h.settingsStrict).toEqual([true]);
    expect([...h.pageReads]).toEqual(expect.arrayContaining(['qsReportRevenue', 'validateRoles']));
  });
  it('starts the check step settings while the report is still loading, not after it', () => {
    h.detail = null;
    h.detailPending = true;
    renderPage();
    expect(h.pageReads).toContain('steps');
  });
  it('starts the name list while the report is still loading (#3019)', () => {
    h.detail = null;
    h.detailPending = true;
    renderPage();
    expect(h.pageReads).toContain('names');
  });
  it('reads the stock setting under one key whether or not the report has stock lines (#3757)', () => {
    h.detail = make('submitted');
    renderPage();
    expect(h.settingsStrict.length).toBeGreaterThan(0);
    expect(h.settingsStrict.every(Boolean)).toBe(true);
  });
  it('renders inside the record template with the parent in the top bar', () => {
    h.detail = make('draft');
    renderPage();
    const shell = screen.getByTestId('record-shell');
    expect(within(shell).getByTestId('dsr-status')).toBeInTheDocument();
    expect(within(shell).queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
  });
  it('JOB-DSR-EMPTY: sending an empty report says what is missing, in words, and no database text', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockResolvedValue('r1');
    h.m.submit.mutateAsync.mockRejectedValue(Object.assign(new Error('dsr_empty: progress,hours,photo'), { code: 'DS001' }));
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect((await screen.findAllByText(/Add at least one of: progress, start and end time, a photo\./)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/dsr_empty/)).toBeNull();
  });

  it('JOB-DSR-WITHDRAW: the author can take a sent report back; nobody else is offered it', async () => {
    h.detail = make('submitted');
    h.m.withdraw.mutateAsync.mockResolvedValue(undefined);
    const first = renderPage();
    await chooseReportAction('Withdraw');
    expect(h.m.withdraw.mutateAsync).toHaveBeenCalledWith('r1');
    first.unmount();
    h.userId = 'fin'; h.realRole = 'Finance';
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Report actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Withdraw' })).toBeNull();
  });

  it('JOB-DSR-WITHDRAW: a validated report cannot be withdrawn', () => {
    h.detail = make('validated');
    renderPage();
    expect(screen.queryByRole('button', { name: 'Report actions' })).toBeNull();
  });

  it('JOB-DSR-SCOPE: a work order with no items says so and names the project manager', async () => {
    h.detail = make('draft'); h.noItems = true;
    renderPage();
    expect(await screen.findByTestId('dsr-no-items')).toHaveTextContent('This work order has no items yet. Ask Rina Wati.');
  });

  it('finds a contract item outside the first page and saves its ID with the existing quantity and section', async () => {
    const detail = make('draft');
    detail.progress = [{ ...detail.progress[0]!, section_id: 'section-a' }];
    h.detail = detail;
    const target = { ...ITEMS[1]!, id: 'late-line', item_code: 'V-26', description: 'Late valve' };
    const firstPage = [ITEMS[1]!, ...Array.from({ length: 24 }, (_, i) => ({
      ...ITEMS[1]!, id: `line-${i}`, item_code: `X-${i + 10}`,
    }))];
    h.searchItems.mockImplementation(async ({ query }: { query: string }) =>
      query === 'Late valve' ? { rows: [target], hasMore: false } : { rows: firstPage, hasMore: true });
    h.m.save.mutateAsync.mockResolvedValue('r1');
    renderPage();
    const progress = within(screen.getByTestId('dsr-progress'));
    await userEvent.click(progress.getByRole('button', { name: 'Change' }));
    const picker = progress.getByRole('combobox', { name: 'Contract item' });
    const user = userEvent.setup();
    await user.click(picker);
    const popup = within(await screen.findByRole('dialog', { name: /^Contract item$/ }));
    const search = await popup.findByRole('combobox', { name: 'Search contract items' });
    await user.type(search, 'Late valve');
    const match = await popup.findByRole('option', { name: 'V-26 · Late valve' });
    expect(h.searchItems).toHaveBeenCalledWith({ workOrderId: 'w1', query: 'Late valve', offset: 0 });
    expect(h.allItemsRead).not.toHaveBeenCalled();
    expect(h.getItems).toHaveBeenCalledWith('w1', ['l1']);
    expect(picker).toHaveTextContent('W-1 · Weld');
    expect(popup.queryByRole('option', { name: 'W-1 · Weld' })).not.toBeInTheDocument();
    await user.click(match);
    expect(picker).toHaveTextContent('V-26 · Late valve');
    expect(progress.getByRole('textbox', { name: 'Quantity done (ea)' })).toHaveValue('10');
    expect(progress.getByLabelText('Section')).toHaveValue('section-a');
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      expectedRevision: detail.report.updated_at,
      progress: [expect.objectContaining({ workOrderLineId: 'late-line', quantity: '10', sectionId: 'section-a' })],
    }));
  });

  it('retries naming a saved item and keeps its quantity and draft note through the failed read', async () => {
    const detail = make('draft');
    h.detail = { ...detail, progress: [detail.progress[0]!] };
    h.searchItems.mockResolvedValue({ rows: ITEMS.slice(1), hasMore: false });
    h.getItems.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([ITEMS[0]]);
    renderPage();
    const progress = within(screen.getByTestId('dsr-progress'));
    await userEvent.click(progress.getByRole('button', { name: 'Change' }));
    const picker = progress.getByRole('combobox', { name: 'Contract item' });
    const failure = await screen.findByText('Saved contract items could not be loaded.', { selector: '[role="alert"]' }, { timeout: 10_000 });
    expect(picker).toHaveTextContent('Contract item unavailable');
    const note = screen.getByRole('textbox', { name: /^Note$/ });
    await userEvent.type(note, 'Checked on site');
    await userEvent.click(within(failure).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(picker).toHaveTextContent('W-1 · Weld'), { timeout: 10_000 });
    expect(h.getItems.mock.calls).toEqual([['w1', ['l1']], ['w1', ['l1']]]);
    expect(progress.getByRole('textbox', { name: 'Quantity done (m)' })).toHaveValue('10');
    expect(note).toHaveValue('Checked on site');
  });

  it('names a linked consumable item outside the first page and clears only the optional link', async () => {
    h.stockOn = true;
    const savedItem = { ...ITEMS[0]!, id: 'saved-line', item_code: 'S-18', description: 'Saved item' };
    h.detail = { ...make('draft'), consumables: [{
      id: 'c1', stock_item_id: 'si1', position: 1, quantity: 1, unit: 'm', work_order_line_id: savedItem.id,
    }] };
    h.getItems.mockResolvedValue([savedItem]);
    h.m.save.mutateAsync.mockResolvedValue('r1');
    renderPage();
    const picker = await screen.findByRole('combobox', { name: 'Used on contract item' });
    await waitFor(() => expect(picker).toHaveTextContent('S-18 · Saved item'));
    expect(h.getItems).toHaveBeenCalledWith('w1', ['saved-line']);
    await userEvent.click(within(picker.closest('li')!).getByRole('button', { name: 'Clear contract item' }));
    expect(picker).toHaveTextContent('Not named');
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      consumables: [{ stockItemId: 'si1', quantity: '1' }],
    }));
  });

  it('#3557 a consumable is found by its specification and unit, and the chosen item is the one stored', async () => {
    h.detail = { ...make('draft'), consumables: [{ id: 'c1', stock_item_id: 'si1', quantity: 1, work_order_line_id: null } as never] };
    renderPage();
    const user = userEvent.setup();
    const picker = await screen.findByRole('combobox', { name: /^Stock item$/ });
    await user.click(picker);
    const popup = within(await screen.findByRole('dialog', { name: /^Stock item$/ }));
    await user.type(await popup.findByRole('combobox', { name: /search/i }), 'black');
    const material = await popup.findByRole('option', { name: /4 in black/ }, { timeout: 10_000 });
    expect(popup.queryByRole('option', { name: /galvanised/ })).toBeNull();
    await user.click(material);
    expect(screen.getByRole('combobox', { name: /Stock item/ })).toHaveTextContent('Steel pipe');
    h.m.save.mutateAsync.mockResolvedValue('r1');
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).toHaveBeenCalled();
    expect(JSON.stringify(h.m.save.mutateAsync.mock.calls[0])).toContain('si2');
  });

  it('#3297 the history names who removed a paper-form photo, when, and which file', () => {
    h.detail = {
      ...make('submitted'),
      events: [{ id: 'e3', action: 'photo_removed', actor_id: 'eng', actor: { full_name: 'Budi Santoso' }, reason: 'form-2.jpg', at: '2026-03-11T09:00:00Z' }],
    };
    renderPage();
    const line = screen.getByText(/removed a paper form photo/);
    expect(line).toHaveTextContent('Budi Santoso');
    expect(line.parentElement).toHaveTextContent('form-2.jpg');
  });
});

describe('site report record', () => {
  it('AC-DSR-013 the field author can save and submit a draft, sees no Validate and no money', async () => {
    h.detail = make('draft');
    renderPage();
    expect(screen.getByRole('button', { name: 'Submit' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Report actions' }));
    expect(screen.getByRole('menuitem', { name: 'Save draft' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
    expect(screen.queryByTestId('dsr-total')).toBeNull();
    expect(screen.queryAllByTestId('dsr-line-amount')).toHaveLength(0);
  });

  it('AC-SD-009 the author is told at send that the validator needs a photo of the paper form, and not once it is there', () => {
    h.detail = { ...make('draft'), photos: [] };
    const { unmount } = renderPage();
    expect(screen.getByTestId('dsr-author-needs-photo')).toHaveTextContent('Add a photo of the paper form before you send');
    unmount();
    h.detail = make('draft');
    renderPage();
    expect(screen.queryByTestId('dsr-author-needs-photo')).toBeNull();
  });

  it('F1-2 sending without the paper-form photo is stopped: a sent report cannot take a photo, so nothing is sent and the author is told to add it', async () => {
    h.detail = { ...make('draft'), photos: [] };
    h.m.save.mutateAsync.mockResolvedValue('r1'); h.m.submit.mutateAsync.mockResolvedValue(undefined);
    h.m.submit.mutateAsync.mockClear();
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(h.m.submit.mutateAsync).not.toHaveBeenCalled();
    expect(await screen.findByText('Not sent: add a photo of the paper form first')).toBeInTheDocument();
  });

  it('F1-3 the stages of the item are a list; an item with no stages shows the field disabled and says there is no stage', async () => {
    h.detail = make('draft');
    h.stages = { l1: ['Welding 60%', 'Fitting'] };
    renderPage();
    // two progress lines: W-1 (catalogue item with two stages) offers the list, X-9 (priced by hand) shows the field disabled
    const changes = await screen.findAllByRole('button', { name: 'Change' });
    await userEvent.click(changes[0]);
    const stage = await screen.findByLabelText('Stage');
    expect(stage).toBeEnabled();
    expect(within(stage).getAllByRole('option').map((o) => o.textContent)).toEqual(['No stage chosen', 'Welding 60%', 'Fitting']);
    await userEvent.click(changes[1]);
    const none = await screen.findByLabelText('Stage');
    expect(none).toBeDisabled();
    expect(none).toHaveAttribute('placeholder', 'No stage');
  });

  it('F1-3 the stage list is read only when a line opens for editing', async () => {
    h.detail = make('draft');
    h.stages = { l1: ['Welding 60%', 'Fitting'] };
    renderPage();
    const changes = await screen.findAllByRole('button', { name: 'Change' });
    expect(h.stageReads.every((x) => x === false)).toBe(true);
    await userEvent.click(changes[0]);
    await screen.findByLabelText('Stage');
    expect(h.stageReads).toContain(true);
  });

  it('F1-3 when the stage list did not load, the form says so, keeps the stored stage and never says there is no stage', async () => {
    const base = make('draft');
    h.detail = { ...base, progress: base.progress.map((l, i) => (i === 0 ? { ...l, sub_stage: 'Weld' } : l)) };
    h.stagesFail = true;
    renderPage();
    await userEvent.click((await screen.findAllByRole('button', { name: 'Change' }))[0]);
    const stage = await screen.findByLabelText('Stage');
    expect(stage).toBeDisabled();
    expect(stage).toHaveValue('Weld');
    expect(stage).toHaveAttribute('placeholder', 'The stage list did not load');
    expect(screen.queryByPlaceholderText('No stage')).toBeNull();
    expect(screen.getByText(/The stages could not be read/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load the stages again' }));
    expect(h.stagesRefetch).toHaveBeenCalled();
  });

  it('F1-3 a catalogue item with no stages never offers a free stage name', async () => {
    h.detail = make('draft');
    renderPage();
    await userEvent.click((await screen.findAllByRole('button', { name: 'Change' }))[0]);
    const stage = await screen.findByLabelText('Stage');
    expect(stage).toBeDisabled();
  });

  it('AC-DSR-005 the author is never offered Validate, even as Admin', () => {
    h.detail = make('submitted'); h.realRole = 'Admin';
    renderPage();
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
  });

  it('AC-DSR-004 a validator sees the exact day total and "No rate" on the unpriced line', () => {
    h.detail = make('submitted'); h.userId = 'fin'; h.realRole = 'Finance';
    renderPage();
    expect(screen.getByRole('button', { name: 'Validate' })).toBeEnabled();
    expect(screen.getByTestId('dsr-total')).toHaveTextContent('50.00');
    const amounts = screen.getAllByTestId('dsr-line-amount');
    expect(amounts[0]).toHaveTextContent('50.00');
    expect(within(amounts[1]).getByText('No rate')).toBeInTheDocument();
  });

  it('a read-only report names its progress from saved IDs and keeps code, quantity, unit and amount', async () => {
    h.detail = make('submitted'); h.userId = 'fin'; h.realRole = 'Finance';
    renderPage();
    const table = within(screen.getByTestId('dsr-progress')).getByRole('table');
    const welded = (await within(table).findByText('Weld')).closest('tr')!;
    // No check ever touched the report: one quantity column, so an organisation without the step reads none of its words.
    for (const name of ['Work', 'Quantity done', 'Unit', 'Amount']) expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
    expect(within(table).queryByRole('columnheader', { name: /Reported|Checked/ })).toBeNull();
    expect(within(welded).getByRole('cell', { name: /^m$/ })).toBeInTheDocument();
    expect(within(welded).getByRole('cell', { name: '10' })).toBeInTheDocument();
    expect(h.getItems).toHaveBeenCalledWith('w1', ['l1', 'l2']);
    expect(h.searchItems).not.toHaveBeenCalled();
    expect(h.allItemsRead).not.toHaveBeenCalled();
  });

  const withFields = () => {
    const d = make('submitted');
    d.progress = [
      { id: 'pl1', position: 1, work_order_line_id: 'l1', sub_stage: null, quantity: 10, unit: 'm', sub_area: 'Bengkel B', scope_of_work: 'Pemasangan', remark: 'Hujan siang', extra: { c1: 6, c2: 'Butt', c9: 'gone' } },
      { id: 'pl2', position: 2, work_order_line_id: 'l2', sub_stage: null, quantity: 2, unit: 'ea' },
    ];
    h.detail = d; h.userId = 'fin'; h.realRole = 'Finance';
    h.columns = [
      { id: 'c1', label: 'Weld diameter (inch)', kind: 'number', options: null, sort_order: 1, archived_at: null },
      { id: 'c2', label: 'Joint type', kind: 'choice', options: ['Butt'], sort_order: 2, archived_at: '2026-03-01T00:00:00Z' },
      { id: 'c3', label: 'Heat number', kind: 'text', options: null, sort_order: 3, archived_at: null },
    ];
  };

  it('REQ-10 REQ-11 whoever reads the report sees the fields in one small line under the work name, and the note on its own line', async () => {
    withFields(); renderPage();
    const table = within(screen.getByTestId('dsr-progress')).getByRole('table');
    await within(table).findByRole('cell', { name: /^Weld/ });
    expect(screen.getByTestId('dsr-line-summary-0')).toHaveTextContent('Bengkel B · Pemasangan · Weld diameter 6 inch · Joint type Butt');
    expect(screen.getByTestId('dsr-line-note-0')).toHaveTextContent('Hujan siang');
    // no column of its own, so the amount, quantity and unit stay in view
    for (const name of ['Sub area', 'Scope of work', 'Line note', 'Weld diameter (inch)', 'Joint type']) expect(within(table).queryByRole('columnheader', { name })).toBeNull();
    for (const name of ['Work', 'Quantity done', 'Unit', 'Amount']) expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
    // a line without a value shows no summary line
    expect(screen.queryByTestId('dsr-line-summary-1')).toBeNull();
  });

  it('the stage and the section sit in the small line, not in the name', async () => {
    withFields();
    (h.detail as DsrReportDetail).progress[0] = { ...(h.detail as DsrReportDetail).progress[0], sub_stage: 'Welding 60%', section_id: 'section-a' };
    renderPage();
    const table = within(screen.getByTestId('dsr-progress')).getByRole('table');
    await within(table).findByRole('cell', { name: /^Weld/ });
    expect(screen.getByTestId('dsr-line-summary-0')).toHaveTextContent('Welding 60% · Front A · Bengkel B');
  });

  it('the same line reads in Indonesian with the organisation\'s own column names unchanged', async () => {
    withFields(); renderPage('id');
    const table = within(screen.getByTestId('dsr-progress')).getByRole('table');
    await within(table).findByRole('cell', { name: /^Weld/ });
    expect(screen.getByTestId('dsr-line-summary-0')).toHaveTextContent('Bengkel B · Pemasangan · Weld diameter 6 inch');
  });

  it('a read-only report shows work time and weather as plain facts, not inputs', () => {
    h.detail = make('submitted'); h.userId = 'fin'; h.realRole = 'Finance';
    renderPage();
    const facts = screen.getByTestId('dsr-time-weather');
    expect(facts).toHaveTextContent('07:00');
    expect(within(facts).queryAllByRole('textbox')).toHaveLength(0);
  });

  it('the reason Validate is off sits beside it', () => {
    h.detail = { ...make('submitted'), photos: [] }; h.userId = 'fin'; h.realRole = 'Finance';
    renderPage();
    expect(screen.getByRole('button', { name: 'Validate' })).toBeDisabled();
    expect(screen.getByTestId('dsr-validate-why')).toHaveTextContent('A photo of the paper form is needed to validate');
  });

  it('equipment hours read "1 day" and "2 days"', () => {
    h.detail = make('validated', { validated_by: 'fin', validated_at: '2026-03-11T09:00:00Z' });
    h.equipment = [{ id: 'e1', asset_name: 'Crane', quantity: 1, unit: 'days', kind: 'work', status: 'Approved' }, { id: 'e2', asset_name: 'Roller', quantity: 2, unit: 'days', kind: 'work', status: 'Approved' }];
    renderPage();
    const block = screen.getByTestId('dsr-equipment');
    expect(within(block).getByText('1 day')).toBeInTheDocument();
    expect(within(block).getByText('2 days')).toBeInTheDocument();
  });

  it('shows an incomplete check for an unreadable stock item instead of calling it untracked', () => {
    h.stockOn = true;
    h.userId = 'fin'; h.realRole = 'Finance';
    h.detail = {
      ...make('submitted'),
      consumables: [{ id: 'c1', position: 1, stock_item_id: 'si1', quantity: 5, unit: 'pc', work_order_line_id: null }],
    };
    h.stockFacts = {
      project: { status: 'Ongoing Project', archived_at: null },
      siteLocation: null, workOrderLines: [], items: [], onHand: [],
    };
    renderPage();
    expect(screen.getByText(/Stock could not be checked/)).toBeVisible();
    expect(screen.queryByTestId('dsr-stock-preview-line')).toBeNull();
  });

  it('warns the validator when stock checks fail without blocking independent validation', () => {
    h.stockOn = true;
    h.stockError = true;
    h.userId = 'fin'; h.realRole = 'Finance';
    h.detail = {
      ...make('submitted'),
      consumables: [{ id: 'c1', position: 1, stock_item_id: 'si1', quantity: 5, unit: 'pc', work_order_line_id: null }],
    };
    renderPage();
    expect(screen.getByText(/Stock could not be checked/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Validate' })).toBeEnabled();
    expect(screen.queryByTestId('dsr-stock-preview-ready')).toBeNull();
  });

  it('shows material lines that will not post a stock issue in the Stock panel before validation, without blocking Validate', () => {
    h.stockOn = true;
    h.userId = 'fin'; h.realRole = 'Finance';
    h.detail = {
      ...make('submitted'),
      progress: [],
      consumables: [{ id: 'c1', position: 1, stock_item_id: 'si1', quantity: 5, unit: 'pc', work_order_line_id: null }],
    };
    h.stockFacts = {
      project: { status: 'Ongoing Project', archived_at: null },
      siteLocation: { id: 'wh1', name: 'Site one', archivedAt: null },
      workOrderLines: [{ id: 'l1', boqItemId: 'b1' }, { id: 'l2', boqItemId: 'b2' }],
      items: [{ id: 'si1', code: 'ROD', name: 'Welding rod', consumable: true }],
      onHand: [{ itemId: 'si1', qtyOnHand: '10' }],
    };
    renderPage();
    const stock = screen.getByTestId('dsr-stock');
    expect(stock.textContent).toContain('no linked BOQ line (contract item)');
    expect(stock.textContent).toContain('Link this material to a contract item (BOQ line)');
    expect(stock.textContent).toContain('Report validation and stock deduction are separate');
    expect(screen.getByTestId('dsr-stock-preview-note').textContent).toContain('1 material line will not post a stock issue');
    expect(screen.getByTestId('dsr-stock-preview-note').textContent).toContain('You can still validate this report');
    expect(screen.getByRole('button', { name: 'Validate' })).toBeEnabled();
    expect(h.m.validate.mutateAsync).not.toHaveBeenCalled();
  });

  it('names a project that is not Ongoing as the prerequisite to fix before validation', () => {
    h.stockOn = true;
    h.userId = 'sup'; h.builtInRoleKey = 'site_supervisor';
    h.supervisedWos = ['w1'];
    h.detail = {
      ...make('submitted'),
      progress: [{ id: 'pl1', position: 1, work_order_line_id: 'l1', sub_stage: null, quantity: 10, unit: 'm' }],
      consumables: [{ id: 'c1', position: 1, stock_item_id: 'si1', quantity: 5, unit: 'pc', work_order_line_id: null }],
    };
    h.stockFacts = {
      project: { status: 'On Hold', archived_at: null },
      siteLocation: { id: 'wh1', name: 'Site one', archivedAt: null },
      workOrderLines: [{ id: 'l1', boqItemId: 'b1' }],
      items: [{ id: 'si1', code: 'ROD', name: 'Welding rod', consumable: true }],
      onHand: [{ itemId: 'si1', qtyOnHand: '10' }],
    };
    const { unmount } = renderPage();
    expect(screen.getByTestId('dsr-stock').textContent).toContain('the project is not Ongoing or is archived');
    expect(screen.getByTestId('dsr-stock').textContent).toContain('Set the project to Ongoing');
    expect(screen.getByRole('button', { name: 'Validate' })).toBeEnabled();
    unmount();
    h.supervisedWos = ['w2'];
    renderPage();
    expect(screen.queryByTestId('dsr-stock-preview-note')).toBeNull();
    expect(screen.queryByTestId('dsr-stock')).toBeNull();
  });

  it('does not show the pre-validation stock preview on a draft', () => {
    h.stockOn = true;
    h.detail = {
      ...make('draft'),
      consumables: [{ id: 'c1', position: 1, stock_item_id: 'si1', quantity: 5, unit: 'pc', work_order_line_id: null }],
    };
    h.stockFacts = {
      project: { status: 'Ongoing Project', archived_at: null },
      siteLocation: { id: 'wh1', name: 'Site one', archivedAt: null },
      workOrderLines: [{ id: 'l1', boqItemId: 'b1' }],
      items: [{ id: 'si1', code: 'ROD', name: 'Welding rod', consumable: true }],
      onHand: [{ itemId: 'si1', qtyOnHand: '10' }],
    };
    renderPage();
    expect(screen.queryByTestId('dsr-stock')).toBeNull();
  });

  it('AC-DSR-005 a validator validates through the RPC', async () => {
    h.detail = make('submitted'); h.userId = 'fin'; h.realRole = 'Finance';
    h.m.validate.mutateAsync.mockResolvedValue(undefined);
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Validate' }));
    expect(h.m.validate.mutateAsync).toHaveBeenCalledWith('r1');
  });

  it('S1 a site supervisor is offered Validate on a report of a work order it supervises, and not on another work order (2886)', async () => {
    h.detail = make('submitted'); h.userId = 'sup'; h.builtInRoleKey = 'site_supervisor';
    h.supervisedWos = ['w1'];
    const { unmount } = renderPage();
    expect(screen.getByRole('button', { name: 'Validate' })).toBeInTheDocument();
    unmount();
    h.supervisedWos = ['w2'];
    renderPage();
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
  });

  it('F2 the header names the foreman and the person who typed the report, and links to the other reports of the day', async () => {
    h.detail = { ...make('submitted'), report: { ...(make('submitted') as DsrReportDetail).report, foreman_person_id: 'fm1' } };
    h.userId = 'fin'; h.realRole = 'Finance';
    h.sameDay = [
      { id: 'r1', foreman_name: 'Budi Foreman', superseded_at: null },
      { id: 'r9', foreman_name: 'Sari Foreman', superseded_at: null, status: 'submitted' },
      { id: 'r8', foreman_name: null, superseded_at: null, status: 'draft' },
      // the correction of this report and the report this one replaces are versions of this report, not other reports
      { id: 'r2', foreman_name: 'Budi Foreman', superseded_at: null, supersedes_id: 'r1', status: 'validated' },
    ];
    renderPage();
    await waitFor(() => expect(screen.getByTestId('dsr-foreman')).toHaveTextContent('Foreman Budi Foreman'));
    expect(screen.getByTestId('dsr-typed-by')).toHaveTextContent('Typed by');
    const others = screen.getByTestId('dsr-other-reports');
    expect(within(others).getByRole('link', { name: 'Sari Foreman' })).toHaveAttribute('href', '/site-reports/r9');
    expect(within(others).getByRole('link', { name: 'No foreman' })).toHaveAttribute('href', '/site-reports/r8');
    expect(within(others).queryByRole('link', { name: 'Budi Foreman' })).toBeNull();
    expect(others).toHaveTextContent('Sari Foreman · Waiting to validate');
    expect(within(screen.getByTestId('record-header')).getByText("This report's revenue")).toBeInTheDocument();
  });

  it('F2 a correction lists no other reports when the only other row is the report it replaces', async () => {
    h.detail = { ...make('validated'), report: { ...(make('validated') as DsrReportDetail).report, id: 'r2', supersedes_id: 'r1', foreman_person_id: 'fm1' } };
    h.userId = 'fin'; h.realRole = 'Finance';
    h.sameDay = [{ id: 'r1', foreman_name: 'Budi Foreman', superseded_at: null, status: 'validated' }, { id: 'r2', foreman_name: 'Budi Foreman', superseded_at: null, supersedes_id: 'r1', status: 'validated' }];
    renderPage();
    await waitFor(() => expect(screen.getByTestId('dsr-foreman')).toHaveTextContent('Budi Foreman'));
    expect(screen.queryByTestId('dsr-other-reports')).toBeNull();
  });

  it('F2 a day with one report shows no other-reports line and no foreman line when none is named', () => {
    h.detail = make('submitted'); h.userId = 'fin'; h.realRole = 'Finance'; h.sameDay = [{ id: 'r1', foreman_name: null, superseded_at: null }];
    renderPage();
    expect(screen.queryByTestId('dsr-other-reports')).toBeNull();
    expect(screen.queryByTestId('dsr-foreman')).toBeNull();
  });

  it('INV-3 the named foreman who holds the validate right is offered no Validate and is told why', async () => {
    h.detail = { ...make('submitted'), foremanProfileId: 'fin' }; h.userId = 'fin'; h.realRole = 'Finance';
    renderPage();
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
    const menu = screen.queryByRole('button', { name: 'Report actions' });
    if (menu) await userEvent.click(menu);
    expect(screen.queryByRole('menuitem', { name: 'Return' })).toBeNull();
    expect(screen.getByTestId('dsr-foreman-why')).toHaveTextContent('You are the foreman named on this report, so another person validates or returns it.');
  });

  it('INV-3 another validator, and a report with no foreman, keep Validate and Return and show no foreman line', async () => {
    h.detail = { ...make('submitted'), foremanProfileId: null }; h.userId = 'fin'; h.realRole = 'Finance';
    const { unmount } = renderPage();
    expect(screen.getByRole('button', { name: 'Validate' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Report actions' }));
    expect(screen.getByRole('menuitem', { name: 'Return' })).toBeEnabled();
    expect(screen.queryByTestId('dsr-foreman-why')).toBeNull();
    unmount();
    h.detail = { ...make('submitted'), foremanProfileId: 'someone-else' };
    renderPage();
    expect(screen.getByRole('button', { name: 'Validate' })).toBeEnabled();
    expect(screen.queryByTestId('dsr-foreman-why')).toBeNull();
  });

  it('INV-3 the foreman line reads in Indonesian', () => {
    h.detail = { ...make('submitted'), foremanProfileId: 'fin' }; h.userId = 'fin'; h.realRole = 'Finance';
    renderPage('id');
    expect(screen.getByTestId('dsr-foreman-why')).toHaveTextContent('Anda adalah mandor yang tercantum pada laporan ini');
  });

  it('AC-DSR-008 a returned report shows its reason and lets the author edit and resubmit', async () => {
    h.detail = make('returned', { returned_reason: 'Quantity looks too high' });
    h.m.save.mutateAsync.mockResolvedValue('r1'); h.m.submit.mutateAsync.mockResolvedValue(undefined);
    renderPage();
    expect(screen.getByTestId('dsr-returned')).toHaveTextContent('Quantity looks too high');
    await userEvent.click(screen.getByRole('button', { name: 'Resubmit' }));
    expect(h.m.save.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', workOrderId: 'w1' }));
    expect(h.m.submit.mutateAsync).toHaveBeenCalledWith('r1');
  });

  it('a draft with an invalid quantity is not saved', async () => {
    h.detail = make('draft');
    renderPage();
    const qty = await quantityField();
    await userEvent.clear(qty);
    await userEvent.type(qty, '0');
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText('More than 0, up to 3 decimals')).toBeInTheDocument();
  });

  it('AC-DSR-011 equipment hours on the work order and date are shown from usage entries', () => {
    h.detail = make('validated', { validated_by: 'fin', validated_at: '2026-03-11T09:00:00Z' });
    h.equipment = [{ id: 'eq1', asset_name: 'Excavator 2', quantity: 6.5, unit: 'hours', kind: 'work', status: 'Approved' }];
    renderPage();
    const block = screen.getByTestId('dsr-equipment');
    expect(within(block).getByText('Excavator 2')).toBeInTheDocument();
    expect(within(block).getByText(/6.5/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull();
  });

  it('#2619 people hours show the figure the hours read returns for the whole crew', () => {
    h.detail = make('validated', { validated_by: 'fin', validated_at: '2026-03-11T09:00:00Z' });
    h.peopleHours = '42.5';
    renderPage();
    expect(within(screen.getByTestId('dsr-equipment')).getByText('42.5')).toBeInTheDocument();
  });

  it('a validated report offers Correct to a validator, not to its field author', () => {
    h.detail = make('validated', { validated_by: 'fin', validated_at: '2026-03-11T09:00:00Z' });
    renderPage();
    expect(screen.queryByRole('button', { name: 'Report actions' })).toBeNull();
  });

  describe('who-next waiting line (FR-WAIT-006; server route over dsr_may_validate)', () => {
    it('a named eligible PM is spoken with their own database role and Finance/Admin as true alternatives, EN and ID', () => {
      h.detail = make('submitted');
      h.route = { routeKind: 'project_manager', approvers: [{ id: 'pm', name: 'Rina Wati', role: 'Project Manager' }] };
      const first = renderPage('en');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Waiting for Rina Wati, Project Manager or Finance or Admin');
      expect(h.routeIdCalls).toContain('r1');
      first.unmount();

      renderPage('id');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Menunggu Rina Wati, Manajer proyek atau Keuangan atau Admin');
    });

    it('the server role fallback (no eligible PM: unassigned, inactive, light, or wrong-role) names no person, EN and ID', () => {
      h.detail = make('submitted');
      h.route = { routeKind: 'finance_admin', approvers: [] };
      const first = renderPage('en');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Waiting for Finance or Admin');
      expect(screen.getByTestId('dsr-waiting-for')).not.toHaveTextContent('Rina Wati');
      expect(screen.getByTestId('dsr-waiting-for')).not.toHaveTextContent('Project Manager');
      first.unmount();

      renderPage('id');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Menunggu Keuangan atau Admin');
    });

    it('a PM who authored the report is never named: the server says finance_admin and the page does not guess', () => {
      h.detail = make('submitted', { author_id: 'pm' });
      h.userId = 'pm';
      h.pm = 'pm';
      h.pmName = 'Rina Wati';
      h.route = { routeKind: 'finance_admin', approvers: [] };
      renderPage('en');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Waiting for Finance or Admin');
      expect(screen.getByTestId('dsr-waiting-for')).not.toHaveTextContent('Rina Wati');
    });

    it('a proven empty route says nobody active can validate, instead of inventing a project approver, EN and ID', () => {
      h.detail = make('submitted');
      h.route = { routeKind: 'nobody', approvers: [] };
      const first = renderPage('en');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Nobody active can validate this report right now.');
      expect(screen.getByTestId('dsr-waiting-for')).not.toHaveTextContent('Project Manager');
      first.unmount();

      renderPage('id');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Saat ini tidak ada anggota aktif yang dapat memvalidasi laporan ini.');
    });

    it('AC-DRVR-008 sole-Admin author with no PM and an assigned validator job role shows that job role instead of nobody, EN and ID', () => {
      h.detail = make('submitted', { author_id: 'adm' });
      h.userId = 'adm';
      h.realRole = 'Admin';
      h.pm = null;
      h.pmName = null;
      h.route = { routeKind: 'job_roles', approvers: [], validateRoles: ['site_supervisor'] };
      const first = renderPage('en');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Waiting for Site Supervisor');
      expect(screen.getByTestId('dsr-waiting-for')).not.toHaveTextContent('Nobody active can validate');
      first.unmount();

      renderPage('id');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Menunggu Pengawas Lapangan');
    });

    it('the non-leaking unavailable shape, and a still-loading read, show no waiting claim at all', () => {
      h.detail = make('submitted');
      h.route = { routeKind: 'unavailable', approvers: [] };
      const first = renderPage();
      expect(screen.queryByTestId('dsr-waiting-for')).toBeNull();
      first.unmount();

      h.route = null;
      renderPage();
      expect(screen.queryByTestId('dsr-waiting-for')).toBeNull();
    });

    it('a failed route read says it could not verify and offers a retry', () => {
      h.detail = make('submitted');
      h.route = null;
      h.routeError = true;
      renderPage('en');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent("Couldn't verify who can approve right now.");
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });

    it('keeps a known positive route through a failed background refresh, and never presents a stale nobody as fresh (fa943)', () => {
      h.detail = make('submitted');
      h.route = { routeKind: 'project_manager', approvers: [{ id: 'pm', name: 'Rina Wati', role: 'Project Manager' }] };
      h.routeError = true;
      const first = renderPage('en');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Waiting for Rina Wati, Project Manager or Finance or Admin');
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      first.unmount();

      h.route = { routeKind: 'nobody', approvers: [] };
      renderPage('en');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent("Couldn't verify who can approve right now.");
      expect(screen.getByTestId('dsr-waiting-for')).not.toHaveTextContent('Nobody active can validate');
    });

    it('keeps a known Finance/Admin route through a failed background refresh too, with the retry and no stale claim', () => {
      h.detail = make('submitted');
      h.route = { routeKind: 'finance_admin', approvers: [] };
      h.routeError = true;
      renderPage('en');
      expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Waiting for Finance or Admin');
      expect(screen.getByTestId('dsr-waiting-for')).not.toHaveTextContent('Nobody active can validate');
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });

    it('non-waiting states make no waiting claim and ask for no route (the read is bound to Submitted)', () => {
      for (const st of ['draft', 'validated', 'returned'] as const) {
        h.detail = make(st);
        h.routeIdCalls = [];
        const { unmount } = renderPage();
        expect(screen.getByTestId('dsr-waiting-for')).not.toHaveTextContent('Waiting for');
        expect(h.routeIdCalls.length).toBeGreaterThan(0);
        expect(h.routeIdCalls.every((id) => id === null)).toBe(true);
        unmount();
      }
    });
  });
});

it('JOB-PC6 the field recorder selects the section when recording progress', async () => {
  h.detail = make('draft');
  const user = userEvent.setup();
  renderPage();
  await user.click(screen.getAllByRole('button', { name: 'Change' })[0]);
  const sections = screen.getAllByLabelText('Section');
  await user.selectOptions(sections[0], 'section-a');
  expect(sections[0]).toHaveValue('section-a');
});


describe('QS report revenue scope', () => {
  it('AC-QSR-001 shows the validated day amount without the work-order total', () => {
    h.builtInRoleKey = 'quantity_surveyor';
    h.detail = make('validated');
    renderPage();
    expect(screen.getByTestId('dsr-total')).toHaveTextContent('50');
    expect(screen.queryByText('Validated to date')).toBeNull();
  });
  it('AC-QSR-001 hides the amount while the organisation setting is off', () => {
    h.builtInRoleKey = 'quantity_surveyor'; h.qsRevenue = false;
    h.detail = make('validated');
    renderPage();
    expect(screen.queryByTestId('dsr-total')).toBeNull();
  });
});

it.each(["pending", "error"])("does not assert day revenue while rates are %s", (state) => { h.detail = make("submitted"); h.userId = "fin"; h.realRole = "Finance"; h.revenuePending = state === "pending"; h.revenueError = state === "error"; renderPage(); expect(screen.queryByTestId("dsr-total")).toBeNull(); expect(screen.queryAllByTestId("dsr-line-amount")).toHaveLength(0); });


const withQuantity = (status: string, q: number, extra: Partial<DsrReportDetail['report']> = {}): DsrReportDetail => {
  const base = make(status, extra);
  return { ...base, progress: base.progress.map((p, i) => (i === 0 ? { ...p, quantity: q } : p)) };
};
/** The first line's quantity field. The lines show as summary rows, so the first one is opened when its fields are not on the screen. */
const quantityField = async (name: RegExp = /Quantity/) => {
  if (screen.queryAllByLabelText(name).length === 0) {
    const open = screen.queryAllByRole('button', { name: /^(Change|Ubah)$/ });
    if (open[0]) await userEvent.click(open[0]);
  }
  return screen.getAllByLabelText(name)[0];
};
const stale = () => Object.assign(new Error('DSR_STALE: the report changed since it was read'), { code: 'DS002' });


describe('#3952 line columns on the report form', () => {
  const WELD = { id: 'c1', label: 'Weld diameter (inch)', kind: 'number', options: null, sort_order: 1, archived_at: null };
  const open = async () => { await userEvent.click(screen.getAllByRole('button', { name: 'Change' })[0]); };

  it('M2 a number typed with a comma is sent as a number', async () => {
    h.detail = make('draft'); h.columns = [WELD];
    h.m.save.mutateAsync.mockResolvedValue('r1');
    renderPage();
    await open();
    await userEvent.type(screen.getByLabelText(/^Weld diameter/), '6,5');
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ progress: expect.arrayContaining([expect.objectContaining({ extra: { c1: 6.5 } })]) }));
  });

  it('M1 a value typed in a column archived meanwhile is dropped with one sentence, every other typed value stays, and the next save works', async () => {
    h.detail = make('draft'); h.columns = [WELD];
    h.m.save.mutateAsync.mockRejectedValueOnce(Object.assign(new Error('DSR_EXTRA_ARCHIVED: archived'), { code: '42501', details: JSON.stringify({ line: '1', column: 'Weld diameter (inch)' }) })).mockResolvedValue('r1');
    h.refetchColumns.mockImplementation(async () => { h.columns = [{ ...WELD, archived_at: '2026-03-10T00:00:00Z' }]; return { data: h.columns }; });
    renderPage();
    await open();
    await userEvent.type(screen.getByLabelText(/^Weld diameter/), '6');
    await userEvent.type(screen.getByLabelText('Line note'), 'Hujan');
    await chooseReportAction('Save draft');
    expect(await screen.findByTestId('dsr-save-failed')).toHaveTextContent('The column "Weld diameter (inch)" was archived while you were typing. Its value was not saved.');
    expect(h.refetchColumns).toHaveBeenCalled();
    expect(screen.getByLabelText('Line note')).toHaveValue('Hujan');
    expect(screen.queryByLabelText(/^Weld diameter/)).toBeNull();
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(2);
    const second = h.m.save.mutateAsync.mock.calls[1][0] as { progress: Record<string, unknown>[] };
    expect(second.progress[0]).toMatchObject({ remark: 'Hujan' });
    expect(second.progress[0]).not.toHaveProperty('extra', expect.objectContaining({ c1: expect.anything() }));
  });

  it('L2 a failed read of the columns says so and offers a retry, instead of hiding values silently', async () => {
    h.detail = make('draft'); h.columnsFail = true;
    renderPage();
    const note = await screen.findByTestId('dsr-columns-failed');
    await userEvent.click(within(note).getByRole('button', { name: 'Try again' }));
    expect(h.refetchColumns).toHaveBeenCalled();
  });
});

describe('#3570 interruption and failed saves on the report form', () => {
  const editQuantity = async (value: string) => {
    // The lines show as summary rows: the first one is opened for editing.
    if (screen.queryAllByLabelText(/Quantity/).length === 0) await userEvent.click(screen.getAllByRole('button', { name: 'Change' })[0]);
    const qty = screen.getAllByLabelText(/Quantity/)[0];
    await userEvent.clear(qty);
    await userEvent.type(qty, value);
  };

  it('a refused save focuses the first marked field and says what to correct', async () => {
    h.detail = make('draft');
    renderPage();
    await editQuantity('0');
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getAllByText('Check the marked fields').length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(screen.getAllByLabelText(/Quantity/)[0]);
  });

  it('a failed save keeps every typed value, says so, and a retry saves once the network is back', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue('r1');
    // The first read (after the lost reply) shows the write did not land; the read after the retry shows it did.
    h.getReport.mockResolvedValueOnce(make('draft')).mockResolvedValue(withQuantity('draft', 12, { updated_at: '2026-03-10T11:00:00Z' }));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    expect(await screen.findByTestId('dsr-save-failed')).toHaveTextContent('Not saved. Your changes are kept on this device.');
    expect(await quantityField()).toHaveValue('12');
    await userEvent.click(within(screen.getByTestId('dsr-save-failed')).getByRole('button', { name: 'Try again' }));
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('dsr-save-failed')).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it.each([
    ['en', { menu: 'Report actions', save: 'Save draft', quantity: /^Quantity done/ }, 'You are offline. Your changes are not on the server yet. They are kept on this device.'],
    ['id', { menu: 'Tindakan laporan', save: 'Simpan draf', quantity: /^Jumlah dikerjakan/ }, 'Anda sedang offline. Perubahan Anda belum ada di server. Perubahan itu tetap ada di perangkat ini.'],
  ] as const)('#3590 Save draft while offline says so at once, before any reply, and the notice goes when the device is online (%s)', async (lng, label, words) => {
    h.detail = make('draft');
    // Offline, the save waits for the connection: no reply and no failure arrives.
    let land!: (id: string) => void;
    h.m.save.mutateAsync.mockReturnValue(new Promise<string>((resolve) => { land = resolve; }));
    h.getReport.mockResolvedValue(withQuantity('draft', 12, { updated_at: '2026-03-10T11:00:00Z' }));
    const onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      renderPage(lng);
      const qty = await quantityField(label.quantity);
      await userEvent.clear(qty);
      await userEvent.type(qty, '12');
      expect(screen.queryByTestId('dsr-offline')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: label.menu }));
      await userEvent.click(await screen.findByRole('menuitem', { name: label.save }));
      expect(within(screen.getByTestId('dsr-draft-notice')).getByRole('status').textContent).toBe(words);
      expect(window.localStorage.getItem(KEY)).toContain('"quantity":"12"');
      onLine.mockReturnValue(true);
      act(() => { window.dispatchEvent(new Event('online')); land('r1'); });
      await waitFor(() => expect(window.localStorage.getItem(KEY)).toBeNull());
      expect(screen.queryByTestId('dsr-offline')).toBeNull();
      expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
    } finally { onLine.mockRestore(); }
  });

  it('closing and reopening the report restores the unsaved text, and photos stay on the server record', async () => {
    h.detail = make('draft');
    const first = renderPage();
    await editQuantity('13');
    first.unmount();
    renderPage();
    expect(await quantityField()).toHaveValue('13');
    expect(screen.getByTestId('dsr-restored')).toHaveTextContent('restored on this device');
    expect(screen.queryByTestId('dsr-author-needs-photo')).toBeNull();
  });

  it('says so when the report changed under a restored copy', async () => {
    h.detail = make('draft');
    const first = renderPage();
    await editQuantity('13');
    first.unmount();
    h.detail = { ...make('draft'), progress: [{ id: 'pl1', position: 1, work_order_line_id: 'l1', sub_stage: null, quantity: 99, unit: 'm' }] };
    renderPage();
    expect(screen.getByTestId('dsr-restored')).toHaveTextContent('changed since you started');
  });

  it('submits a restored draft whose save already reached the server using the new revision', async () => {
    h.detail = make('draft');
    const first = renderPage();
    await editQuantity('12');
    first.unmount();

    const savedRevision = '2026-03-10T11:00:00Z';
    h.detail = withQuantity('draft', 12, { updated_at: savedRevision });
    h.m.save.mutateAsync.mockImplementation(async (input) => {
      if (input.expectedRevision !== savedRevision) throw stale();
      return 'r1';
    });
    h.getReport.mockResolvedValue(withQuantity('draft', 12, { updated_at: '2026-03-10T12:00:00Z' }));
    h.m.submit.mutateAsync.mockResolvedValue('r1');

    renderPage();
    expect(await quantityField()).toHaveValue('12');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    await waitFor(() => expect(h.m.submit.mutateAsync).toHaveBeenCalledWith('r1'));
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
    expect(h.m.save.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: savedRevision }));
    expect(screen.queryByTestId('dsr-conflict')).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it('a deliberate discard clears this report copy only', async () => {
    h.detail = make('draft');
    window.localStorage.setItem('pmo:dsr:v1:draft:o1:eng:other-report', 'keep');
    renderPage();
    await editQuantity('14');
    await userEvent.click(screen.getByRole('button', { name: 'Report actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Discard changes' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }));
    expect(await quantityField()).toHaveValue('10');
    expect(window.localStorage.getItem('pmo:dsr:v1:draft:o1:eng:r1')).toBeNull();
    expect(window.localStorage.getItem('pmo:dsr:v1:draft:o1:eng:other-report')).toBe('keep');
  });

  it('a lost reply to Submit: the retry finds the report already sent and reports success, not a failure', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockResolvedValueOnce('r1').mockRejectedValue(Object.assign(new Error('only a draft or returned report can be edited'), { code: '42501' }));
    h.m.submit.mutateAsync.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    h.getReport.mockResolvedValue({ ...make('submitted') });
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    // The first try saved, the reply to the send was lost, the server shows the report sent.
    expect((await screen.findAllByText('Sent for validation')).length).toBeGreaterThan(0);
    expect(h.m.submit.mutateAsync).toHaveBeenCalledTimes(1);
    // A second tap: the save is refused because the report is no longer a draft, the read shows it sent, and nothing is sent again.
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await screen.findAllByText('Sent for validation');
    expect(screen.queryByTestId('dsr-save-failed')).toBeNull();
  });

  it('a real submit failure (the report is still a draft) is shown and keeps the form', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockResolvedValue('r1');
    h.m.submit.mutateAsync.mockRejectedValue(new TypeError('Failed to fetch'));
    // In the app, reading the saved draft also updates the query observed by the page.
    h.observeDetailCache = true;
    h.getReport.mockResolvedValue(withQuantity('draft', 15, { updated_at: '2026-03-10T11:00:00Z' }));
    const { container } = renderPage();
    await editQuantity('15');
    // The live regions belong to this render. Sonner can replay notices from earlier renders.
    const announcements = within(container);
    const polite = container.querySelector('[role="status"][aria-live="polite"]')!;
    const draftAnnouncements: string[] = [];
    // The draft notice can expire while the separate submit refusal is still being announced.
    const observer = new MutationObserver(() => draftAnnouncements.push(polite.textContent ?? ''));
    observer.observe(polite, { childList: true, characterData: true, subtree: true });
    try {
      await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
      expect(await announcements.findByText(/Request timed out.*confirm whether it saved/i, {
        selector: '[role="alert"][aria-live="assertive"]',
      })).toBeInTheDocument();
      expect(draftAnnouncements).toEqual(expect.arrayContaining([expect.stringMatching(/^Draft saved\b/)]));
    } finally {
      observer.disconnect();
    }
    expect(h.m.submit.mutateAsync).toHaveBeenCalledTimes(1);
    expect(h.m.submit.mutateAsync).toHaveBeenCalledWith('r1');
    expect(h.getReport).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('dsr-status')).toHaveAttribute('data-status', 'draft');
    await quantityField();
    await waitFor(() => expect(screen.getAllByLabelText(/Quantity/)[0]).toHaveValue('15'));
  });

  it('#3904 a report already on the screen stays there when a later read of it fails, and the error page is only for a report never read', async () => {
    h.detail = make('draft');
    h.detailError = true;
    const first = renderPage();
    expect(await quantityField()).toHaveValue('10');
    expect(screen.queryByText('This report could not be loaded.')).toBeNull();
    first.unmount();
    h.detail = undefined;
    renderPage();
    expect(screen.getByText('This report could not be loaded.')).toBeInTheDocument();
  });

  /** The save before the send lands and is read back. The reply of the send is lost, and so is the read after it. */
  const loseTheSend = (reply: Error = new TypeError('Failed to fetch')) => {
    h.detail = make('draft');
    h.observeDetailCache = true;
    h.m.save.mutateAsync.mockResolvedValue('r1');
    h.m.submit.mutateAsync.mockRejectedValueOnce(reply).mockResolvedValue('r1');
    h.getReport.mockResolvedValueOnce(make('draft')).mockRejectedValue(new TypeError('Failed to fetch'));
  };

  it.each([
    ['en', 'Submit', 'The send is not confirmed yet. The report may already be sent. This page checks again when the connection is back.'],
    ['id', 'Kirim', 'Pengiriman belum dipastikan. Laporan mungkin sudah terkirim. Halaman ini memeriksa lagi saat koneksi kembali.'],
  ] as const)('#3904 a send whose reply and check are both lost keeps the report with a notice, and the page reads it again when the connection is back (%s)', async (lng, submit, words) => {
    loseTheSend();
    renderPage(lng);
    await userEvent.click(screen.getByRole('button', { name: submit }));
    const notice = await screen.findByTestId('dsr-send-unconfirmed');
    expect(notice).toHaveTextContent(words);
    expect(notice).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('dsr-draft-notice')).toContainElement(notice);
    expect(screen.getByTestId('dsr-progress')).toBeInTheDocument();

    h.getReport.mockResolvedValue(make('submitted'));
    act(() => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(screen.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted'));
    expect(screen.queryByTestId('dsr-send-unconfirmed')).toBeNull();
    expect(h.m.submit.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('#3904 Submit while the send is not confirmed reads the report first, and writes nothing until that read answers', async () => {
    loseTheSend();
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await screen.findByTestId('dsr-send-unconfirmed');
    const reads = h.getReport.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(h.getReport.mock.calls.length).toBeGreaterThan(reads));
    expect(screen.getByTestId('dsr-send-unconfirmed')).toBeInTheDocument();
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
    expect(h.m.submit.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('#3904 when the check shows the report was never sent, the page says so and the person can send it', async () => {
    loseTheSend();
    const { container } = renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await screen.findByTestId('dsr-send-unconfirmed');
    h.getReport.mockResolvedValue(make('draft'));
    act(() => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(screen.queryByTestId('dsr-send-unconfirmed')).toBeNull());
    expect(await within(container).findByText(/Not sent.*Submit it again/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(h.m.submit.mutateAsync).toHaveBeenCalledTimes(2));
  });

  it('#3904 text typed while the send is not confirmed is never shown as part of the sent report, and stays on the device', async () => {
    loseTheSend();
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await screen.findByTestId('dsr-send-unconfirmed');
    await editQuantity('77');
    h.getReport.mockResolvedValue(make('submitted'));
    act(() => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(screen.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted'));
    expect(screen.getByTestId('dsr-progress')).toHaveTextContent('10');
    expect(screen.getByTestId('dsr-progress')).not.toHaveTextContent('77');
    expect(window.localStorage.getItem(KEY)).toContain('"quantity":"77"');
  });

  it('#3904 a send the server refused is a refusal, not an unconfirmed send, even when the read after it fails', async () => {
    loseTheSend(Object.assign(new Error('only the author can send'), { code: '42501' }));
    const { container } = renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await within(container).findByText(/have permission to do that/, { selector: '[aria-live="assertive"]' })).toBeInTheDocument();
    expect(screen.queryByTestId('dsr-send-unconfirmed')).toBeNull();
  });

  it.each(['DSR_STALE: the report changed since it was read', 'reworded'])('a save refused as stale keeps the draft, shows the compare choices, and "Keep mine" saves from the newer revision (%s)', async (message) => {
    h.detail = make('draft');
    window.localStorage.setItem('pmo:dsr:v1:draft:o1:eng:other-report', 'keep');
    h.m.save.mutateAsync.mockRejectedValueOnce(Object.assign(new Error(message), { code: 'DS002' })).mockResolvedValue('r1');
    h.getReport.mockResolvedValue(withQuantity('draft', 99, { updated_at: '2026-03-10T11:00:00Z' }));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    const box = await screen.findByTestId('dsr-conflict');
    expect(box).toHaveTextContent('Different in the saved version: progress');
    expect(await quantityField()).toHaveValue('12');
    expect(window.localStorage.getItem('pmo:dsr:v1:draft:o1:eng:r1')).not.toBeNull();
    expect(window.localStorage.getItem('pmo:dsr:v1:draft:o1:eng:other-report')).toBe('keep');
    expect(h.m.save.mutateAsync.mock.calls[0][0]).toMatchObject({ expectedRevision: '2026-03-10T10:00:00Z' });
    h.getReport.mockResolvedValue(withQuantity('draft', 12, { updated_at: '2026-03-10T12:00:00Z' }));
    await userEvent.click(within(box).getByTestId('dsr-conflict-keep'));
    expect(screen.queryByTestId('dsr-conflict')).toBeNull();
    await chooseReportAction('Save draft');
    await waitFor(() => expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(2));
    expect(h.m.save.mutateAsync.mock.calls[1][0]).toMatchObject({ expectedRevision: '2026-03-10T11:00:00Z' });
  });

  it('"Use the saved version" is a deliberate discard of this report\'s draft only', async () => {
    h.detail = make('draft');
    window.localStorage.setItem('pmo:dsr:v1:draft:o1:eng:other-report', 'keep');
    h.m.save.mutateAsync.mockRejectedValueOnce(stale());
    h.getReport.mockResolvedValue(withQuantity('draft', 99, { updated_at: '2026-03-10T11:00:00Z' }));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    await userEvent.click(await screen.findByTestId('dsr-conflict-theirs'));
    expect(window.localStorage.getItem('pmo:dsr:v1:draft:o1:eng:r1')).toBeNull();
    expect(window.localStorage.getItem('pmo:dsr:v1:draft:o1:eng:other-report')).toBe('keep');
  });

  it('a lost reply whose write landed is confirmed by the report\'s contents, and only then is the draft cleared', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    h.getReport.mockResolvedValue(withQuantity('draft', 12, { updated_at: '2026-03-10T11:00:00Z' }));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    await waitFor(() => expect(window.localStorage.getItem('pmo:dsr:v1:draft:o1:eng:r1')).toBeNull());
    expect(screen.queryByTestId('dsr-save-failed')).toBeNull();
    expect(screen.queryByTestId('dsr-conflict')).toBeNull();
  });

  it('a lost reply when a second client sent different contents is not called saved: the draft stays', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    h.getReport.mockResolvedValue(withQuantity('submitted', 99, { updated_at: '2026-03-10T11:00:00Z' }));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    expect(await screen.findByTestId('dsr-save-failed')).toBeInTheDocument();
    expect(window.localStorage.getItem('pmo:dsr:v1:draft:o1:eng:r1')).not.toBeNull();
  });

  it('a lost reply to Submit with different contents on the server is not success', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockResolvedValue('r1');
    h.m.submit.mutateAsync.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    h.getReport.mockResolvedValue(withQuantity('submitted', 99));
    renderPage();
    await editQuantity('12');
    const before = screen.queryAllByText('Sent for validation').length;
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(h.m.submit.mutateAsync).toHaveBeenCalled());
    expect(screen.queryAllByText('Sent for validation')).toHaveLength(before);
  });

  it('a slow double activation of Save makes one write', async () => {
    h.detail = make('draft');
    let release: (v: string) => void = () => undefined;
    h.m.save.mutateAsync.mockImplementation(() => new Promise<string>((res) => { release = res; }));
    h.getReport.mockResolvedValue(withQuantity('draft', 12, { updated_at: '2026-03-10T11:00:00Z' }));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
    release('r1');
    await waitFor(() => expect(window.localStorage.getItem('pmo:dsr:v1:draft:o1:eng:r1')).toBeNull());
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
  });

  const KEY = 'pmo:dsr:v1:draft:o1:eng:r1';

  it('a save whose acknowledgement is followed by a failed read keeps the draft, and no second write is made until the report is read again', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockResolvedValue('r1');
    h.getReport.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    expect(await screen.findByTestId('dsr-save-failed')).toHaveTextContent('could not check the report');
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
    // The read still fails: the next Save makes no write at all.
    await chooseReportAction('Save draft');
    await waitFor(() => expect(h.getReport.mock.calls.length).toBeGreaterThan(1));
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
    // The read works and shows exactly what was sent: confirmed saved, draft cleared, still one write.
    h.getReport.mockReset();
    h.getReport.mockResolvedValue(withQuantity('draft', 12, { updated_at: '2026-03-10T11:00:00Z' }));
    await chooseReportAction('Save draft');
    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBeNull());
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('after a failed read, a report with different later contents is a conflict, not a save: the draft stays and nothing is written', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockResolvedValue('r1');
    h.getReport.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    await screen.findByTestId('dsr-save-failed');
    h.getReport.mockResolvedValue(withQuantity('draft', 99, { updated_at: '2026-03-10T11:00:00Z' }));
    await chooseReportAction('Save draft');
    expect(await screen.findByTestId('dsr-conflict')).toHaveTextContent('progress');
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
    expect(await quantityField()).toHaveValue('12');
    // Keeping mine writes once, from the revision just read.
    await userEvent.click(screen.getByTestId('dsr-conflict-keep'));
    h.getReport.mockResolvedValue(withQuantity('draft', 12, { updated_at: '2026-03-10T12:00:00Z' }));
    await chooseReportAction('Save draft');
    await waitFor(() => expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(2));
    expect(h.m.save.mutateAsync.mock.calls[1][0]).toMatchObject({ expectedRevision: '2026-03-10T11:00:00Z' });
  });

  it('a report with no revision is never written: the screen reads first', async () => {
    h.detail = make('draft', { updated_at: undefined } as never);
    h.m.save.mutateAsync.mockResolvedValue('r1');
    h.getReport.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    expect(await screen.findByTestId('dsr-save-failed')).toBeInTheDocument();
    expect(h.m.save.mutateAsync).not.toHaveBeenCalled();
  });

  it('a restored draft that was saved with no revision is not written until the report is read', async () => {
    const detail = make('draft');
    h.detail = detail;
    window.localStorage.setItem(KEY, JSON.stringify({ form: { ...siteReportFormFromDetail(detail), note: 'typed' }, baseSig: JSON.stringify(siteReportFormFromDetail(detail)), baseRevision: null, savedAt: Date.now() }));
    h.m.save.mutateAsync.mockResolvedValue('r1');
    h.getReport.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    await chooseReportAction('Save draft');
    expect(await screen.findByTestId('dsr-save-failed')).toBeInTheDocument();
    expect(h.m.save.mutateAsync).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
  });

  it('two clients: a second client saved different contents, then this reply is lost: the draft stays and the compare choices show', async () => {
    h.detail = make('draft');
    h.m.save.mutateAsync.mockRejectedValueOnce(stale());
    h.getReport.mockResolvedValue(withQuantity('draft', 77, { updated_at: '2026-03-10T11:30:00Z' }));
    renderPage();
    await editQuantity('12');
    await chooseReportAction('Save draft');
    expect(await screen.findByTestId('dsr-conflict')).toBeInTheDocument();
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
    expect(h.m.save.mutateAsync).toHaveBeenCalledTimes(1);
  });
});

describe('SiteReportDetail record header', () => {
  const holder = () => within(screen.getByTestId('record-header')).getByTestId('dsr-waiting-for');

  it('names the author when the org name list has them', () => {
    h.names = [{ id: 'eng', full_name: 'Ayu Lestari' }];
    h.detail = make('draft');
    renderPage();
    expect(holder()).toHaveTextContent('Held by Ayu Lestari (author). Next: send the report.');
    h.names = undefined;
  });

  it('holds a draft with its author and says the next step', () => {
    h.detail = make('draft');
    renderPage();
    expect(holder()).toHaveTextContent('Held by the author. Next: send the report.');
  });

  it('holds a returned report with its author and says to fix and resend it', () => {
    h.detail = make('returned', { returned_reason: 'Wrong date' });
    renderPage();
    expect(holder()).toHaveTextContent('Held by the author. Next: fix the report and send it again.');
  });

  it('keeps the waiting route wording on a submitted report inside the held line', () => {
    h.detail = make('submitted');
    h.route = { routeKind: 'finance_admin', approvers: [] };
    renderPage();
    expect(holder()).toHaveTextContent('Waiting for Finance or Admin. Next: validate the report.');
  });

  it('says nobody holds a validated report', () => {
    h.detail = make('validated');
    renderPage();
    expect(holder()).toHaveTextContent('Held by no one. No next step.');
  });

  it('shows the project and date as key facts of the header', () => {
    h.detail = make('draft');
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Project')).toBeVisible();
    expect(within(header).getByRole('link', { name: 'Pipeline' })).toHaveAttribute('href', '/projects/p1');
  });

  it('keeps day revenue as loading or failed in its place, never as a number', () => {
    h.detail = make('submitted'); h.userId = 'fin'; h.realRole = 'Finance'; h.revenuePending = true;
    const first = renderPage();
    const fact = within(screen.getByTestId('record-header')).getByText("This report's revenue").parentElement!;
    expect(within(fact).getByRole('status')).toHaveTextContent('Loading');
    first.unmount();
    h.revenuePending = false; h.revenueError = true;
    renderPage();
    const failed = within(screen.getByTestId('record-header')).getByText("This report's revenue").parentElement!;
    expect(within(failed).getByText('Could not load')).toBeVisible();
  });

  it('names the hidden day revenue once, with the fix, for a role that cannot see it', () => {
    h.detail = make('draft');
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByTestId('dsr-revenue-hidden')).toHaveTextContent('Revenue is not shown for your role.');
    expect(within(screen.getByTestId('record-header')).queryByTestId('record-header-hidden-line')).toBeNull();
  });

  it('draws no hidden-figure line for a role that sees the revenue', () => {
    h.detail = make('submitted'); h.userId = 'fin'; h.realRole = 'Finance';
    renderPage();
    expect(within(screen.getByTestId('record-header')).queryByTestId('record-header-hidden-line')).toBeNull();
  });
});


describe('second story of the daily sales epic, part (a): lines', () => {
  const sentLine = { id: 'pl1', position: 1, work_order_line_id: 'l1', sub_stage: null, quantity: 10, unit: 'm', reported_quantity: 12, reported_unit: 'm', reported_at: '2026-03-10T08:00:00Z', origin: 'author' as const, removed: false };

  it('REQ-17 a returned report shows what was reported, what stands now and who changed the line last', async () => {
    const detail = make('returned');
    h.detail = { ...detail, progress: [sentLine, detail.progress[1]!] };
    h.lineChanges = [{ id: 'c1', line_id: 'pl1', field: 'quantity', party: 'author', round: 1, old_value: 12, new_value: 10, changed_by: 'eng', changed_at: '2026-03-10T09:00:00Z' }];
    renderPage();
    expect(await screen.findByTestId('dsr-line-label-0')).toHaveTextContent('Changed by author');
    expect(screen.getByTestId('dsr-line-reported-0')).toHaveTextContent('12');
  });

  it('REQ-07 a draft with an activity line saves it with its words, its id and no quantity', async () => {
    const detail = make('draft');
    h.detail = { ...detail, progress: [detail.progress[0]!, { id: 'pl9', position: 2, work_order_line_id: null, sub_stage: null, quantity: null, unit: null, description: 'Help unload material' }] };
    h.m.save.mutateAsync.mockResolvedValue('r1');
    renderPage();
    expect(await screen.findByText('“Help unload material”')).toBeInTheDocument();
    expect(screen.getByText('No quantity')).toBeInTheDocument();
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      progress: [expect.objectContaining({ id: 'pl1', workOrderLineId: 'l1' }), { id: 'pl9', subStage: null, description: 'Help unload material' }],
    }));
  });

  it('a line with no contract item and no description is named before the save', async () => {
    h.detail = make('draft');
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Write work without an item' }));
    await chooseReportAction('Save draft');
    expect(h.m.save.mutateAsync).not.toHaveBeenCalled();
    expect(await screen.findByText('Say what the work is')).toBeInTheDocument();
  });

  it('the paper form shows beside the lines while the report is being written, and a missing photo is said', async () => {
    h.detail = make('draft');
    renderPage();
    expect(await screen.findByAltText('Photo of the paper form')).toHaveAttribute('src', 'https://files.example/form.jpg');
    expect(h.photoUrl).toHaveBeenCalledWith('o1/r1/x/form.jpg');
  });

  it('with no paper-form photo the panel says one is needed before the report is sent', async () => {
    h.detail = { ...make('draft'), photos: [] };
    renderPage();
    expect(await screen.findByTestId('dsr-paper-form-empty')).toHaveTextContent('A photo is needed before the report is sent');
    expect(h.photoUrl).not.toHaveBeenCalled();
  });

  it('the paper form stays beside the lines in every state, because all three people compare against it', async () => {
    h.detail = make('validated');
    renderPage();
    expect(await screen.findByTestId('dsr-paper-form')).toBeInTheDocument();
    expect(await screen.findByAltText('Photo of the paper form')).toBeInTheDocument();
  });

  it('a read-only report with no paper form photo shows no empty panel', () => {
    h.detail = { ...make('validated'), photos: [] };
    renderPage();
    expect(screen.queryByTestId('dsr-paper-form')).toBeNull();
  });
});

/** Story 3951: the screens of the check step (pictures sr-check, sr-validate, sr-phone, sr-returned). */
describe('the check step on the site report', () => {
  const ON = { checkStep: true, enterRoles: [], checkRoles: [], validateRoles: [], checkerSeesRevenue: false, builtInRolesEnabled: false };
  const reportedLine = (id: string, extra: Record<string, unknown>) => ({ position: 1, sub_stage: null, reported_at: '2026-03-10T09:00:00Z', origin: 'author', ...extra, id }) as unknown as DsrReportDetail['progress'][number];
  const checkable = (status = 'waiting_check', extra: Partial<DsrReportDetail['report']> = {}): DsrReportDetail => ({
    ...make(status, { author_id: 'wati', entered_by_ids: ['wati'], checked_by_ids: [], ...extra }),
    progress: [
      reportedLine('pl1', { position: 1, work_order_line_id: 'l1', quantity: 36, unit: 'm', reported_quantity: 36, reported_unit: 'm' }),
      reportedLine('pl2', { position: 2, work_order_line_id: 'l2', quantity: 12, unit: 'ea', reported_quantity: 12, reported_unit: 'ea' }),
    ],
    events: [{ id: 'e1', action: 'submitted', actor_id: 'wati', reason: null, at: '2026-03-10T16:30:00Z' }],
  });
  /** The report as the server holds it after the checker's save: the quantities the save wrote, the lines it added, the revision it answered. */
  const stored = (quantities: Record<string, number>, rev: string, extraLines: DsrReportDetail['progress'] = [], status = 'waiting_check', extra: Partial<DsrReportDetail['report']> = {}): DsrReportDetail => {
    const base = checkable(status, extra);
    return { ...base, report: { ...base.report, updated_at: rev }, progress: [...base.progress.map((l) => (quantities[l.id] !== undefined ? { ...l, quantity: quantities[l.id] } : l)), ...extraLines] };
  };
  const asChecker = () => { h.userId = 'sari'; h.realRole = 'Engineer'; h.steps = ON; h.names = [{ id: 'sari', full_name: 'Sari Wulandari' }, { id: 'wati', full_name: 'Wati Suryani' }]; };
  const quantity = (name: string) => screen.findByRole('textbox', { name: `Checked quantity, ${name}` });

  it('UJ-2 the checker corrects 36 m to 34 m, gives one reason, and marks the report with the revision the save answered', async () => {
    asChecker(); h.detail = checkable();
    h.m.saveCheck.mutateAsync.mockResolvedValue('2026-03-10T11:00:00.5Z'); h.m.markChecked.mutateAsync.mockResolvedValue(undefined);
    h.getReport.mockResolvedValue(stored({ pl1: 34 }, '2026-03-10T11:00:00.5Z'));
    renderPage();
    expect(screen.getByRole('button', { name: 'Mark as checked' })).toBeInTheDocument();
    expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent('Waiting for a checker. Next: compare the quantities with the paper form.');
    const input = await quantity('Weld');
    expect(screen.getByTestId('dsr-check-reported-0')).toHaveTextContent('36');
    await userEvent.clear(input); await userEvent.type(input, '34');
    expect(screen.getByTestId('dsr-check-label-0')).toHaveTextContent('Changed');
    // No reason yet: nothing is written, and the reason field takes the error.
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    expect(h.m.saveCheck.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: /Reason for 1 change/ })).toBeInvalid();
    await userEvent.type(screen.getByRole('textbox', { name: /Reason for 1 change/ }), 'Measured on site');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(h.m.markChecked.mutateAsync).toHaveBeenCalled());
    expect(h.m.saveCheck.mutateAsync).toHaveBeenCalledWith({ id: 'r1', revision: '2026-03-10T10:00:00Z', lines: [{ id: 'pl1', quantity: '34' }] });
    expect(h.m.markChecked.mutateAsync).toHaveBeenCalledWith({ id: 'r1', revision: '2026-03-10T11:00:00.5Z', reason: 'Measured on site' });
  });

  it('the checker writes work without an item as an activity line and it is saved with its words only', async () => {
    asChecker(); h.detail = checkable();
    h.m.saveCheck.mutateAsync.mockResolvedValue('2026-03-10T11:00:00.5Z'); h.m.markChecked.mutateAsync.mockResolvedValue(undefined);
    h.getReport.mockResolvedValue(stored({}, '2026-03-10T11:00:00.5Z', [reportedLine('n1', { position: 3, work_order_line_id: null, description: 'Help unload material', quantity: null, origin: 'checker', reported_at: null })]));
    renderPage();
    await quantity('Weld');
    await userEvent.click(screen.getByTestId('dsr-check-add-free'));
    await userEvent.type(screen.getByTestId('dsr-check-work-2'), 'Help unload material');
    expect(screen.getByTestId('dsr-check-label-2')).toHaveTextContent('Added');
    await userEvent.type(screen.getByRole('textbox', { name: /Reason for 1 change/ }), 'Seen on the paper form');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(h.m.markChecked.mutateAsync).toHaveBeenCalled());
    expect(h.m.saveCheck.mutateAsync).toHaveBeenCalledWith({ id: 'r1', revision: '2026-03-10T10:00:00Z', lines: [{ description: 'Help unload material' }] });
  });

  it('a mark that fails after a good save never saves the added line a second time', async () => {
    asChecker(); h.detail = checkable();
    h.m.saveCheck.mutateAsync.mockResolvedValue('2026-03-10T11:00:00.5Z');
    h.m.markChecked.mutateAsync.mockRejectedValueOnce(new Error('network')).mockResolvedValue(undefined);
    h.getReport.mockResolvedValue(stored({}, '2026-03-10T11:00:00.5Z', [reportedLine('n1', { position: 3, work_order_line_id: null, description: 'Help unload material', quantity: null, origin: 'checker', reported_at: null })]));
    renderPage();
    await quantity('Weld');
    await userEvent.click(screen.getByTestId('dsr-check-add-free'));
    await userEvent.type(screen.getByTestId('dsr-check-work-2'), 'Help unload material');
    await userEvent.type(screen.getByRole('textbox', { name: /Reason for 1 change/ }), 'Seen on the paper form');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(h.m.markChecked.mutateAsync).toHaveBeenCalledTimes(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(h.m.markChecked.mutateAsync).toHaveBeenCalledTimes(2));
    expect(h.m.saveCheck.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('shows no check action while the check settings have not answered', () => {
    asChecker(); h.detail = checkable(); h.steps = undefined;
    renderPage();
    expect(screen.queryByRole('button', { name: 'Mark as checked' })).toBeNull();
  });

  it('M2 a second press while the mark runs does nothing: one save, one mark', async () => {
    asChecker(); h.detail = checkable();
    let release: (rev: string) => void = () => undefined;
    h.m.saveCheck.mutateAsync.mockImplementation(() => new Promise<string>((resolve) => { release = resolve; }));
    h.m.markChecked.mutateAsync.mockResolvedValue(undefined);
    h.getReport.mockResolvedValue(stored({ pl1: 34 }, '2026-03-10T11:00:00.5Z'));
    renderPage();
    await userEvent.clear(await quantity('Weld'));
    await userEvent.type(await quantity('Weld'), '34');
    await userEvent.type(screen.getByRole('textbox', { name: /Reason for 1 change/ }), 'Seen on the paper form');
    const mark = screen.getByRole('button', { name: 'Mark as checked' });
    await userEvent.click(mark);
    await userEvent.click(mark);
    release('2026-03-10T11:00:00.5Z');
    await waitFor(() => expect(h.m.markChecked.mutateAsync).toHaveBeenCalledTimes(1));
    expect(h.m.saveCheck.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('M2 a second press of Return while it runs does nothing: one return', async () => {
    asChecker(); h.detail = checkable();
    let release: (v?: unknown) => void = () => undefined;
    h.m.returnReport.mutateAsync.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    h.getReport.mockResolvedValue(stored({}, '2026-03-10T10:00:00Z', [], 'returned'));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Report actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Return' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Photo is cut off');
    const go = within(dialog).getByRole('button', { name: 'Return' });
    await userEvent.click(go);
    await userEvent.click(go).catch(() => undefined);
    release();
    await waitFor(() => expect(h.m.returnReport.mutateAsync).toHaveBeenCalledTimes(1));
  });

  it('A while a save runs the check lines and the reason are read-only, and they are editable again after it', async () => {
    asChecker(); h.detail = checkable();
    let release: (rev: string) => void = () => undefined;
    h.m.saveCheck.mutateAsync.mockImplementation(() => new Promise<string>((resolve) => { release = resolve; }));
    h.m.markChecked.mutateAsync.mockResolvedValue(undefined);
    h.getReport.mockResolvedValue(stored({ pl1: 34 }, '2026-03-10T11:00:00.5Z'));
    renderPage();
    await userEvent.clear(await quantity('Weld'));
    await userEvent.type(await quantity('Weld'), '34');
    await userEvent.type(screen.getByRole('textbox', { name: /Reason for 1 change/ }), 'Seen on the paper form');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(screen.getByTestId('dsr-check-fieldset')).toBeDisabled());
    expect(screen.getByRole('textbox', { name: 'Checked quantity, Unpriced' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: /Reason for 1 change/ })).toBeDisabled();
    release('2026-03-10T11:00:00.5Z');
    await waitFor(() => expect(h.m.markChecked.mutateAsync).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('dsr-check-fieldset')).not.toBeDisabled());
  });

  it('C the report changed under us after a lost reply: the conflict question shows and no save goes out', async () => {
    asChecker(); h.detail = checkable();
    // First press: the save lands but its reply is lost and the report cannot be read.
    h.m.saveCheck.mutateAsync.mockRejectedValueOnce(new Error('network'));
    h.getReport.mockResolvedValueOnce(null);
    renderPage();
    await userEvent.click(await screen.findByTestId('dsr-check-add-free'));
    await userEvent.type(screen.getByTestId('dsr-check-work-2'), 'Help unload material');
    await userEvent.type(screen.getByRole('textbox', { name: /Reason for 1 change/ }), 'Seen on the paper form');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(h.m.saveCheck.mutateAsync).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('dsr-check-fieldset')).not.toBeDisabled());
    // Now the report can be read: our line is stored, and a second checker changed the other line.
    const theirs = stored({ pl2: 9 }, '2026-03-10T11:05:00Z', [reportedLine('n1', { position: 3, work_order_line_id: null, description: 'Help unload material', quantity: null, origin: 'checker', reported_at: null })]);
    h.getReport.mockResolvedValue(theirs);
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    expect(await screen.findByTestId('dsr-conflict')).toBeInTheDocument();
    expect(h.m.saveCheck.mutateAsync).toHaveBeenCalledTimes(1);
    expect(h.m.markChecked.mutateAsync).not.toHaveBeenCalled();
  });

  it('N2 when the check settings fail to load, the record says so and offers a retry', async () => {
    asChecker(); h.detail = checkable(); h.steps = undefined; h.stepsError = true;
    renderPage();
    const notice = await screen.findByTestId('dsr-steps-failed');
    expect(notice).toHaveTextContent('The check settings did not load');
    expect(screen.queryByRole('button', { name: 'Mark as checked' })).toBeNull();
    await userEvent.click(within(notice).getByRole('button', { name: 'Try again' }));
    expect(h.stepsRefetch).toHaveBeenCalled();
  });

  it('N5 after the checker\'s own successful mark, no lost-check notice shows', async () => {
    asChecker(); h.detail = checkable();
    h.m.saveCheck.mutateAsync.mockResolvedValue('2026-03-10T11:00:00.5Z'); h.m.markChecked.mutateAsync.mockResolvedValue(undefined);
    h.getReport.mockResolvedValue(stored({ pl1: 34 }, '2026-03-10T11:00:00.5Z'));
    renderPage();
    await userEvent.clear(await quantity('Weld'));
    await userEvent.type(await quantity('Weld'), '34');
    await userEvent.type(screen.getByRole('textbox', { name: /Reason for 1 change/ }), 'Seen on the paper form');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(h.m.markChecked.mutateAsync).toHaveBeenCalled());
    // The mark and its own save never say the report was lost.
    expect(screen.queryByTestId('dsr-lost-check')).toBeNull();
  });

  it('a check without changes asks for no reason and saves nothing before the mark', async () => {
    asChecker(); h.detail = checkable();
    h.m.markChecked.mutateAsync.mockResolvedValue(undefined);
    renderPage();
    await quantity('Weld');
    expect(screen.queryByRole('textbox', { name: /Reason for/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(h.m.markChecked.mutateAsync).toHaveBeenCalledWith({ id: 'r1', revision: '2026-03-10T10:00:00Z', reason: null }));
    expect(h.m.saveCheck.mutateAsync).not.toHaveBeenCalled();
  });

  it('REQ-43 a line with a quantity and no contract item shows its picker at once and stops the mark, naming the line', async () => {
    asChecker();
    h.detail = { ...checkable(), progress: [reportedLine('pl3', { work_order_line_id: null, description: 'Pasang klem jalur 3', quantity: 12, unit: 'bh', reported_quantity: 12, reported_unit: 'bh' })] };
    renderPage();
    expect(await screen.findByTestId('dsr-check-needs-item-0')).toHaveTextContent('Required before the report is marked as checked');
    expect(screen.getByText('“Pasang klem jalur 3”')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    expect(h.m.markChecked.mutateAsync).not.toHaveBeenCalled();
    expect((await screen.findAllByText(/“Pasang klem jalur 3” has a quantity and no contract item/)).length).toBeGreaterThan(0);
  });

  it('REQ-13 the checker removes a line from the row menu, it stays struck through with Restore, and the removal is sent', async () => {
    asChecker(); h.detail = checkable();
    h.m.saveCheck.mutateAsync.mockResolvedValue('rev2'); h.m.markChecked.mutateAsync.mockResolvedValue(undefined);
    renderPage();
    await quantity('Weld');
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Weld' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove line' }));
    expect(screen.getByTestId('dsr-check-label-0')).toHaveTextContent('Removed');
    expect(screen.getByTestId('dsr-check-restore-0')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: /Reason for 1 change/ }), 'Not on the form');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    await waitFor(() => expect(h.m.saveCheck.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ id: 'pl1', removed: true }] })));
  });

  it('INV-3 the person who entered the report is offered no check and is told why', () => {
    h.userId = 'wati'; h.realRole = 'Admin'; h.steps = ON; h.detail = checkable();
    renderPage();
    expect(screen.queryByRole('button', { name: 'Mark as checked' })).toBeNull();
    expect(screen.queryByTestId('dsr-check-lines')).toBeNull();
    expect(screen.getByTestId('dsr-same-person-why')).toHaveTextContent('You entered this report, so another person checks it.');
  });

  it('the named foreman is offered no check and is told why', () => {
    h.userId = 'rudi'; h.realRole = 'Engineer'; h.steps = ON;
    h.detail = { ...checkable(), foremanProfileId: 'rudi' };
    renderPage();
    expect(screen.queryByRole('button', { name: 'Mark as checked' })).toBeNull();
    expect(screen.getByTestId('dsr-foreman-why')).toHaveTextContent('You are the foreman named on this report, so another person checks it.');
  });

  it('a checker who is not named by the check roles is offered no check', () => {
    h.userId = 'eng2'; h.realRole = 'Engineer'; h.builtInRoleKey = 'site_supervisor';
    h.steps = { ...ON, builtInRolesEnabled: true, checkRoles: ['quantity_surveyor'] };
    h.detail = checkable();
    renderPage();
    expect(screen.queryByRole('button', { name: 'Mark as checked' })).toBeNull();
    expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent(/Waiting for /);
  });

  it('REQ-21 the checker returns the report with a reason, after saving the changes in it', async () => {
    asChecker(); h.detail = checkable();
    h.m.saveCheck.mutateAsync.mockResolvedValue('rev2'); h.m.returnReport.mutateAsync.mockResolvedValue(undefined);
    h.getReport.mockResolvedValue(stored({ pl1: 34 }, 'rev2'));
    renderPage();
    const input = await quantity('Weld');
    await userEvent.clear(input); await userEvent.type(input, '34');
    await userEvent.click(screen.getByRole('button', { name: 'Report actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Return' }));
    await userEvent.type(await screen.findByRole('textbox'), 'Photo is cut off');
    await userEvent.click(screen.getByRole('button', { name: /^Return/ }));
    await waitFor(() => expect(h.m.returnReport.mutateAsync).toHaveBeenCalledWith({ id: 'r1', reason: 'Photo is cut off' }));
    expect(h.m.saveCheck.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ lines: [{ id: 'pl1', quantity: '34' }] }));
  });

  it('Conflict: a second checker\'s save is refused and the person gets the choices of today', async () => {
    asChecker(); h.detail = checkable();
    h.m.saveCheck.mutateAsync.mockRejectedValue(Object.assign(new Error('DSR_STALE: read the report again'), { code: 'DS002' }));
    h.getReport.mockResolvedValue({ ...checkable(), report: { ...checkable().report, updated_at: '2026-03-10T10:30:00Z' } });
    renderPage();
    const input = await quantity('Weld');
    await userEvent.clear(input); await userEvent.type(input, '34');
    await userEvent.type(screen.getByRole('textbox', { name: /Reason for 1 change/ }), 'Measured');
    await userEvent.click(screen.getByRole('button', { name: 'Mark as checked' }));
    const conflict = await screen.findByTestId('dsr-conflict');
    expect(conflict).toHaveTextContent('This report changed while you were editing');
    expect(within(conflict).getByTestId('dsr-conflict-keep')).toBeInTheDocument();
    expect(within(conflict).getByTestId('dsr-conflict-theirs')).toBeInTheDocument();
    expect(h.m.markChecked.mutateAsync).not.toHaveBeenCalled();
  });

  it('REQ-17 the validator reads one notice of the checker\'s changes and the labelled lines, and may validate', async () => {
    h.userId = 'budi'; h.realRole = 'Finance'; h.steps = ON; h.names = [{ id: 'sari', full_name: 'Sari Wulandari' }];
    h.detail = { ...checkable('submitted', { checked_by_ids: ['sari'] }),
      progress: [
        reportedLine('pl1', { position: 1, work_order_line_id: 'l1', quantity: 34, unit: 'm', reported_quantity: 36, reported_unit: 'm' }),
        reportedLine('pl2', { position: 2, work_order_line_id: 'l2', quantity: 12, unit: 'ea', reported_quantity: 12, reported_unit: 'ea' }),
      ],
      events: [
        { id: 'e1', action: 'submitted', actor_id: 'wati', reason: null, at: '2026-03-10T16:30:00Z' },
        { id: 'e2', action: 'checked', actor_id: 'sari', reason: 'Measured on site', at: '2026-03-11T09:12:00Z', actor: { full_name: 'Sari Wulandari' } },
      ] };
    h.lineChanges = [{ id: 'c1', line_id: 'pl1', field: 'quantity', party: 'checker', round: 1, old_value: 36, new_value: 34, changed_by: 'sari', changed_at: '2026-03-11T09:11:00Z' }];
    renderPage();
    const notice = await screen.findByTestId('dsr-checker-notice');
    expect(notice).toHaveTextContent('Sari Wulandari changed 1 of 2 lines');
    expect(notice).toHaveTextContent('Measured on site');
    const table = screen.getByTestId('dsr-read-table');
    for (const name of ['Work', 'Reported', 'Checked', 'Unit', 'Amount']) expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
    expect(screen.getByTestId('dsr-read-reported-0')).toHaveTextContent('36');
    expect(screen.getByTestId('dsr-read-checked-0')).toHaveTextContent('34');
    expect(screen.getByTestId('dsr-read-label-0')).toHaveTextContent('Quantity changed');
    expect(screen.getByRole('button', { name: 'Validate' })).toBeEnabled();
    // The history lists the check and its values, with the person and the time, and no money.
    const history = screen.getByTestId('dsr-history');
    expect(history).toHaveTextContent('Sari Wulandari changed 1 line');
    await waitFor(() => expect(history).toHaveTextContent('Weld: quantity 36 m → 34 m'));
  });

  it('INV-3 the person who checked the report is offered no validation and is told why', () => {
    h.userId = 'sari'; h.realRole = 'Admin'; h.steps = ON;
    h.detail = checkable('submitted', { checked_by_ids: ['sari'] });
    renderPage();
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
    expect(screen.getByTestId('dsr-same-person-why')).toHaveTextContent('You checked or changed this report, so another person validates or returns it.');
  });

  it('INV-3 the person who entered the report is offered no validation, also with the step off', () => {
    h.userId = 'budi'; h.realRole = 'Finance'; h.detail = checkable('submitted', { entered_by_ids: ['wati', 'budi'] });
    renderPage();
    expect(screen.queryByRole('button', { name: 'Validate' })).toBeNull();
    expect(screen.getByTestId('dsr-same-person-why')).toHaveTextContent('You entered this report');
  });

  it('REQ-21 the author sees the reason and the checker\'s changes, the reported quantity fixed, and "Resubmit"', async () => {
    h.userId = 'wati'; h.realRole = 'Engineer'; h.steps = ON; h.names = [{ id: 'sari', full_name: 'Sari Wulandari' }];
    h.detail = { ...checkable('returned', { returned_reason: 'Photo is cut off' }),
      progress: [
        reportedLine('pl1', { position: 1, work_order_line_id: 'l1', quantity: 34, unit: 'm', reported_quantity: 36, reported_unit: 'm' }),
        reportedLine('pl2', { position: 2, work_order_line_id: 'l2', quantity: 12, unit: 'ea', reported_quantity: 12, reported_unit: 'ea' }),
      ],
      events: [
        { id: 'e1', action: 'submitted', actor_id: 'wati', reason: null, at: '2026-03-10T16:30:00Z' },
        { id: 'e2', action: 'returned', actor_id: 'sari', reason: 'Photo is cut off', at: '2026-03-11T09:40:00Z', actor: { full_name: 'Sari Wulandari' } },
      ] };
    h.lineChanges = [{ id: 'c1', line_id: 'pl1', field: 'quantity', party: 'checker', round: 1, old_value: 36, new_value: 34, changed_by: 'sari', changed_at: '2026-03-11T09:11:00Z' }];
    renderPage();
    const returned = screen.getByTestId('dsr-returned');
    expect(returned).toHaveTextContent('Sari Wulandari returned this report to you');
    expect(returned).toHaveTextContent('Photo is cut off');
    expect(await screen.findByTestId('dsr-checker-notice')).toHaveTextContent('Sari Wulandari changed 1 of 2 lines');
    expect(screen.getByTestId('dsr-reported-help')).toHaveTextContent('Reported is the quantity you first sent');
    expect(screen.getByTestId('dsr-line-label-0')).toHaveTextContent('Changed by checker');
    expect(screen.getByRole('button', { name: 'Resubmit' })).toBeInTheDocument();
    expect(screen.getByTestId('dsr-revenue-hidden')).toBeInTheDocument();
  });

  it('with the step off, no word of the check shows on a report that waits for validation', () => {
    h.userId = 'fin'; h.realRole = 'Finance'; h.detail = make('submitted');
    renderPage();
    expect(document.body.textContent).not.toMatch(/\b(checked|checker|checkers|checks?|checking)\b/i);
  });

  it('speaks Bahasa Indonesia in check mode', async () => {
    asChecker(); h.detail = checkable();
    renderPage('id');
    expect(await screen.findByRole('button', { name: 'Tandai sudah dicek' })).toBeInTheDocument();
    const input = await screen.findByRole('textbox', { name: 'Jumlah dicek, Weld' });
    await userEvent.clear(input); await userEvent.type(input, '34');
    expect(await screen.findByRole('textbox', { name: /Alasan untuk 1 perubahan/ })).toBeInTheDocument();
    expect(screen.getByTestId('dsr-waiting-for')).toHaveTextContent(/Menunggu pengecek\..*mencocokkan jumlah dengan formulir kertas\./);
  });
});

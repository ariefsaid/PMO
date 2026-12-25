import 'jest-axe/extend-expect';
import { pickOption } from '@/src/test/pickCombobox';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider } from 'react-i18next';
import { axe } from 'jest-axe';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { DocumentViewerContext, type DocumentViewerApi } from '@/src/components/documents';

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
  effectiveRole: 'Finance' as string,
  userId: 'u-fin' as string,
  rates: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  assignees: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  claims: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  preview: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  sources: { data: { rows: [] as unknown[], truncated: false, totalCount: 0, signoffCurrent: null as boolean | null }, isPending: false, isError: false, refetch: vi.fn() },
  assets: [{ id: 'asset-1', name: 'Excavator 01' }] as unknown[],
  assetsHasMore: false,
  fetchAssetPage: vi.fn(),
  profiles: [] as unknown[],
  documents: [] as unknown[],
  erpConnected: true,
  loadItems: vi.fn(async () => [] as Array<{ value: string; label: string; sub?: string }>),
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  cascadePending: false,
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.effectiveRole }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useTimeAndMaterials', () => ({
  useTmRateLines: () => h.rates,
  useTmRateAssignees: () => h.assignees,
  useTmClaims: () => h.claims,
  useTmClaimPreview: () => h.preview,
  useTmClaimSources: () => h.sources,
  useDeselectTmSource: () => ({ mutateAsync: h.mutations.deselect, isPending: false }),
  useSaveTmRateLine: () => ({ mutateAsync: h.mutations.saveRate, isPending: false }),
  useSetTmRateAssignee: () => ({ mutateAsync: h.mutations.assign, isPending: false }),
  useEndTmRateAssignee: () => ({ mutateAsync: h.mutations.endAssignee, isPending: false }),
  useEndTmRateLine: () => ({ mutateAsync: h.mutations.endRate, isPending: false }),
  useAssembleTmClaim: () => ({ mutateAsync: h.mutations.assemble, isPending: false }),
  usePrepareTmSignoff: () => ({ mutateAsync: h.mutations.prepare, isPending: false }),
  useWithdrawTmSignoff: () => ({ mutateAsync: h.mutations.withdraw, isPending: false }),
  useConfirmTmSignoff: () => ({ mutateAsync: h.mutations.confirm, isPending: false }),
}));
vi.mock('@/src/hooks/useEquipment', () => ({
  useEquipmentAssetPages: () => ({
    data: { pages: [{ rows: h.assets }] },
    isPending: false, isError: false, hasNextPage: h.assetsHasMore, isFetchingNextPage: false,
    fetchNextPage: h.fetchAssetPage, refetch: vi.fn(), total: h.assets.length,
  }),
}));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: h.profiles, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useDocuments', () => ({ useDocuments: (_p: string, enabled?: boolean) => { h.docEnabled.push(enabled); return ({ data: h.documents, isPending: false, isError: false, refetch: vi.fn() }); } }));
vi.mock('@/src/hooks/useErpItemOptions', () => ({ useErpItemOptions: () => ({ connected: h.erpConnected, loadOptions: h.loadItems }) }));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => ({ data: [], isPending: h.cascadePending, isError: false, refetch: vi.fn() }),
  useProjectBilling: () => ({
    data: { contractLines: [], contractNet: 500_000, dpBilled: 0, dpRecovered: 0 },
    isPending: h.cascadePending,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectWorkOrders: () => ({ data: [], isPending: h.cascadePending, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({
  useWorkOrderBilling: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: { contract_invoiced: 0, remaining_to_invoice: 500_000 }, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-11-13', isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('./ProjectDrawdown', () => ({ default: () => null }));

import TimeAndMaterials from './TimeAndMaterials';
import { ContractCascade } from './ContractCascade';
import { formatDay } from '@/src/lib/format';

const rate = {
  id: 'rate-row-1', project_id: 'p1', line_key: 'labour-1', kind: 'labour', label: 'Site engineer', unit: 'hour',
  rate: 50000, currency: 'IDR', effective_from: '2026-11-01', effective_to: null, is_current: true, version: 1,
};
const equipmentRate = {
  id: 'rate-row-eq', project_id: 'p1', line_key: 'equip-1', kind: 'equipment', asset_id: 'asset-1', label: 'Excavator hire', unit: 'hour',
  rate: 800000, standby_rate: 200000, currency: 'IDR', effective_from: '2026-11-01', effective_to: null, is_current: true, version: 2,
  sales_item_code: null,
};
const assignment = {
  id: 'assignment-1', project_id: 'p1', line_key: 'labour-1', user_id: 'u-engineer',
  effective_from: '2026-11-01', effective_to: null,
};
const claim = {
  id: 'claim-1', work_order_id: null, period_from: '2026-11-01', period_to: '2026-11-30', status: 'Draft',
  currency: 'IDR', gross_amount: 400000, prepared_by: 'u-pm', signoff_prepared_by: null, confirmed_by: null,
  confirm_basis: null, document_id: null, note: null, created_at: '2026-11-03T00:00:00Z',
  lines: [{ lineKey: 'labour-1', rateVersion: 1, kind: 'labour', basis: 'work', label: 'Site engineer', unit: 'hour', units: 8, rate: 50000, amount: 400000 }],
};
const profile = (id: string, full_name: string, status = 'active') => ({ id, full_name, status, role: 'Engineer' });
const documentRow = { id: 'doc-1', code: 'DOC-01', title: 'Approved timesheet summary', status: 'Approved', file_path: 'stored-file', revision: '1' };
const priced = {
  line_key: 'labour-1', rate_version: 1, kind: 'labour', basis: 'work', label: 'Site engineer', unit: 'hour', rate: 50000,
  user_id: 'u-engineer', units: 8, amount: 400000, source_count: 1, unrated_reason: null,
};
const unrated = {
  line_key: null, rate_version: null, kind: null, basis: 'work', label: null, unit: null, rate: null,
  user_id: 'u-other', units: 2, amount: null, source_count: 1, unrated_reason: 'no_rate',
};

const shipped = (locale: 'en' | 'id', ns = 'timeAndMaterials') => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${locale}/${ns}.json`), 'utf8')) as Record<string, unknown>;
const namespaces = (locale: 'en' | 'id') => ({
  timeAndMaterials: shipped(locale),
  // the shared paging line + its Load more action come from the app-wide namespaces
  projects: shipped(locale, 'projects'),
  equipment: shipped(locale, 'equipment'),
});

function page(lng: 'en' | 'id' = 'en', resources: Record<string, Record<string, Record<string, unknown>>> = { en: namespaces('en'), id: namespaces('id') }) {
  const instance = i18next.createInstance();
  void instance.init({ lng, fallbackLng: 'en', defaultNS: 'timeAndMaterials', ns: ['timeAndMaterials', 'projects', 'equipment'], resources, interpolation: { escapeValue: false } });
  return instance;
}

function renderPanel(props: Partial<React.ComponentProps<typeof TimeAndMaterials>> = {}, lng: 'en' | 'id' = 'en', open?: DocumentViewerApi['open']) {
  const i18n = page(lng);
  const user = userEvent.setup();
  const result = render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <ToastProvider>{open ? <DocumentViewerContext.Provider value={{ open, close: vi.fn() }}><main><TimeAndMaterials projectId="p1" projectManagerId="u-pm" currency="IDR" onCreateInvoice={vi.fn()} canCreateInvoice={() => true} {...props} /></main></DocumentViewerContext.Provider> : <main><TimeAndMaterials projectId="p1" projectManagerId="u-pm" currency="IDR" onCreateInvoice={vi.fn()} canCreateInvoice={() => true} {...props} /></main>}</ToastProvider>
      </MemoryRouter>
    </I18nextProvider>,
  );
  return { ...result, user };
}

beforeEach(() => {
  h.docEnabled.length = 0;
  h.role = 'Finance';
  h.effectiveRole = 'Finance';
  h.userId = 'u-fin';
  h.rates = { data: { rows: [rate], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
  h.assignees = { data: { rows: [assignment], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
  h.claims = { data: { rows: [claim], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
  h.preview = { data: { rows: [priced, unrated], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
  h.sources = { data: { signoffCurrent: true, rows: [
    { id: 'source-row-1', entry_id: 'entry-1', entry_date: '2026-11-03', person_id: 'u-engineer', person_name: 'Engineer One', units: 5, unit: 'hour', line_label: 'Site engineer', is_selected: true, person_unit_total: 6 },
    { id: 'source-row-2', entry_id: 'entry-2', entry_date: '2026-11-04', person_id: 'u-engineer', person_name: 'Engineer One', units: 1, unit: 'hour', line_label: 'Site engineer', is_selected: true, person_unit_total: 6 },
    { id: 'source-row-3', entry_id: 'entry-3', entry_date: '2026-11-04', person_id: 'u-other', person_name: 'Engineer Two', units: 2, unit: 'hour', line_label: 'Site engineer', is_selected: true, person_unit_total: 2 },
  ], truncated: false, totalCount: 3 }, isPending: false, isError: false, refetch: vi.fn() };
  h.profiles = [profile('u-engineer', 'Site engineer'), profile('u-pm', 'Project manager'), profile('u-fin', 'Finance user')];
  h.assets = [{ id: 'asset-1', name: 'Excavator 01' }];
  h.assetsHasMore = false;
  h.fetchAssetPage.mockClear();
  h.documents = [documentRow];
  h.erpConnected = true;
  h.loadItems = vi.fn(async () => [{ value: 'ITEM-LABOUR', label: 'ITEM-LABOUR', sub: 'Site engineer' }]);
  h.mutations = {
    saveRate: vi.fn().mockResolvedValue({ id: 'rate-row-2', lineKey: 'labour-2', version: 1, changed: true }),
    assign: vi.fn().mockResolvedValue(undefined),
    endAssignee: vi.fn().mockResolvedValue(undefined),
    endRate: vi.fn().mockResolvedValue({ id: 'rate-row-1', lineKey: 'labour-1', version: 2, changed: true }),
    assemble: vi.fn().mockResolvedValue('claim-2'),
    deselect: vi.fn().mockResolvedValue(undefined),
    prepare: vi.fn().mockResolvedValue(undefined),
    withdraw: vi.fn().mockResolvedValue(undefined),
    confirm: vi.fn().mockResolvedValue({ claimId: 'claim-1', basis: 'standard', grossAmount: 400000 }),
  };
});

describe('TimeAndMaterials', () => {
  it('document-preview AC-016 opens the T&M signed sign-off document from claim detail', async () => {
    h.claims = { ...h.claims, data: { rows: [{ ...claim, signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    const open = vi.fn<DocumentViewerApi['open']>();
    const { user } = renderPanel({}, 'en', open);
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(within(drawer).getByText(/Signed sign-off:/)).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Preview Approved timesheet summary' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].key).toBe('project-document:doc-1');
  });

  it('document-preview AC-017 omits the sign-off line when there is no linked document', async () => {
    h.claims = { ...h.claims, data: { rows: [claim], truncated: false } };
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(within(drawer).queryByText(/Signed sign-off:/)).toBeNull();
    expect(within(drawer).queryByText('Document not available')).toBeNull();
  });

  it('ships complete English and Indonesian catalogues for the screen', () => {
    const read = (locale: 'en' | 'id') => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${locale}/timeAndMaterials.json`), 'utf8')) as Record<string, unknown>;
    const flatten = (value: Record<string, unknown>, prefix = ''): string[] => Object.entries(value).flatMap(([key, child]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return typeof child === 'string' ? [path] : flatten(child as Record<string, unknown>, path);
    }).sort();
    const en = read('en');
    const id = read('id');
    expect(flatten(en)).not.toHaveLength(0);
    expect(flatten(id)).toEqual(flatten(en));
    expect([...Object.values(en), ...Object.values(id)].every(Boolean)).toBe(true);
  });

  it('keeps typed claim dates after the Contract cascade settles', async () => {
    h.cascadePending = true;
    const i18n = page();
    const tree = (tools: React.ReactNode) => (
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <ToastProvider>
            <ContractCascade
              project={{
                id: 'p1', code: 'PRJ-1', name: 'Project One', currency: 'IDR', contract_value: 500_000,
                tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 11, tax_base_numerator: 1, tax_base_denominator: 1,
                client: null, end_client: null, pm: null, project_manager_id: 'u-pm',
              } as never}
              contractTools={tools}
            />
          </ToastProvider>
        </MemoryRouter>
      </I18nextProvider>
    );
    const tools = <TimeAndMaterials projectId="p1" projectManagerId="u-pm" currency="IDR" embedded onCreateInvoice={vi.fn()} />;
    const view = render(tree(tools));
    const user = userEvent.setup();
    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');

    await user.clear(from);
    await user.type(from, '2026-11-10');
    await user.clear(to);
    await user.type(to, '2026-11-12');

    h.cascadePending = false;
    view.rerender(tree(tools));

    expect(await screen.findByRole('heading', { name: 'Contract' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText('From')).toHaveValue('10 Nov 2026');
      // Still focused, so the field keeps the text as it was typed; the date itself is committed.
      expect(screen.getByLabelText('To')).toHaveValue('2026-11-12');
    });
  });

  it('keeps an open claim drawer after the Contract cascade settles', async () => {
    h.cascadePending = true;
    const i18n = page();
    const tree = (tools: React.ReactNode) => (
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <ToastProvider>
            <ContractCascade
              project={{
                id: 'p1', code: 'PRJ-1', name: 'Project One', currency: 'IDR', contract_value: 500_000,
                tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 11, tax_base_numerator: 1, tax_base_denominator: 1,
                client: null, end_client: null, pm: null, project_manager_id: 'u-pm',
              } as never}
              contractTools={tools}
            />
          </ToastProvider>
        </MemoryRouter>
      </I18nextProvider>
    );
    const tools = <TimeAndMaterials projectId="p1" projectManagerId="u-pm" currency="IDR" embedded onCreateInvoice={vi.fn()} />;
    const view = render(tree(tools));
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    expect(await screen.findByRole('dialog', { name: /Time-and-materials claim/ })).toBeInTheDocument();

    h.cascadePending = false;
    view.rerender(tree(tools));

    expect(await screen.findByRole('dialog', { name: /Time-and-materials claim/ })).toBeInTheDocument();
  });

  it('C8b F2 names a machine the rate card has not loaded yet instead of calling it gone, and counts the rest', async () => {
    h.rates = { data: { rows: [{ ...equipmentRate, asset_id: 'asset-201' }], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
    h.assetsHasMore = true;
    const { user } = renderPanel();
    expect(screen.getByText('Machine name not loaded yet')).toBeInTheDocument();
    expect(screen.queryByText('Machine no longer listed')).toBeNull();
    expect(screen.getByText('1 loaded, more available')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(h.fetchAssetPage).toHaveBeenCalledOnce();
  });

  it('C8b F2 with every page loaded, a machine missing from the register is still reported as gone', () => {
    h.rates = { data: { rows: [{ ...equipmentRate, asset_id: 'asset-201' }], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
    renderPanel();
    expect(screen.getByText('Machine no longer listed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('AC-TM-016 saves a rate, assigns a person, previews rated and unrated hours, assembles, and drills into claim sources', async () => {
    const { user } = renderPanel();
    expect((await screen.findAllByText('Site engineer')).length).toBeGreaterThan(0);
    expect(screen.getByText(/No rate/)).toBeInTheDocument();

    screen.getByRole('button', { name: /Add rate/ }).focus();
    await user.keyboard('{Enter}');
    const rateDialog = screen.getByRole('dialog', { name: /Add labour rate/ });
    await user.type(within(rateDialog).getByLabelText(/Role or work description/), 'Field technician');
    await user.type(within(rateDialog).getByLabelText(/Rate per hour/), '75000');
    await user.click(within(rateDialog).getByRole('button', { name: /Save rate/ }));
    await waitFor(() => expect(h.mutations.saveRate).toHaveBeenCalledWith(expect.objectContaining({
      project_id: 'p1', kind: 'labour', label: 'Field technician', unit: 'hour', rate: 75000, currency: 'IDR',
    })));

    await user.click(screen.getByRole('button', { name: /Assign person/ }));
    const assignDialog = screen.getByRole('dialog', { name: /Assign a person to a rate/ });
    await user.click(within(assignDialog).getByRole('combobox', { name: 'Rate line' }));
    await user.click(await within(await screen.findByRole('dialog', { name: 'Rate line' })).findByRole('option', { name: 'Site engineer · hour' }));
    await user.click(within(assignDialog).getByRole('combobox', { name: 'Person' }));
    await user.click(await screen.findByRole('option', { name: 'Site engineer' }));
    await user.click(within(assignDialog).getByRole('button', { name: /Assign person/ }));
    await waitFor(() => expect(h.mutations.assign).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1', lineKey: 'labour-1', userId: 'u-engineer' })));

    expect(screen.getByText(/Unrated hours/)).toBeInTheDocument();
    expect(screen.getByText(/No rate applies/)).toBeInTheDocument();
    h.sources = { ...h.sources, data: { rows: [{
      id: 'source-row-1', entry_id: 'entry-1', entry_date: '2026-11-03', person_id: 'u-engineer', person_name: 'Engineer One',
      units: 8, unit: 'hour', line_label: 'Site engineer', is_selected: true, person_unit_total: 8,
    }], truncated: true, totalCount: 2, signoffCurrent: true } };
    await user.click(screen.getByRole('button', { name: /Assemble claim/ }));
    await waitFor(() => expect(h.mutations.assemble).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1', from: expect.any(String), to: expect.any(String) })));

    await user.click(screen.getByRole('button', { name: /Open claim/ }));
    expect(await screen.findByRole('dialog', { name: /Time-and-materials claim/ })).toHaveTextContent('400,000');
    expect(screen.getByText(/Approved source entries/)).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 2 source entries.')).toBeInTheDocument();
    expect(await axe(document.body)).toHaveNoViolations();
  });

  it('proposes an exact item name first and accepts only the one unambiguous proposal', async () => {
    const unmatched = { ...rate, id: 'rate-row-2', line_key: 'labour-2', label: 'Survey crew', version: 3 };
    h.rates = { ...h.rates, data: { rows: [rate, unmatched], truncated: false } };
    h.loadItems = vi.fn(async () => [
      { value: 'ITEM-EXACT', label: 'ITEM-EXACT', sub: 'Site engineer' },
      { value: 'ITEM-NEAR', label: 'ITEM-NEAR', sub: 'SITE-ENGINEER' },
    ]);
    const { user } = renderPanel();

    const accept = await screen.findByRole('button', { name: 'Accept proposed (1)' });
    expect(screen.getByRole('button', { name: 'Add rate' })).toHaveAttribute('data-variant', 'outline');
    expect(accept).toHaveAttribute('data-variant', 'primary');
    await user.click(accept);

    await waitFor(() => expect(h.mutations.saveRate).toHaveBeenCalledTimes(1));
    expect(h.mutations.saveRate).toHaveBeenCalledWith([expect.objectContaining({
      project_id: 'p1', line_key: 'labour-1', expected_version: 1, sales_item_code: 'ITEM-EXACT',
    })]);
    expect(h.mutations.saveRate.mock.calls[0]?.[0]).not.toEqual(expect.arrayContaining([expect.objectContaining({ line_key: 'labour-2' })]));
  });

  it('proposes a unique normalized item name when no exact name matches', async () => {
    h.loadItems = vi.fn(async () => [{ value: 'ITEM-NORMALIZED', label: 'ITEM-NORMALIZED', sub: 'SITE-ENGINEER' }]);
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Accept proposed (1)' }));
    await waitFor(() => expect(h.mutations.saveRate).toHaveBeenCalledWith([expect.objectContaining({
      line_key: 'labour-1', sales_item_code: 'ITEM-NORMALIZED',
    })]));
  });

  it('leaves a rate line unmapped when its normalized item name is ambiguous', async () => {
    h.loadItems = vi.fn(async () => [
      { value: 'ITEM-A', label: 'ITEM-A', sub: 'Site-engineer' },
      { value: 'ITEM-B', label: 'ITEM-B', sub: 'site engineer.' },
    ]);
    renderPanel();
    expect(await screen.findByText('Not mapped')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accept proposed/ })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Sales item for Site engineer/ })).toBeInTheDocument();
  });

  it('hides rate-line ERP mappings when the organization has no connected ERP', () => {
    h.erpConnected = false;
    h.rates = { ...h.rates, data: { rows: [rate, { ...rate, id: 'rate-row-2', line_key: 'labour-2', label: 'Field technician', sales_item_code: 'ITEM-SAVED' }], truncated: false } };

    renderPanel();

    expect(screen.queryByText('Not mapped')).not.toBeInTheDocument();
    expect(screen.queryByText('ITEM-SAVED')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Sales item for/ })).not.toBeInTheDocument();
    expect(h.loadItems).not.toHaveBeenCalled();
  });

  it('does not render an empty proposal panel when no ERP item matches', async () => {
    h.loadItems = vi.fn(async () => [{ value: 'ITEM-OTHER', label: 'ITEM-OTHER', sub: 'Electrical work' }]);
    const { container } = renderPanel();

    await waitFor(() => expect(h.loadItems).toHaveBeenCalledOnce());

    expect(screen.queryByText(/clear sales item match/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accept proposed/ })).not.toBeInTheDocument();
    expect(container.querySelector('[class*="bg-secondary/40"]')).toBeNull();
  });

  it('shows saved item codes and keeps the picker read-only for viewers and impersonation', async () => {
    h.effectiveRole = 'Project Manager';
    h.rates = { ...h.rates, data: { rows: [{ ...rate, sales_item_code: 'ITEM-SAVED' }], truncated: false } };
    renderPanel();
    expect(await screen.findByText('ITEM-SAVED')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Sales item for Site engineer/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accept proposed/ })).not.toBeInTheDocument();
  });

  it('lets a rate manager change a saved ERP sales item from the rate card', async () => {
    h.rates = { ...h.rates, data: { rows: [{ ...rate, sales_item_code: 'ITEM-SAVED' }], truncated: false } };
    h.loadItems = vi.fn(async () => [
      { value: 'ITEM-SAVED', label: 'ITEM-SAVED', sub: 'Saved item' },
      { value: 'ITEM-NEW', label: 'ITEM-NEW', sub: 'Replacement item' },
    ]);
    const { user } = renderPanel();
    await user.click(await screen.findByRole('combobox', { name: 'Sales item for Site engineer' }));
    await user.click(await screen.findByRole('option', { name: /ITEM-NEW/ }));
    await waitFor(() => expect(h.mutations.saveRate).toHaveBeenCalledWith([expect.objectContaining({
      line_key: 'labour-1', sales_item_code: 'ITEM-NEW',
    })]));
  });

  it('AC-TM-016 shows source hours that add up to a multi-entry claim', async () => {
    const multiLineClaim = {
      ...claim,
      gross_amount: 2758,
      lines: [
        { lineKey: 'labour-1', rateVersion: 1, kind: 'labour', label: 'Site engineer', unit: 'hour', units: 32, rate: 85, amount: 2720 },
        { lineKey: 'labour-2', rateVersion: 1, kind: 'labour', label: 'Electrician', unit: 'hour', units: 1, rate: 38, amount: 38 },
      ],
    };
    h.claims = { ...h.claims, data: { rows: [multiLineClaim], truncated: false } };
    h.sources = {
      ...h.sources,
      data: { signoffCurrent: true, rows: [
        { id: 'source-row-1', entry_id: 'entry-1', entry_date: '2026-11-01', person_id: 'u-engineer', person_name: 'Engineer One', units: 8, unit: 'hour', line_label: 'Site engineer', is_selected: true, person_unit_total: 32 },
        { id: 'source-row-2', entry_id: 'entry-2', entry_date: '2026-11-02', person_id: 'u-engineer', person_name: 'Engineer One', units: 4, unit: 'hour', line_label: 'Site engineer', is_selected: true, person_unit_total: 32 },
        { id: 'source-row-3', entry_id: 'entry-3', entry_date: '2026-11-03', person_id: 'u-engineer', person_name: 'Engineer One', units: 20, unit: 'hour', line_label: 'Site engineer', is_selected: true, person_unit_total: 32 },
        { id: 'source-row-4', entry_id: 'entry-4', entry_date: '2026-11-04', person_id: 'u-other', person_name: 'Engineer Two', units: 1, unit: 'hour', line_label: 'Electrician', is_selected: true, person_unit_total: 1 },
      ], truncated: false, totalCount: 4 },
    };

    const { user } = renderPanel();
    await user.click(screen.getByRole('button', { name: /Open claim/ }));
    const sources = screen.getByRole('region', { name: /Approved source entries/ });
    const displayedHours = within(sources).getAllByText(/\d+ Nov( 2026)? · \d+ hours?/)
      .reduce((sum, element) => sum + Number(element.textContent?.match(/· (\d+)/)?.[1] ?? 0), 0);

    expect(displayedHours).toBe(33);
  });

  it('AC-TM-016 names the visible and total source counts when the source read is capped', async () => {
    h.sources = {
      ...h.sources,
      data: { signoffCurrent: true, rows: Array.from({ length: 200 }, (_, index) => ({
        id: `source-row-${index}`,
        entry_id: `entry-${index}`,
        entry_date: '2026-11-03',
        person_id: 'u-engineer',
        person_name: 'Engineer One',
        units: 1,
        unit: 'hour',
        line_label: 'Site engineer',
        is_selected: true,
        person_unit_total: 237,
      })), truncated: true, totalCount: 237 },
    };

    const { user } = renderPanel();
    await user.click(screen.getByRole('button', { name: /Open claim/ }));

    expect(await screen.findByText('Showing 200 of 237 source entries.')).toBeInTheDocument();
  });

  it('AC-TM-016 opens the claim without a success toast covering its shared Close control', async () => {
    const { user } = renderPanel();
    await user.click(screen.getByRole('button', { name: /Assemble claim/ }));
    expect(await screen.findByRole('button', { name: 'Dismiss notification' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Open claim/ }));

    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    // Opening the claim clears the toasts; the elements leave on the library's removal clock.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Dismiss notification' })).not.toBeInTheDocument());
    expect(within(drawer).getAllByRole('button', { name: 'Close' })).toHaveLength(1);
    await user.click(within(drawer).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: /Time-and-materials claim/ })).not.toBeInTheDocument();
  });

  it('W6 reads the document register only once a sign-off dialog or a claim detail opens', async () => {
    h.role = 'Project Manager'; h.effectiveRole = 'Project Manager'; h.userId = 'u-pm';
    const { user } = renderPanel({ canCreateInvoice: () => true });
    expect(h.docEnabled.length).toBeGreaterThan(0);
    expect(h.docEnabled.every((enabled) => enabled === false)).toBe(true);
    await user.click(await screen.findByRole('button', { name: /Prepare sign-off/ }));
    expect(h.docEnabled.at(-1)).toBe(true);
  });

  it('AC-TM-016 lets a PM prepare sign-off, blocks the preparer, then opens the existing invoice flow for a second user', async () => {
    const { user, rerender } = renderPanel();
    h.role = 'Project Manager';
    h.effectiveRole = 'Project Manager';
    h.userId = 'u-pm';
    rerender(
      <I18nextProvider i18n={page()}>
        <MemoryRouter><ToastProvider><main><TimeAndMaterials projectId="p1" projectManagerId="u-pm" currency="IDR" onCreateInvoice={vi.fn()} canCreateInvoice={() => true} /></main></ToastProvider></MemoryRouter>
      </I18nextProvider>,
    );
    await user.click(await screen.findByRole('button', { name: /Prepare sign-off/ }));
    const prepareDialog = screen.getByRole('dialog', { name: /Prepare client sign-off/ });
    await pickOption(within(prepareDialog).getByRole('combobox', { name: /Evidence document/ }), /Approved timesheet summary/);
    await user.click(within(prepareDialog).getByRole('button', { name: /Prepare sign-off/ }));
    await waitFor(() => expect(h.mutations.prepare).toHaveBeenCalledWith({ claimId: 'claim-1', documentId: 'doc-1', note: null }));

    h.claims = { ...h.claims, data: { rows: [{ ...claim, signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    rerender(
      <I18nextProvider i18n={page()}>
        <MemoryRouter><ToastProvider><main><TimeAndMaterials projectId="p1" projectManagerId="u-pm" currency="IDR" onCreateInvoice={vi.fn()} canCreateInvoice={() => true} /></main></ToastProvider></MemoryRouter>
      </I18nextProvider>,
    );
    expect(screen.queryByRole('button', { name: /Confirm sign-off/ })).not.toBeInTheDocument();

    const createInvoice = vi.fn();
    h.role = 'Finance';
    h.effectiveRole = 'Finance';
    h.userId = 'u-fin';
    rerender(
      <I18nextProvider i18n={page()}>
        <MemoryRouter><ToastProvider><main><TimeAndMaterials projectId="p1" projectManagerId="u-pm" currency="IDR" onCreateInvoice={createInvoice} canCreateInvoice={() => true} /></main></ToastProvider></MemoryRouter>
      </I18nextProvider>,
    );
    const claims = await screen.findByRole('region', { name: /Time-and-materials claims/ });
    expect(within(claims).queryByRole('button', { name: /Confirm sign-off/ })).not.toBeInTheDocument();
    await user.click(within(claims).getByRole('button', { name: /Open claim/ }));
    const claimDrawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    await user.click(within(claimDrawer).getByRole('button', { name: /Confirm sign-off/ }));
    const confirmDialog = screen.getByRole('dialog', { name: /Confirm client sign-off/ });
    await user.click(within(confirmDialog).getByRole('button', { name: /Confirm sign-off/ }));
    await waitFor(() => expect(h.mutations.confirm).toHaveBeenCalledWith('claim-1'));
    h.claims = { ...h.claims, data: { rows: [{ ...claim, status: 'SignedOff', signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    rerender(
      <I18nextProvider i18n={page()}>
        <MemoryRouter><ToastProvider><TimeAndMaterials projectId="p1" projectManagerId="u-pm" currency="IDR" onCreateInvoice={createInvoice} canCreateInvoice={() => true} /></ToastProvider></MemoryRouter>
      </I18nextProvider>,
    );
    await user.click(screen.getByRole('button', { name: /Create invoice/ }));
    expect(createInvoice).toHaveBeenCalledWith('claim-1');
  });

  it('AC-TM-016 hides write actions in view-as mode and confirms a sign-off withdrawal', async () => {
    h.effectiveRole = 'Project Manager';
    renderPanel();
    expect(screen.queryByRole('button', { name: /Add rate/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Assemble claim/ })).not.toBeInTheDocument();

    h.effectiveRole = 'Finance';
    h.claims = { ...h.claims, data: { rows: [{ ...claim, signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    const { user: financeUser } = renderPanel();
    await financeUser.click(await screen.findByRole('button', { name: /Withdraw sign-off/ }));
    const dialog = screen.getByRole('alertdialog', { name: /Withdraw client sign-off/ });
    await financeUser.click(within(dialog).getByRole('button', { name: /Withdraw sign-off/ }));
    await waitFor(() => expect(h.mutations.withdraw).toHaveBeenCalledWith('claim-1'));
  });

  it('shows loading, empty, and retry states for rates and claims', async () => {
    h.rates = { ...h.rates, data: undefined as never, isPending: true };
    h.claims = { ...h.claims, data: undefined as never, isPending: true };
    const pending = renderPanel();
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    pending.unmount();

    h.rates = { data: { rows: [], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
    h.claims = { data: { rows: [], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
    renderPanel();
    expect(screen.getByText(/No labour rates yet/)).toBeInTheDocument();
    expect(screen.getByText(/No time-and-materials claims yet/)).toBeInTheDocument();
  });

  it('shows local retry controls when a rate or claim read fails', async () => {
    const retryRates = vi.fn();
    const retryClaims = vi.fn();
    h.rates = { ...h.rates, isError: true, isPending: false, refetch: retryRates };
    h.claims = { ...h.claims, isError: true, isPending: false, refetch: retryClaims };
    const { user } = renderPanel();
    expect(screen.getByText(/The rate card could not be loaded/)).toBeInTheDocument();
    expect(screen.getByText(/Time-and-materials claims could not be loaded/)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /Retry/ })[0]);
    expect(retryRates).toHaveBeenCalled();
  });

  it('disables assembly when the money preview is truncated', () => {
    h.preview = { ...h.preview, data: { rows: [priced], truncated: true } };
    renderPanel();
    expect(screen.getByText(/Narrow the period to assemble/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Assemble claim/ })).toBeDisabled();
  });

  it('names counts and units in plain singular/plural language', async () => {
    h.preview = { ...h.preview, data: { rows: [priced, unrated], truncated: false } };
    renderPanel();
    expect(await screen.findByText(/8 hours/)).toBeInTheDocument();
    expect(screen.getByText(/1 line$/)).toBeInTheDocument();
    expect(screen.getByText(/1 approved entry/)).toBeInTheDocument();
    expect(screen.queryByText(/1 lines/)).not.toBeInTheDocument();
    expect(screen.queryByText(/1 approved entries/)).not.toBeInTheDocument();
  });

  it('shows the claim total before assembling so the user knows what will be created', async () => {
    renderPanel();
    const assemble = await screen.findByRole('region', { name: /Assemble a claim/ });
    expect(within(assemble).getByText(/Claim total/)).toBeInTheDocument();
    expect(within(assemble).getAllByText(/400,000/).length).toBeGreaterThan(0);
  });

  it('says a prepared claim is waiting for confirmation, and tells the preparer why they cannot confirm', async () => {
    h.claims = { ...h.claims, data: { rows: [{ ...claim, signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    h.role = 'Project Manager';
    h.effectiveRole = 'Project Manager';
    h.userId = 'u-pm';
    renderPanel();
    const claims = await screen.findByRole('region', { name: /Time-and-materials claims/ });
    expect(within(claims).getByText('Awaiting confirmation')).toBeInTheDocument();
    expect(within(claims).queryByText('Draft')).not.toBeInTheDocument();
    expect(within(claims).getByText(/different user must confirm/i)).toBeInTheDocument();
    expect(within(claims).queryByRole('button', { name: /Confirm sign-off/ })).not.toBeInTheDocument();
  });

  it('shows each approved source by person and date, with subtotals that close to the claim units', async () => {
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(drawer).not.toHaveTextContent(/frozen|rate version/i);
    expect(drawer).toHaveTextContent('Claim lines');
    expect(drawer).toHaveTextContent('8 hours');
    expect(within(drawer).getByRole('heading', { name: 'Engineer One' })).toBeInTheDocument();
    expect(within(drawer).getByRole('heading', { name: 'Engineer Two' })).toBeInTheDocument();
    expect(within(drawer).getByText(new RegExp(formatDay('2026-11-03')))).toBeInTheDocument();
    expect(within(drawer).getAllByText(new RegExp(formatDay('2026-11-04')))).toHaveLength(2);
    expect(within(drawer).getByText('Subtotal · 6 hours')).toBeInTheDocument();
    expect(within(drawer).getByText('Subtotal · 2 hours')).toBeInTheDocument();
    expect(within(drawer).getAllByText('Site engineer')).toHaveLength(4);
  });

  it('lets a preparer remove one draft source only after confirming the removal', async () => {
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    const remove = within(drawer).getByRole('button', { name: /Remove 5 hours for Engineer One/ });
    expect(remove).toHaveTextContent(/^Remove$/);
    await user.click(remove);
    const confirmation = screen.getByRole('alertdialog', { name: /Remove approved hours/ });
    expect(h.mutations.deselect).not.toHaveBeenCalled();
    expect(confirmation).toHaveTextContent(formatDay('2026-11-03'));
    await user.click(within(confirmation).getByRole('button', { name: /^Remove$/ }));
    await waitFor(() => expect(h.mutations.deselect).toHaveBeenCalledWith({ claimId: 'claim-1', claimSourceId: 'source-row-1' }));
  });

  it('keeps the visible remove label inside its accessible name in Indonesian', async () => {
    const { user } = renderPanel({}, 'id');
    await user.click(await screen.findByRole('button', { name: /Buka klaim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Klaim waktu dan material/ });
    const remove = within(drawer).getByRole('button', { name: /Hapus 5 jam/ });
    expect(remove).toHaveTextContent(/^Hapus$/);
  });

  it('does not offer confirmation when the prepared sign-off no longer matches the claim', async () => {
    h.claims = { ...h.claims, data: { rows: [{ ...claim, signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    h.sources = { ...h.sources, data: { ...h.sources.data, signoffCurrent: false } };
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(screen.queryByRole('button', { name: /Confirm sign-off/ })).not.toBeInTheDocument();
    expect(within(drawer).getByText(/changed after the sign-off was prepared/i)).toBeInTheDocument();
  });

  it('allows the project manager to remove a draft source', async () => {
    h.role = 'Project Manager';
    h.effectiveRole = 'Project Manager';
    h.userId = 'u-pm';
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(within(drawer).getByRole('button', { name: /Remove 5 hours for Engineer One/ })).toBeInTheDocument();
  });

  it('shows a way to prepare the sign-off again after a draft source changes', async () => {
    h.claims = { ...h.claims, data: { rows: [{ ...claim, signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    await user.click(within(drawer).getByRole('button', { name: /Prepare sign-off again/ }));
    const dialog = await screen.findByRole('dialog', { name: /Update client sign-off/ });
    await pickOption(within(dialog).getByRole('combobox', { name: /Evidence document/ }), /Approved timesheet summary/);
    await user.click(within(dialog).getByRole('button', { name: /Prepare sign-off again/ }));
    await waitFor(() => expect(h.mutations.prepare).toHaveBeenCalledWith({ claimId: 'claim-1', documentId: 'doc-1', note: null }));
  });

  it('keeps a released source visible without offering another deselect action', async () => {
    const firstSource = h.sources.data.rows[0] as Record<string, unknown>;
    h.sources = {
      ...h.sources,
      data: { ...h.sources.data, rows: [{ ...firstSource, is_selected: false, person_unit_total: 0 }], truncated: false, totalCount: 1 },
    };
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(within(drawer).getByText('Not selected')).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /Remove .* for Engineer One/ })).not.toBeInTheDocument();
  });

  it('explains released hours once on a withdrawn claim without a zero subtotal', async () => {
    h.claims = { ...h.claims, data: { rows: [{ ...claim, status: 'Withdrawn' }], truncated: false } };
    h.sources = {
      ...h.sources,
      data: { ...h.sources.data, rows: h.sources.data.rows.map((source) => ({ ...(source as Record<string, unknown>), is_selected: false, person_unit_total: 0 })) },
    };
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(within(drawer).getAllByText('Released when the claim was withdrawn')).toHaveLength(1);
    expect(within(drawer).queryByText('Not selected')).not.toBeInTheDocument();
    expect(within(drawer).queryByText('Subtotal · 0 hours')).not.toBeInTheDocument();
    expect(within(drawer).getByText(`${formatDay('2026-11-03')} · 5 hours`)).toBeInTheDocument();
  });

  it('hides source removal after sign-off and while viewing through impersonation', async () => {
    h.claims = { ...h.claims, data: { rows: [{ ...claim, status: 'SignedOff', signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    const signedOff = renderPanel();
    await signedOff.user.click(await screen.findByRole('button', { name: /Open claim/ }));
    let drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(within(drawer).queryByRole('button', { name: /Remove .* for Engineer/ })).not.toBeInTheDocument();
    signedOff.unmount();

    h.claims = { ...h.claims, data: { rows: [claim], truncated: false } };
    h.effectiveRole = 'Project Manager';
    const impersonated = renderPanel();
    await impersonated.user.click(await screen.findByRole('button', { name: /Open claim/ }));
    drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(within(drawer).queryByRole('button', { name: /Remove .* for Engineer/ })).not.toBeInTheDocument();
  });

  it('defaults the assemble period to the organisation calendar date, not UTC', async () => {
    const previousTz = process.env.TZ;
    process.env.TZ = 'Asia/Jakarta';
    setActiveOrgTimezone('Asia/Jakarta');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-03T20:00:00Z') });
    try {
      renderPanel();
      expect(await screen.findByLabelText('To')).toHaveValue('4 Nov 2026');
      expect(screen.getByLabelText('From')).toHaveValue('1 Nov 2026');
    } finally {
      vi.useRealTimers();
      resetActiveLocale();
      if (previousTz === undefined) delete process.env.TZ; else process.env.TZ = previousTz;
    }
  });

  it('lets Finance undo a wrong assignment after a confirmation, and shows people who are no longer active', async () => {
    h.profiles = [profile('u-pm', 'Project manager'), profile('u-fin', 'Finance user')];
    const { user } = renderPanel();
    expect((await screen.findAllByText(/Person no longer active/)).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /Remove .* from Site engineer/ }));
    const dialog = screen.getByRole('alertdialog', { name: /Remove this assignment/ });
    expect(h.mutations.endAssignee).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: /^Remove/ }));
    await waitFor(() => expect(h.mutations.endAssignee).toHaveBeenCalledWith({ projectId: 'p1', assigneeId: 'assignment-1', effectiveTo: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }));
  });

  it('lets Finance end a rate after a confirmation, and shows an ended rate as ended', async () => {
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /End rate/ }));
    const dialog = screen.getByRole('alertdialog', { name: /End this rate/ });
    expect(h.mutations.endRate).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: /End rate/ }));
    await waitFor(() => expect(h.mutations.endRate).toHaveBeenCalledWith({ projectId: 'p1', lineKey: 'labour-1', expectedVersion: 1, effectiveTo: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }));
  });

  it('T5 review: shows an equipment rate line read-only with its machine, rate and standby rate', async () => {
    h.rates = { ...h.rates, data: { rows: [rate, equipmentRate], truncated: false } };
    renderPanel();
    const row = (await screen.findByText('Excavator hire')).closest('li') as HTMLElement;
    expect(within(row).getByText('Equipment')).toBeInTheDocument();
    expect(within(row).getByText('Excavator 01')).toBeInTheDocument();
    expect(row).toHaveTextContent('800,000');
    expect(row).toHaveTextContent('Standby');
    expect(row).toHaveTextContent('200,000');
    expect(within(row).queryByRole('button', { name: /Edit rate/ })).not.toBeInTheDocument();
    expect(within(row).queryByText('Not assigned yet')).not.toBeInTheDocument();
    expect(within(row).getByRole('button', { name: /End rate/ })).toBeInTheDocument();
  });

  it('T5 review: mapping an equipment row sends its own kind, machine and standby rate, never labour', async () => {
    h.rates = { ...h.rates, data: { rows: [equipmentRate], truncated: false } };
    h.loadItems = vi.fn(async () => [{ value: 'ITEM-EXC', label: 'ITEM-EXC', sub: 'Excavator hire' }]);
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Accept proposed (1)' }));
    await waitFor(() => expect(h.mutations.saveRate).toHaveBeenCalledTimes(1));
    expect(h.mutations.saveRate).toHaveBeenCalledWith([expect.objectContaining({
      line_key: 'equip-1', expected_version: 2, kind: 'equipment', asset_id: 'asset-1', standby_rate: 200000,
      rate: 800000, unit: 'hour', sales_item_code: 'ITEM-EXC',
    })]);
  });

  it('T5 review: mapping all proposed items keeps each line its own kind, so one equipment line cannot fail the batch', async () => {
    h.rates = { ...h.rates, data: { rows: [rate, equipmentRate], truncated: false } };
    h.loadItems = vi.fn(async () => [
      { value: 'ITEM-LAB', label: 'ITEM-LAB', sub: 'Site engineer' },
      { value: 'ITEM-EXC', label: 'ITEM-EXC', sub: 'Excavator hire' },
    ]);
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Accept proposed (2)' }));
    await waitFor(() => expect(h.mutations.saveRate).toHaveBeenCalledTimes(1));
    const sent = h.mutations.saveRate.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(sent.map((line) => [line.line_key, line.kind, line.asset_id ?? null])).toEqual([
      ['labour-1', 'labour', null], ['equip-1', 'equipment', 'asset-1'],
    ]);
    expect(sent[0]).not.toHaveProperty('standby_rate');
  });

  it('T5 review: a clearing of an equipment sales item keeps the machine too', async () => {
    h.rates = { ...h.rates, data: { rows: [{ ...equipmentRate, sales_item_code: 'ITEM-EXC' }], truncated: false } };
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Clear/ }));
    await waitFor(() => expect(h.mutations.saveRate).toHaveBeenCalledWith([expect.objectContaining({
      kind: 'equipment', asset_id: 'asset-1', standby_rate: 200000, sales_item_code: null,
    })]));
  });

  it('searches past the initial rate options and assigns the selected labour key and unit', async () => {
    const later = { ...rate, id: 'later-version', line_key: 'later-line', label: 'Zeta technician', unit: 'day' };
    h.rates = { ...h.rates, data: { rows: [
      ...Array.from({ length: 110 }, (_, index) => ({ ...rate, id: `rate-${index}`, line_key: `labour-${index}`, label: `Labour ${index}` })),
      equipmentRate, later,
    ], truncated: false } };
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Assign person' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Assign a person to a rate' }));
    const picker = dialog.getByRole('combobox', { name: 'Rate line' });
    expect(picker).not.toBeInstanceOf(HTMLSelectElement);
    await user.click(picker);
    const popup = within(await screen.findByRole('dialog', { name: 'Rate line' }));
    const search = popup.getByRole('combobox', { name: /^search /i });
    await user.click(search);
    await user.paste('Excavator');
    expect(popup.queryByRole('option', { name: /Excavator hire/ })).not.toBeInTheDocument();
    await user.clear(search);
    await user.paste('Zeta');
    await user.click(await popup.findByRole('option', { name: 'Zeta technician · day' }));
    expect(picker).toHaveTextContent('Zeta technician · day');
    await user.click(dialog.getByRole('combobox', { name: 'Person' }));
    await user.click(await screen.findByRole('option', { name: 'Site engineer' }));
    await user.click(dialog.getByRole('button', { name: 'Assign person' }));
    expect(h.mutations.assign).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1', lineKey: 'later-line', userId: 'u-engineer', to: null }));
  });

  it('T5 review: unrated equipment names its machine and a standby claim line says standby', async () => {
    h.preview = { ...h.preview, data: { rows: [
      { ...unrated, kind: 'equipment', basis: 'standby', user_id: null, asset_id: 'asset-1', asset_name: 'Excavator 01', unrated_reason: 'no_standby_rate', units: 6 },
    ], truncated: false } };
    h.claims = { ...h.claims, data: { rows: [{ ...claim, lines: [{ lineKey: 'equip-1', rateVersion: 1, kind: 'equipment', basis: 'standby', label: 'Excavator hire', unit: 'hour', units: 6, rate: 200000, amount: 1200000 }] }], truncated: false } };
    h.sources = { ...h.sources, data: { rows: [
      { id: 'source-eq-1', entry_id: 'usage-1', entry_date: '2026-11-03', person_id: null, person_name: null, asset_id: 'asset-1', asset_name: 'Excavator 01', basis: 'standby', units: 6, unit: 'hour', line_label: 'Excavator hire', is_selected: true, person_unit_total: 6 },
    ], truncated: false, totalCount: 1, signoffCurrent: true } };
    const { user } = renderPanel();
    const unratedList = (await screen.findByRole('heading', { name: /Unrated/ })).parentElement as HTMLElement;
    expect(unratedList).toHaveTextContent('Excavator 01');
    expect(unratedList).toHaveTextContent('No standby rate');
    expect(unratedList).not.toHaveTextContent('Person not identified');
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(within(drawer).getByRole('heading', { name: 'Excavator 01' })).toBeInTheDocument();
    expect(drawer).toHaveTextContent('Excavator hire (standby)');
  });

  it('marks an ended rate and hides its edit and end actions', async () => {
    h.rates = { ...h.rates, data: { rows: [{ ...rate, effective_to: '2026-10-31' }], truncated: false } };
    renderPanel();
    expect(await screen.findByText(/Ended/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /End rate/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit rate/ })).not.toBeInTheDocument();
  });

  it('keeps remove and end actions away from people who cannot manage rates', async () => {
    h.role = 'Project Manager';
    h.effectiveRole = 'Project Manager';
    h.userId = 'u-pm';
    renderPanel();
    expect(await screen.findByText('Rate card')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /End rate|Remove/ })).not.toBeInTheDocument();
  });

  it('renders nothing for a read-only viewer when the project has no rates and no claims', async () => {
    h.role = 'Executive';
    h.effectiveRole = 'Executive';
    h.userId = 'u-exec';
    h.rates = { ...h.rates, data: { rows: [], truncated: false } };
    h.claims = { ...h.claims, data: { rows: [], truncated: false } };
    const { container } = renderPanel();
    expect(screen.queryByText('Rate card')).not.toBeInTheDocument();
    expect(container.querySelector('main')).toBeEmptyDOMElement();
  });

  it('says a rate has nobody assigned in a plain phrase', async () => {
    h.assignees = { ...h.assignees, data: { rows: [], truncated: false } };
    renderPanel();
    expect(await screen.findByText('Not assigned yet')).toBeInTheDocument();
    expect(screen.queryByText(/Assigned to/)).not.toBeInTheDocument();
  });

  it('shows one error, not two, when the rate card itself cannot load', async () => {
    h.rates = { ...h.rates, isError: true, isPending: false };
    h.assignees = { ...h.assignees, isError: true, isPending: false };
    renderPanel();
    expect(await screen.findByText(/The rate card could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByText(/Rate assignments could not be loaded/)).not.toBeInTheDocument();
  });

  it('explains in the claim detail why a prepared claim is waiting', async () => {
    h.claims = { ...h.claims, data: { rows: [{ ...claim, signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    h.role = 'Project Manager';
    h.effectiveRole = 'Project Manager';
    h.userId = 'u-pm';
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /Open claim/ }));
    const drawer = await screen.findByRole('dialog', { name: /Time-and-materials claim/ });
    expect(within(drawer).getByText('Awaiting confirmation')).toBeInTheDocument();
    expect(within(drawer).getByText(/different user must confirm/i)).toBeInTheDocument();
  });

  it('shows which invoice a signed-off claim already has instead of staying silent', async () => {
    h.claims = { ...h.claims, data: { rows: [{ ...claim, status: 'SignedOff', signoff_prepared_by: 'u-pm', document_id: 'doc-1' }], truncated: false } };
    renderPanel({ canCreateInvoice: () => false, invoiceNumberFor: () => 'INV-0042' });
    const claims = await screen.findByRole('region', { name: /Time-and-materials claims/ });
    expect(within(claims).getByText(/Invoiced · INV-0042/)).toBeInTheDocument();
    expect(within(claims).queryByRole('button', { name: /Create invoice/ })).not.toBeInTheDocument();
  });
});

it.each([["id-ID", "1.000", 1000], ["id-ID", "1.000,50", 1000.5], ["en-US", "1,000.50", 1000.5]] as const)("saves a grouped labour rate in %s: %s", async (numberLocale, input, expected) => {
 setActiveLocale({ locale: numberLocale === "id-ID" ? "id" : "en", numberLocale, timezone: "Asia/Jakarta" });
 const { user } = renderPanel();
 await user.click(screen.getByRole("button", { name: "Add rate" }));
 const dialog = screen.getByRole("dialog", { name: "Add labour rate" });
 await user.type(within(dialog).getByLabelText(/Role or work description/), "Field technician");
 await user.type(within(dialog).getByLabelText(/Rate per hour/), input);
 await user.click(within(dialog).getByRole("button", { name: "Save rate" }));
 await waitFor(() => expect(h.mutations.saveRate).toHaveBeenCalledWith(expect.objectContaining({ rate: expected })));
 resetActiveLocale();
});

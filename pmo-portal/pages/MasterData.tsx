import { InsetSection } from '@/src/components/blocks/RecordSection';
/** FR-ODC-111: the Odoo directory pages: items, units, warehouses and locations, cost accounts, and (Admin, Executive, Finance) accounts and taxes, read from PMO's mirror. */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams, Link } from 'react-router';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { Tabs } from '@/src/components/blocks/Tabs';
import { ListPage } from '@/src/components/templates/ListPage';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useMasterRecords, useMasterSummary, useOdooConnection } from '@/src/hooks/useOdoo';
import type { DirectoryKind, MasterRecord } from '@/src/lib/repositories/types';
import { OdooConnectionBanner } from '@/src/components/integrations/odoo/OdooConnectionBanner';
import { OdooWarehouseDefault } from '@/src/components/integrations/odoo/OdooWarehouseDefault';
import { useOdooCan } from '@/src/components/integrations/odoo/useOdooCan';
import { missingForKind } from '@/src/lib/adapterSeam/odoo/kinds';
import { formatDay, formatPercent } from '@/src/lib/format';

import { DataTable, SearchMini, type Column } from '@/src/components/templates/table';
import { SettledText } from '@/src/components/templates/table/SettledText';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { usePageSize } from '@/src/hooks/usePageSize';
const PAGE_SIZE = 50;
const LOCATION_CAP = 1000;   // the platform's max rows per read; more than this for one page of warehouses shows a notice
type PageKind = Exclude<DirectoryKind, 'location'>;
const KINDS: PageKind[] = ['product', 'uom', 'warehouse', 'analytic_account', 'account', 'tax'];
const FINANCIAL: PageKind[] = ['account', 'tax'];

export default function MasterDataPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const may = useOdooCan();
  const { kind: param } = useParams();
  const kind = KINDS.includes(param as PageKind) ? (param as PageKind) : null;
  // #2078: the search, page and Show inactive live in the address; defaults stay out of it.
  const { values, setFilters } = useUrlFilters(['q', 'page', 'inactive']);
  const search = values.q.trim();
  const page = parsePageParam(values.page);
  const setPage = (next: number, options?: { replace?: boolean }) => setFilters({ page: next > 1 ? String(next) : '' }, options);
  const [pageSize, setPageSize] = usePageSize(PAGE_SIZE);
  const includeInactive = values.inactive === '1';

  const conn = useOdooConnection(true, { poll: false }).data;
  // The mirror read runs whatever the connection state, as on dev: a disconnected org still holds its last-synced rows (see the report's carve-out evidence).
  const connected = conn?.status === 'active' && conn.activated;
  const readable = !conn || connected;
  const blocked = kind && FINANCIAL.includes(kind) && !may.viewFinancialDirectory;
  const reasons = kind && conn?.capabilities ? missingForKind(kind, conn.capabilities.missing ?? []) : [];
  const enabled = Boolean(kind) && !blocked && reasons.length === 0;
  const isWarehouses = kind === 'warehouse';
  const list = useMasterRecords({ kind: kind ?? 'product', search: search || undefined, page, pageSize: pageSize, includeInactive }, enabled);
  useClampPage(page, list.isPlaceholderData ? undefined : list.data?.total, pageSize, setPage);
  const rows = useMemo(() => list.data?.rows ?? [], [list.data]);
  // Units name the unit column of items and the parent of units; locations nest under warehouses. Both are read for the visible page only, so nothing is cut off by a row cap.
  const unitIds = useMemo(() => [...new Set(rows.map((r) => (kind === 'uom' ? r.parent_external_id : r.attrs.uom_id)).filter((v): v is string => typeof v === 'string' && v !== ''))], [rows, kind]);
  const units = useMasterRecords({ kind: 'uom', page: 1, pageSize: Math.max(unitIds.length, 1), includeInactive: true, externalIds: unitIds }, enabled && (kind === 'product' || kind === 'uom') && unitIds.length > 0);
  const warehouseIds = useMemo(() => (isWarehouses ? rows.map((r) => r.external_id) : []), [rows, isWarehouses]);
  const locations = useMasterRecords({ kind: 'location', page: 1, pageSize: LOCATION_CAP, warehouseIds }, enabled && isWarehouses && warehouseIds.length > 0 && missingForKind('location', conn?.capabilities?.missing ?? []).length === 0);
  const summary = useMasterSummary(kind ?? 'product', enabled);

  const unitName = useMemo(() => new Map((units.data?.rows ?? []).map((u) => [u.external_id, u.name])), [units.data]);
  const total = list.data?.total ?? 0;
  // A disconnected page with nothing mirrored is the banner's whole state (an unread directory is never "0"); last-synced rows still show.
  const showList = readable || rows.length > 0;
  // A disconnected mirror remains readable, but its count can be stale or internally inconsistent; leave it unnamed.
  const count = connected && list.data ? list.data.total : undefined;

  if (!kind) return <Navigate to="/master-data/product" replace />;
  if (blocked) return <AccessDenied onBack={() => navigate('/')} />;

  const tabLabels: Record<PageKind, string> = { product: t('administration:odoo.master.items', 'Items'), uom: t('administration:odoo.master.units', 'Units'), warehouse: t('administration:odoo.master.warehouses', 'Warehouses and locations'),
      analytic_account: t('administration:odoo.master.costAccounts', 'Cost accounts'), account: t('administration:odoo.master.accounts', 'Accounts'), tax: t('administration:odoo.master.taxes', 'Taxes'),
  };
  const tabs = KINDS.filter((k) => !FINANCIAL.includes(k) || may.viewFinancialDirectory).map((k) => ({ value: k, label: tabLabels[k] }));

  const status = (r: MasterRecord) => r.tombstoned_at
    ? <StatusPill record="masterRecord" state="DeletedInOdoo">{t('administration:odoo.master.deleted', 'Deleted in Odoo')}</StatusPill>
    : r.active ? <StatusPill record="masterRecord" state="Active">{t('administration:odoo.master.active', 'Active')}</StatusPill> : <StatusPill record="masterRecord" state="Inactive">{t('administration:odoo.master.inactive', 'Inactive')}</StatusPill>;
  const text = (v: unknown) => (v == null || v === '' ? '—' : String(v));
  const code: Column<MasterRecord> = { key: 'code', header: t('administration:odoo.master.code', 'Code'), cell: (r) => text(r.code), kind: 'text' };
  const name: Column<MasterRecord> = { key: 'name', header: t('administration:odoo.master.name', 'Name'), cell: (r) => r.name, rowHeader: true };
  const st: Column<MasterRecord> = { key: 'status', header: t('administration:odoo.master.status', 'Status'), cell: status };
  const columns: Record<PageKind, Column<MasterRecord>[]> = {
    product: [code, name,
      { key: 'unit', header: t('administration:odoo.master.unit', 'Unit'), cell: (r) => unitName.get(String(r.attrs.uom_id)) ?? text(r.attrs.uom_id) },
      { key: 'use', header: t('administration:odoo.master.use', 'Use'), cell: (r) => [r.attrs.purchasable ? t('administration:odoo.master.purchasable', 'Purchasable') : null, r.attrs.sellable ? t('administration:odoo.master.sellable', 'Sellable') : null].filter(Boolean).join(', ') || '—' }, st],
    uom: [name,
      { key: 'factor', header: t('administration:odoo.master.factor', 'Factor'), cell: (r) => text(r.attrs.relative_factor), align: 'num' },
      { key: 'parent', header: t('administration:odoo.master.parentUnit', 'Relative to'), cell: (r) => (r.parent_external_id ? unitName.get(r.parent_external_id) ?? r.parent_external_id : '—') }, st],
    warehouse: [code, name, st],
    analytic_account: [code, name, st],
    account: [code, name, { key: 'type', header: t('administration:odoo.master.accountType', 'Type'), cell: (r) => text(r.attrs.account_type) }, st],
    tax: [name, { key: 'rate', header: t('administration:odoo.master.rate', 'Rate'), cell: (r) => (typeof r.attrs.amount === 'number' ? formatPercent(r.attrs.amount / 100, 1) : '—'), align: 'num' },
      { key: 'use', header: t('administration:odoo.master.taxUse', 'Applies to'), cell: (r) => text(r.attrs.use) }, st],
  };

  const asOf = summary.data?.asOf ?? rows.map((r) => r.as_of).sort().at(-1) ?? null;
  const state = list.isPending ? 'loading' : list.isError ? 'error' : rows.length === 0 ? 'empty' : undefined;
  const locs = locations.data?.rows ?? [];
  const locationsCut = (locations.data?.total ?? 0) > locs.length;

  return (
    <ListPage
      // With the tabs hidden (not connected), the title still names the directory the link opened.
      title={showList ? t('administration:odoo.master.title', 'Odoo directories') : `${t('administration:odoo.master.title', 'Odoo directories')} · ${tabLabels[kind]}`}
      count={count}
      // The pager block under the list (#3478): one footer, padded like every list.
      // The page size write also returns to page 1; a second write in the same event would drop it.
      pagination={{ page, pageSize: pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
      paginationTotal={total}
      // A server page holds PAGE_SIZE rows, except the last one (the range the old pager read).
      paginationShown={Math.max(0, Math.min(pageSize, total - (page - 1) * pageSize))}
      sectionNavigation={showList ? (
        <Tabs kind="section" items={tabs} value={kind} onChange={(k) => navigate(`/master-data/${k}${includeInactive ? '?inactive=1' : ''}`)} ariaLabel={t('administration:odoo.master.tabs', 'Directories')} idBase="odoo-master" />
      ) : undefined}
      banner={conn && (
        <OdooConnectionBanner connection={conn.connection} binding={{ status: conn.status, activated: conn.activated }}>
          {!readable && (
            <>
              <p className="min-w-0 text-muted-foreground">{t('administration:odoo.master.connectContents', 'After connecting: items, units, warehouses, cost accounts, accounts, and taxes.')}</p>
              <Link to="/administration/integrations" className="touch-target inline-flex min-h-[var(--control-height)] items-center rounded-sm font-medium text-primary-text underline underline-offset-2 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                {t('administration:odoo.master.connect', 'Connect Odoo')}
              </Link>
            </>
          )}
        </OdooConnectionBanner>
      )}
    >
      {showList && (
        <>
          <div className="flex justify-end py-1.5">
            <div className="w-full shrink-0 sm:w-56">
              <SettledText key={kind} delayMs={300} value={values.q} onSettled={(q) => setFilters({ q, page: '' }, { replace: true })}>{(typed, setTyped) => (
                <SearchMini aria-label={t('administration:odoo.master.search', 'Search code or name')} placeholder={t('administration:odoo.master.search', 'Search code or name')} value={typed} onChange={(e) => setTyped(e.target.value)} type="search" />
              )}</SettledText>
            </div>
          </div>

          <div role="tabpanel" id={tabPanelId('odoo-master', kind)} aria-labelledby={tabId('odoo-master', kind)}>
            {reasons.length > 0 ? (
              <StatusNotice tone="warning" density="roomy" layout="row" foreground role="status" className="mt-3">
                <Icon name="alert" className="mt-px size-[17px] shrink-0" aria-hidden="true" />
                <div>
                  <div className="font-semibold">{t('administration:odoo.master.unavailable', 'Odoo is missing an app this list needs')}</div>
                  <div className="text-muted-foreground">{t('administration:odoo.master.unavailableWhy', 'Missing: {{missing}}. Install or allow it in Odoo, then Re-check on the Integrations page.', { missing: reasons.join(', ') })}</div>
                </div>
              </StatusNotice>
            ) : (
              <>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-control text-muted-foreground">
                  {/* Counts only once known (an unread summary is not "0"); the toggle only when there is something to show. */}
                  {summary.data && (summary.data.inactive > 0 || summary.data.tombstoned > 0) && (
                    <>
                      <span>{t('administration:odoo.master.hidden', '{{inactive}} inactive · {{deleted}} deleted in Odoo', { inactive: summary.data.inactive, deleted: summary.data.tombstoned })}</span>
                      <label className="inline-flex min-h-11 items-center gap-1.5">
                        <input type="checkbox" checked={includeInactive} onChange={(e) => setFilters({ inactive: e.target.checked ? '1' : '', page: '' })} />
                        {t('administration:odoo.master.showInactive', 'Show inactive and deleted')}
                      </label>
                    </>
                  )}
                  {asOf && <span>{t('administration:odoo.master.asOf', 'As of {{when}}', { when: formatDay(asOf) })}</span>}
                </div>

                {isWarehouses && <div className="mt-3"><OdooWarehouseDefault /></div>}

                {isWarehouses && state === undefined ? (
                  <div className="mt-3 space-y-3">
                    {locationsCut && <p role="status" className="text-control text-muted-foreground">{t('administration:odoo.master.locationsCut', 'Some locations are not shown.')}</p>}
                    {rows.map((w) => (
                      <InsetSection key={w.id} variant="surface" compact role="group" aria-label={`${w.name}${w.code ? ` (${w.code})` : ''}`}>
                        <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">{w.name}{w.code && <span className="record-id">{w.code}</span>}{status(w)}</h2>
                        <ul className="mt-2 divide-y divide-border text-sm">
                          {locs.filter((l) => l.attrs.warehouse_id === w.external_id).map((l) => (
                            <li key={l.id} className="flex items-center justify-between gap-3 py-1.5"><span className="min-w-0 break-words">{l.name}</span><span className="text-control text-muted-foreground">{text(l.attrs.usage)}</span></li>
                          ))}
                        </ul>
                      </InsetSection>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3">
                    <DataTable<MasterRecord> rows={rows} columns={columns[kind]} rowKey={(r) => r.id} tableId={`masterdata-${kind}`} state={state} accessibleName={tabs.find((x) => x.value === kind)?.label}
                      emptyTitle={t('administration:odoo.master.empty', 'Nothing here yet')}
                      errorTitle={t('administration:odoo.master.error', 'This list could not be loaded.')} onRetry={() => void list.refetch()} />
                  </div>
                )}

              </>
        )}
          </div>
        </>
      )}
    </ListPage>
  );
}

import { IndividualDecisionNotice } from '@/src/components/blocks/IndividualDecisionNotice';
import React, { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { Tabs } from '@/src/components/blocks/Tabs';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ListPage } from '@/src/components/templates/ListPage';
import { WindowPaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { parsePageParam } from '@/src/hooks/usePageParam';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, type ComboboxOption, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { ExportAllButton } from '@/src/components/export';
import { readEveryWindow } from '@/src/lib/export';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { can } from '@/src/auth/policy';
import { usePermission } from '@/src/auth/usePermission';
import { useVendorOptions } from '@/src/hooks/useFkOptions';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useCertificateMutations, useCertificates, useRateLines } from '@/src/hooks/useSubcontractCertificates';
import { useSubcontractPoById, useSubcontractPoSearch } from '@/src/hooks/useSubcontractPoSearch';
import { repositories } from '@/src/lib/repositories';
import { useQuery } from '@tanstack/react-query';
import { formatCurrencyCents, formatMonthYearShort, parseTypedMoneyAtScale } from '@/src/lib/format';
import { useCertificateErrorText } from './useCertificateErrorText';
import { CERTIFICATE_PAGE_SIZE, type CertificateRow, type CertificateStatus, type RateLineRow, type SubcontractPoOption } from '@/src/lib/db/subcontractCertificates';
import { monthInputToIso } from '@/src/lib/reports/months';
import { STATUSES } from './certificateUi';
import {
  certificateColumns, certificateGroupOf, certificateGroupOptions, certificateViewOptions,
} from './list/certificateListConfig';

import { DataTable, type Column } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
type View = 'certificates' | 'rates';

const poLabel = (p: SubcontractPoOption) => `${p.po_number ?? p.po_id.slice(0, 8)} · ${p.title}`;
const toPoOption = (p: SubcontractPoOption): ComboboxOption => ({ value: p.po_id, label: poLabel(p) });

/** Server-searched subcontract purchase-order picker, copied from ProjectSearchField (#3553): remembered choice, id lookup, required stays clearless. */
const PoSearchField: React.FC<{
  label: React.ReactNode;
  value: string;
  selected?: SubcontractPoOption | null;
  onChange: (poId: string, po: SubcontractPoOption | null) => void;
  projectIds?: readonly string[];
  disabled?: boolean;
  required?: boolean;
}> = ({ label, value, selected, onChange, projectIds, disabled, required }) => {
  const { t } = useTranslation('subcontractCertificates');
  const orgId = useAuth().currentUser?.org_id;
  const search = useSubcontractPoSearch({ projectIds });
  const options = useMemo(() => search.rows.map(toPoOption), [search.rows]);
  // The choice just made is remembered here (per org and id), so a parent that keeps only the id never shows it blank
  // and never needs a second read to name it. It survives search text changes because it is not read from the list.
  const [remembered, setRemembered] = useState<{ orgId: string | undefined; choice: SubcontractPoOption } | null>(null);
  const mine = remembered && remembered.orgId === orgId && remembered.choice.po_id === value ? remembered.choice : null;
  const saved = value && selected && selected.po_id === value ? selected : null;
  const known = saved ?? mine;
  // Only a value nobody has named yet (a link or a saved record) is looked up: one bounded read of that PO.
  const lookup = useSubcontractPoById(value || undefined, Boolean(value) && !known);
  const named = known ?? lookup.data ?? null;
  const lookupState = !value || named ? null : lookup.isError ? 'error' : lookup.data === null ? 'missing' : 'pending';
  const selectedOption: ComboboxOption | null = named ? toPoOption(named)
    : lookupState ? { value, label: lookupState === 'pending' ? t('subcontractCertificates:poSearch.loadingName', 'Loading purchase order…') : lookupState === 'missing' ? t('subcontractCertificates:poSearch.missing', 'Purchase order not available') : t('subcontractCertificates:poSearch.nameError', 'Purchase order name not loaded') }
    : null;
  const retry = lookupState === 'error'
    ? <span role="status">{t('subcontractCertificates:poSearch.nameErrorHelp', "This purchase order's name could not be loaded.")}{' '}
        <button type="button" disabled={lookup.isFetching} onClick={() => { if (!lookup.isFetching) void lookup.refetch(); }} className="font-semibold text-primary-text">{t('subcontractCertificates:poSearch.retry', 'Retry')}</button></span>
    : undefined;
  return (
    <Combobox
      searchSurface="purchase-order-picker"
      module="procurement"
      label={label}
      value={value || null}
      selectedOption={selectedOption}
      onChange={(v) => { const row = search.rows.find((r) => r.po_id === v) ?? null; if (row) setRemembered({ orgId, choice: row }); onChange(v, row); }}
      required={required}
      clearable={!required}
      onClear={() => { setRemembered(null); onChange('', null); }}
      disabled={disabled}
      helper={retry}
      placeholder={t('subcontractCertificates:choosePo', 'Choose a purchase order')}
      searchPlaceholder={t('subcontractCertificates:poSearch.placeholder', 'Search by purchase order number or title')}
      noun="purchase order"
      serverSearch={{
        options,
        status: search.status,
        onQueryChange: search.onQueryChange,
        onOpenChange: search.onOpenChange,
        onRetry: search.onRetry,
        hasMore: search.hasMore,
        onLoadMore: search.onLoadMore,
        moreLabel: t('subcontractCertificates:poSearch.more', 'Show more purchase orders'),
        announcement: search.status === 'ready' ? t('subcontractCertificates:poSearch.found', { count: options.length, defaultValue_one: '{{count}} purchase order found', defaultValue_other: '{{count}} purchase orders found' }) : undefined,
      }}
    />
  );
};

/** New certificate: a subcontract purchase order and a calendar month. The server derives everything else. */
const NewCertificateModal: React.FC<{
  onClose: () => void;
  projectIds?: readonly string[];
  canPreparePo: (po: SubcontractPoOption) => boolean;
  isLoading?: boolean;
  isError?: boolean;
}> = ({ onClose, projectIds, canPreparePo, isLoading, isError }) => {
  const { t } = useTranslation('subcontractCertificates');
  const { toast } = useToast();
  const navigate = useNavigate();
  const { prepare } = useCertificateMutations();
  const errorText = useCertificateErrorText();
  const [poId, setPoId] = useState('');
  const [chosenPo, setChosenPo] = useState<SubcontractPoOption | null>(null);
  const [month, setMonth] = useState('');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  const lawfulChoice = Boolean(chosenPo && canPreparePo(chosenPo));
  const valid = Boolean(poId && monthInputToIso(month) && lawfulChoice && !isLoading && !isError);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const start = monthInputToIso(month);
    if (!poId || !start || !lawfulChoice || isLoading || isError) return;
    prepare.mutate({ poId, periodStart: start }, {
      onSuccess: (id) => { toast(t('subcontractCertificates:created', 'Certificate prepared'), undefined, 'success'); onClose(); navigate(`/subcontract-certificates/${id}`); },
      onError: (err) => setSubmitError({ headline: t('subcontractCertificates:notSaved', 'Not saved'), detail: errorText(err) }),
    });
  };
  return (
    <EntityFormModal open title={t('subcontractCertificates:newTitle', 'New certificate')} submitLabel={t('subcontractCertificates:prepare', 'Prepare certificate')}
      onSubmit={submit} onClose={onClose} loading={prepare.isPending || isLoading} dirty={Boolean(poId || month)} submitDisabled={!valid} submitError={submitError}>
      <FormGrid>
        <PoSearchField label={t('subcontractCertificates:po', 'Subcontract purchase order')} required value={poId} selected={chosenPo}
          projectIds={projectIds}
          onChange={(id, po) => { setPoId(id); setChosenPo(po); }} />
        <TextField label={t('subcontractCertificates:month', 'Month')} required type="month" value={month} onChange={setMonth} />
      </FormGrid>
    </EntityFormModal>
  );
};

/** Add or change a rate from a month (FR-SPC-001/002): the previous open line ends the day before. */
const RateModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation('subcontractCertificates');
  const { toast } = useToast();
  const { setRate } = useCertificateMutations();
  const errorText = useCertificateErrorText();
  const [poId, setPoId] = useState('');
  const [po, setPo] = useState<SubcontractPoOption | null>(null);
  const [boqItemId, setBoqItemId] = useState('');
  const [rate, setRateValue] = useState('');
  const [month, setMonth] = useState('');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const position = useQuery({
    queryKey: ['subcontract-certificates', 'po-items', poId],
    queryFn: () => repositories.subcontracts.getPoPosition(poId),
    enabled: Boolean(poId),
  });
  const item = (position.data ?? []).find((r) => r.boq_item_id === boqItemId);
  const itemOptions = (position.data ?? []).map((r) => ({ value: r.boq_item_id, label: `${r.item_code} · ${r.description}` }));
  const amount = parseTypedMoneyAtScale(rate, 2); // numeric(14,2), read in the viewer's number convention
  const [rateSeen, setRateSeen] = useState(false);
  const valid = Boolean(po?.vendor_id && item && monthInputToIso(month) && amount !== null && amount >= 0);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const start = monthInputToIso(month);
    if (!po?.vendor_id || !item || !start) return;
    setRate.mutate({ vendorId: po.vendor_id, boqItemId: item.boq_item_id, unit: item.unit, rate: amount as number, currency: po.currency, effectiveFrom: start }, {
      onSuccess: () => { toast(t('subcontractCertificates:rateSaved', 'Rate saved'), undefined, 'success'); onClose(); },
      onError: (err) => setSubmitError({ headline: t('subcontractCertificates:notSaved', 'Not saved'), detail: errorText(err) }),
    });
  };
  return (
    <EntityFormModal open title={t('subcontractCertificates:rateTitle', 'Set a rate')} submitLabel={t('subcontractCertificates:saveRate', 'Save rate')}
      onSubmit={submit} onClose={onClose} loading={setRate.isPending} dirty={Boolean(poId || boqItemId || rate || month)} submitDisabled={!valid} submitError={submitError}>
      <FormGrid>
        <PoSearchField label={t('subcontractCertificates:po', 'Subcontract purchase order')} required value={poId} selected={po}
          onChange={(id, chosen) => { setPoId(id); setPo(chosen); setBoqItemId(''); }} />
        <Combobox searchSurface="contract-line-picker" module="procurement" label={t('subcontractCertificates:item', 'Contract item')} required noun="item" value={boqItemId || null} disabled={!poId}
          placeholder={t('subcontractCertificates:chooseItem', 'Choose an item')} selectedOption={itemOptions.find((o) => o.value === boqItemId) ?? null}
          statusOverride={poId && position.isPending ? 'loading' : position.isError ? 'error' : undefined} onRetry={() => void position.refetch()}
          loadOptions={() => Promise.resolve(itemOptions)} onChange={setBoqItemId} />
        <TextField label={t('subcontractCertificates:rate', 'Rate')} required inputMode="decimal" value={rate} onChange={setRateValue} onBlur={() => setRateSeen(true)}
          error={rateSeen && rate.trim() !== '' && amount === null ? t('subcontractCertificates:rateInvalid', "Enter a rate in your number format, with at most 2 decimals.") : undefined}
          helper={item ? t('subcontractCertificates:rateHelper', { defaultValue: 'Per {{unit}}, {{currency}}. The purchase order rate is {{po}}.', unit: item.unit, currency: po?.currency ?? '', po: item.rate }) : undefined} />
        <TextField label={t('subcontractCertificates:effectiveFrom', 'From month')} required type="month" value={month} onChange={setMonth} />
      </FormGrid>
    </EntityFormModal>
  );
};

export interface CertificatesSlice {
  /** The certificates read the tab renders; owned by the page so its Export & import menu shares it. */
  rows: CertificateRow[];
  hasMore: boolean;
  isPending: boolean;
  isError: boolean;
  refetch: () => void;
  status: CertificateStatus | '';
  onStatus: (next: CertificateStatus | '') => void;
  offset: number;
  onOffset: (next: number) => void;
  pageSize: number;
  onPageSize: (next: number) => void;
  columns: Column<CertificateRow>[];
  vendorName: Map<string, string>;
}

const CertificateList: React.FC<{ onNew: () => void; canPrepare: boolean; slice: CertificatesSlice }> = ({ onNew, canPrepare, slice }) => {
  const navigate = useNavigate();
  const { t } = useTranslation('subcontractCertificates');
  const { rows, hasMore, isPending, isError, refetch, status, onStatus, offset, onOffset, pageSize, onPageSize, columns, vendorName } = slice;
  // The certificates tab's one description (columns, status pills, group options) — the block's toolbar and
  // this table read the same module (#3284 phase B).
  const userId = useAuth().currentUser?.id ?? null;
  const columnVisibility = useColumnVisibility('subcontractCertificates', columns, userId ?? undefined);
  const [groupMode, setGroupMode] = useState('none');
  if (isPending) return <ListState variant="loading" rows={5} />;
  if (isError) return <ListState variant="error" title={t('subcontractCertificates:error', 'Certificates could not be loaded.')} onRetry={() => void refetch()} />;
  // The read is 50 rows and `hasMore` with no exact total, so "Showing n of N" only speaks when
  // the page in hand IS the whole list; while more pages exist the pager carries the continuation.
  // The payable total of the certificates in hand, one line per currency (a total never mixes currencies).
  const totalByCurrency = new Map<string, number>();
  for (const r of rows) if (r.net !== null) totalByCurrency.set(r.currency, (totalByCurrency.get(r.currency) ?? 0) + r.net);
  const totals = [...totalByCurrency.entries()];
  return (
    <ListPage
      // The tabs above already name the list; the block draws only the toolbar and the body here.
      title={t('subcontractCertificates:tabs.certificates', 'Certificates')}
      hideHeader
      viewsConfig={{
        options: certificateViewOptions(t),
        value: status,
        onChange: (next) => onStatus(next as CertificateStatus | ''),
        ariaLabel: t('subcontractCertificates:filter.status', 'Status'),
        semantics: 'toggle',
      }}
      groupConfig={{
        label: t('subcontractCertificates:groupBy', { defaultValue: 'Group by' }),
        value: groupMode,
        onChange: (next) => setGroupMode(next),
        options: certificateGroupOptions(t),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      mobileToolbarTestId="spc-certificates-mobile-toolbar"
      desktopToolbarTestId="spc-certificates-toolbar-row"
      mobileCountTestId="spc-certificates-mobile-count"
      // The file holds every certificate of the current status, read page by page when Export is chosen; a page that fails fails the export.
      exportImport={{
        content: (
          <ExportAllButton
            fetchRows={() => readEveryWindow((i) => repositories.subcontractCertificates.list({ status, offset: i * 200, pageSize: 200 }))}
            hasRows={rows.length > 0}
            columns={columns}
            entity={t('subcontractCertificates:title', 'Progress certificates')}
          />
        ),
      }}
    >
      {rows.length > 0 && <IndividualDecisionNotice />}
      {rows.length === 0 && status ? (
        <ListState variant="empty" icon="reports" title={t('subcontractCertificates:emptyFiltered', 'No certificates in this status')}
          action={{ label: t('subcontractCertificates:clearFilter', 'Show all'), onClick: () => onStatus('') }} />
      ) : rows.length === 0 ? (
        <ListState variant="empty" icon="reports" title={t('subcontractCertificates:empty', 'No certificates yet')}
          action={canPrepare ? { label: t('subcontractCertificates:new', 'New certificate'), onClick: onNew, create: true } : { label: t('subcontractCertificates:openProcurement', 'Open subcontract purchase orders'), onClick: () => navigate('/procurement') }} sub={t('subcontractCertificates:prepareRemedy', 'Certificates are prepared from subcontract purchase orders by Finance or the project manager.')} />
      ) : (
        <DataTable accessibleName={t('subcontractCertificates:title', 'Progress certificates')} columns={columns} rows={rows} rowKey={(r) => r.id} tableId="subcontract-certificates-table"
          hiddenColumns={columnVisibility.hiddenColumns}
          groupBy={groupMode === 'none' ? undefined : (r) => certificateGroupOf(groupMode, r, t, vendorName) ?? ''} />
      )}
      {totals.length > 0 && (
        <div className="mt-3 flex flex-col items-end gap-1 text-sm tabular-nums" data-testid="spc-totals">
          {totals.map(([currency, amount]) => (
            <p key={currency} className="m-0">
              <span className="text-muted-foreground">{hasMore || offset > 0 ? t('subcontractCertificates:totalPage', 'Total payable on this page') : t('subcontractCertificates:total', 'Total payable')}</span>{' '}
              <strong>{formatCurrencyCents(amount, currency)}</strong>
            </p>
          ))}
        </div>
      )}
      <WindowPaginationFooter page={Math.floor(offset / pageSize) + 1} pageSize={pageSize} shown={rows.length} hasMore={hasMore}
        onPageChange={(next) => onOffset((next - 1) * pageSize)} onPageSizeChange={onPageSize} />
    </ListPage>
  );
};

const RateCard: React.FC<{ canManage: boolean; onNew: () => void }> = ({ canManage, onNew }) => {
  const { t } = useTranslation('subcontractCertificates');
  const rates = useRateLines();
  const vendors = useVendorOptions();
  const vendorName = useMemo(() => new Map((vendors.data ?? []).map((v) => [v.value, v.label])), [vendors.data]);
  const columns: Column<RateLineRow>[] = [
    { key: 'vendor', header: t('subcontractCertificates:col.vendor', 'Subcontractor'), rowHeader: true, cell: (r) => vendorName.get(r.vendor_company_id) ?? '—' },
    { key: 'item', header: t('subcontractCertificates:item', 'Contract item'), cell: (r) => (r.boq_items ? `${r.boq_items.item_code} · ${r.boq_items.description}` : r.boq_item_id.slice(0, 8)) },
    { key: 'rate', header: t('subcontractCertificates:rate', 'Rate'), align: 'num', kind: 'money', cell: (r) => `${formatCurrencyCents(r.rate, r.currency)} / ${r.unit}` },
    { key: 'from', header: t('subcontractCertificates:effectiveFrom', 'From month'), cell: (r) => formatMonthYearShort(r.effective_from) },
    { key: 'to', header: t('subcontractCertificates:effectiveTo', 'Until'), cell: (r) => (r.effective_to ? formatMonthYearShort(r.effective_to) : t('subcontractCertificates:open', 'Open')) },
  ];
  if (rates.isPending) return <ListState variant="loading" rows={4} />;
  if (rates.isError) return <ListState variant="error" title={t('subcontractCertificates:rateError', 'The rate card could not be loaded.')} onRetry={() => void rates.refetch()} />;
  if (rates.data.length === 0) {
    return <ListState variant="empty" icon="reports" title={t('subcontractCertificates:rateEmpty', 'No rates set yet')}
      action={canManage ? { label: t('subcontractCertificates:addRate', 'Set a rate'), onClick: onNew, create: true } : undefined} />;
  }
  return <DataTable accessibleName={t('subcontractCertificates:rateCard', 'Rate card')} columns={columns} rows={rates.data} rowKey={(r) => r.id} tableId="subcontract-rate-card-table" />;
};

/** `/subcontract-certificates` (#2584): the certificates, and the subcontractor rate card the server prices them from. */
const SubcontractCertificatesPage: React.FC = () => {
  const { t } = useTranslation('subcontractCertificates');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const userId = currentUser?.id ?? null;
  const orgId = currentUser?.org_id;
  const viewOnly = realRole !== effectiveRole;

  const canPrepareRole = can('prepare', 'subcontractCertificate', {
    realRole,
    currentUserId: userId,
    record: { viewOnly },
  });
  // The project list only decides a per-project right (a Project Manager's own projects); a role that may prepare for every
  // purchase order never needs it.
  const projectsQuery = useProjectPickerOptions(!canPrepareRole);

  const projectManagerByProjectId = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const p of projectsQuery.data ?? []) {
      map.set(p.id, p.project_manager_id);
    }
    return map;
  }, [projectsQuery.data]);

  const canPrepareForProject = useCallback((projectManagerId: string | null | undefined): boolean => {
    return can('prepare', 'subcontractCertificate', {
      realRole,
      currentUserId: userId,
      record: { viewOnly, project_manager_id: projectManagerId ?? null },
    });
  }, [realRole, userId, viewOnly]);

  // A role that may prepare for every PO searches all subcontract POs; anyone else searches only their managed projects.
  const managedProjectIds = useMemo(() => {
    if (canPrepareRole) return undefined;
    return [...projectManagerByProjectId.entries()]
      .filter(([, pmId]) => canPrepareForProject(pmId))
      .map(([id]) => id)
      .sort();
  }, [canPrepareRole, projectManagerByProjectId, canPrepareForProject]);

  const canPreparePo = useCallback((po: SubcontractPoOption): boolean => {
    if (canPrepareRole) return true;
    if (!po.project_id) return false;
    const pmId = projectManagerByProjectId.get(po.project_id);
    return canPrepareForProject(pmId);
  }, [canPrepareRole, projectManagerByProjectId, canPrepareForProject]);

  // The project manager's New certificate gate is a one-row existence probe over the same server search,
  // instead of downloading the old 200-row list.
  const probeEnabled = Boolean(orgId) && !canPrepareRole && managedProjectIds !== undefined
    && managedProjectIds.length > 0 && !projectsQuery.isPending && !projectsQuery.isError;
  const probeQuery = useQuery({
    queryKey: ['subcontract-certificates', orgId, 'po-probe', managedProjectIds?.join(',') ?? ''],
    queryFn: () => repositories.subcontractCertificates.searchSubcontractPos({
      query: '', offset: 0, ...(managedProjectIds !== undefined ? { projectIds: managedProjectIds } : {}),
    }),
    enabled: probeEnabled,
  });

  const isPosPendingOrError = canPrepareRole ? false : (probeQuery.isPending || probeQuery.isError);
  const isProjectsPendingOrError = canPrepareRole ? false : (projectsQuery.isPending || projectsQuery.isError);
  const isPendingOrError = isProjectsPendingOrError || isPosPendingOrError;

  // Certificate offer: Admin/Finance retain existing behavior (canPrepareRole, unless viewOnly).
  // A Project Manager is offered New certificate only when managing an eligible project with a lawful PO,
  // and never during pending or error states.
  const canPrepare = canPrepareRole || (!isPendingOrError && (probeQuery.data?.rows.length ?? 0) > 0);

  const canManageRates = may('manage', 'subcontractRate', { record: { viewOnly } });
  const canSeeRates = may('view', 'subcontractRate');
  const { values, setFilter, setFilters } = useUrlFilters(['view', 'status', 'page']);
  const view: View = values.view === 'rates' && canSeeRates ? 'rates' : 'certificates';
  const [dialog, setDialog] = useState<'certificate' | 'rate' | null>(null);
  // The certificates read lives at the page so the one Export & import menu and the tab's table
  // share it (#3284 phase B); the tab panel renders it. A status no longer offered falls back to ''.
  const status = (STATUSES as string[]).includes(values.status ?? '') ? (values.status as CertificateStatus) : '';
  const [pageSize, setPageSize] = usePageSize(CERTIFICATE_PAGE_SIZE);
  const offset = (parsePageParam(values.page ?? '') - 1) * pageSize;
  const setOffset = (next: number) => setFilter('page', next > 0 ? String(Math.floor(next / pageSize) + 1) : '');
  const certificatesQuery = useCertificates({ status, offset, ...(pageSize === CERTIFICATE_PAGE_SIZE ? {} : { pageSize }) });
  const vendors = useVendorOptions();
  const vendorName = useMemo(() => new Map((vendors.data ?? []).map((v) => [v.value, v.label])), [vendors.data]);
  const certificateColumnsMemo = useMemo(() => certificateColumns(t, vendorName), [t, vendorName]);
  const certificatesSlice: CertificatesSlice = {
    rows: certificatesQuery.data?.rows ?? [],
    hasMore: certificatesQuery.data?.hasMore ?? false,
    isPending: certificatesQuery.isPending,
    isError: certificatesQuery.isError,
    refetch: () => void certificatesQuery.refetch(),
    status,
    onStatus: (next) => setFilters({ status: next, page: '' }),
    offset,
    onOffset: setOffset,
    pageSize,
    onPageSize: setPageSize,
    columns: certificateColumnsMemo,
    vendorName,
  };
  const tabs = [
    { value: 'certificates' as View, label: t('subcontractCertificates:tabs.certificates', 'Certificates') },
    ...(canSeeRates ? [{ value: 'rates' as View, label: t('subcontractCertificates:tabs.rates', 'Rate card') }] : []),
  ];
  const primary = view === 'certificates' && canPrepare
    ? <Button variant="primary" onClick={() => setDialog('certificate')}><Icon name="plus" />{t('subcontractCertificates:new', 'New certificate')}</Button>
    : view === 'rates' && canManageRates
      ? <Button variant="primary" onClick={() => setDialog('rate')}><Icon name="plus" />{t('subcontractCertificates:addRate', 'Set a rate')}</Button>
      : undefined;
  return (
    <ListPage
      forceFrame
      bodyInset={false}
      title={t('subcontractCertificates:title', 'Progress certificates')}
      count={view === 'certificates' && certificatesQuery.data && !certificatesQuery.data.hasMore ? offset + certificatesQuery.data.rows.length : undefined}
      countLine={view === 'certificates' && certificatesQuery.data?.hasMore ? t('subcontractCertificates:loadedCount', { count: certificatesQuery.data.rows.length, defaultValue: '{{count}} certificates loaded, more available' }) : undefined}
      sectionNavigation={tabs.length > 1 && <Tabs kind="section" items={tabs} value={view} onChange={(v) => setFilter('view', v === 'certificates' ? '' : v)}
        ariaLabel={t('subcontractCertificates:tabsLabel', 'Certificate views')} idBase="spc" className="mb-4" />}
      primaryAction={primary}
      // The certificates list owns the Export & import menu and portals it into this header.
      embeddedExportToHeader
      headerActionBesideOnPhone={false}
    >
      {/* The title, count and tabs sit in the same white card as the list (the inner list draws no card of its own). */}
      <div id={tabPanelId('spc', view)} role="tabpanel" aria-labelledby={tabId('spc', view)}>
        {view === 'certificates'
          ? <CertificateList canPrepare={canPrepare} onNew={() => setDialog('certificate')} slice={certificatesSlice} />
          : <RateCard canManage={canManageRates} onNew={() => setDialog('rate')} />}
      </div>
      {dialog === 'certificate' && (
        <NewCertificateModal
          onClose={() => setDialog(null)}
          projectIds={managedProjectIds}
          canPreparePo={canPreparePo}
          isLoading={canPrepareRole ? false : (projectsQuery.isPending || probeQuery.isPending)}
          isError={canPrepareRole ? false : (projectsQuery.isError || probeQuery.isError)}
        />
      )}
      {dialog === 'rate' && <RateModal onClose={() => setDialog(null)} />}
    </ListPage>
  );
};
export default SubcontractCertificatesPage;

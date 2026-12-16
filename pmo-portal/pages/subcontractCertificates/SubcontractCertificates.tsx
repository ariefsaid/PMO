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
import { Combobox, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { ExportButton } from '@/src/components/export';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { can } from '@/src/auth/policy';
import { usePermission } from '@/src/auth/usePermission';
import { useVendorOptions } from '@/src/hooks/useFkOptions';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useCertificateMutations, useCertificates, useRateLines, useSubcontractPos } from '@/src/hooks/useSubcontractCertificates';
import { repositories } from '@/src/lib/repositories';
import { useQuery } from '@tanstack/react-query';
import { formatCurrencyCents, formatMonthYearShort } from '@/src/lib/format';
import { useCertificateErrorText } from './useCertificateErrorText';
import type { CertificateRow, CertificateStatus, RateLineRow, SubcontractPoOption } from '@/src/lib/db/subcontractCertificates';
import { STATUSES, monthStart } from './certificateUi';
import {
  certificateColumns, certificateGroupOf, certificateGroupOptions, certificateViewOptions,
} from './list/certificateListConfig';

import { DataTable, type Column } from '@/src/components/templates/table';
type View = 'certificates' | 'rates';

/** New certificate: a subcontract purchase order and a calendar month. The server derives everything else. */
const NewCertificateModal: React.FC<{
  onClose: () => void;
  eligiblePos: SubcontractPoOption[];
  canPreparePo: (po: SubcontractPoOption) => boolean;
  isLoading?: boolean;
  isError?: boolean;
}> = ({ onClose, eligiblePos, canPreparePo, isLoading, isError }) => {
  const { t } = useTranslation('subcontractCertificates');
  const { toast } = useToast();
  const navigate = useNavigate();
  const { prepare } = useCertificateMutations();
  const errorText = useCertificateErrorText();
  const [poId, setPoId] = useState('');
  const [month, setMonth] = useState('');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);

  const chosenPo = eligiblePos.find((p) => p.po_id === poId);
  const poOptions = eligiblePos.map((p) => ({ value: p.po_id, label: `${p.po_number ?? p.po_id.slice(0, 8)} · ${p.title}` }));
  const lawfulChoice = Boolean(chosenPo && canPreparePo(chosenPo));
  const valid = Boolean(poId && monthStart(month) && lawfulChoice && !isLoading && !isError);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const start = monthStart(month);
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
        <Combobox label={t('subcontractCertificates:po', 'Subcontract purchase order')} required noun="purchase order" value={poId || null}
          placeholder={t('subcontractCertificates:choosePo', 'Choose a purchase order')} selectedOption={poOptions.find((o) => o.value === poId) ?? null}
          loadOptions={() => Promise.resolve(poOptions)} onChange={setPoId} />
        <TextField label={t('subcontractCertificates:month', 'Month')} required type="month" value={month} onChange={setMonth} />
      </FormGrid>
    </EntityFormModal>
  );
};

/** Add or change a rate from a month (FR-SPC-001/002): the previous open line ends the day before. */
const RateModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation('subcontractCertificates');
  const { toast } = useToast();
  const pos = useSubcontractPos();
  const { setRate } = useCertificateMutations();
  const errorText = useCertificateErrorText();
  const [poId, setPoId] = useState('');
  const [boqItemId, setBoqItemId] = useState('');
  const [rate, setRateValue] = useState('');
  const [month, setMonth] = useState('');
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const po = (pos.data ?? []).find((p) => p.po_id === poId);
  const position = useQuery({
    queryKey: ['subcontract-certificates', 'po-items', poId],
    queryFn: () => repositories.subcontracts.getPoPosition(poId),
    enabled: Boolean(poId),
  });
  const item = (position.data ?? []).find((r) => r.boq_item_id === boqItemId);
  const poOptions = (pos.data ?? []).map((p) => ({ value: p.po_id, label: `${p.po_number ?? p.po_id.slice(0, 8)} · ${p.title}` }));
  const itemOptions = (position.data ?? []).map((r) => ({ value: r.boq_item_id, label: `${r.item_code} · ${r.description}` }));
  const amount = Number(rate);
  const valid = Boolean(po?.vendor_id && item && monthStart(month) && rate !== '' && Number.isFinite(amount) && amount >= 0);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const start = monthStart(month);
    if (!po?.vendor_id || !item || !start) return;
    setRate.mutate({ vendorId: po.vendor_id, boqItemId: item.boq_item_id, unit: item.unit, rate: amount, currency: po.currency, effectiveFrom: start }, {
      onSuccess: () => { toast(t('subcontractCertificates:rateSaved', 'Rate saved'), undefined, 'success'); onClose(); },
      onError: (err) => setSubmitError({ headline: t('subcontractCertificates:notSaved', 'Not saved'), detail: errorText(err) }),
    });
  };
  return (
    <EntityFormModal open title={t('subcontractCertificates:rateTitle', 'Set a rate')} submitLabel={t('subcontractCertificates:saveRate', 'Save rate')}
      onSubmit={submit} onClose={onClose} loading={setRate.isPending} dirty={Boolean(poId || boqItemId || rate || month)} submitDisabled={!valid} submitError={submitError}>
      <FormGrid>
        <Combobox label={t('subcontractCertificates:po', 'Subcontract purchase order')} required noun="purchase order" value={poId || null}
          placeholder={t('subcontractCertificates:choosePo', 'Choose a purchase order')} selectedOption={poOptions.find((o) => o.value === poId) ?? null}
          loadOptions={() => Promise.resolve(poOptions)} onChange={(v) => { setPoId(v); setBoqItemId(''); }} />
        <Combobox label={t('subcontractCertificates:item', 'Contract item')} required noun="item" value={boqItemId || null} disabled={!poId}
          placeholder={t('subcontractCertificates:chooseItem', 'Choose an item')} selectedOption={itemOptions.find((o) => o.value === boqItemId) ?? null}
          statusOverride={poId && position.isPending ? 'loading' : position.isError ? 'error' : undefined} onRetry={() => void position.refetch()}
          loadOptions={() => Promise.resolve(itemOptions)} onChange={setBoqItemId} />
        <TextField label={t('subcontractCertificates:rate', 'Rate')} required inputMode="decimal" value={rate} onChange={setRateValue}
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
  columns: Column<CertificateRow>[];
  vendorName: Map<string, string>;
}

const CertificateList: React.FC<{ onNew: () => void; canPrepare: boolean; slice: CertificatesSlice }> = ({ onNew, canPrepare, slice }) => {
  const navigate = useNavigate();
  const { t } = useTranslation('subcontractCertificates');
  const { rows, hasMore, isPending, isError, refetch, status, onStatus, offset, onOffset, columns, vendorName } = slice;
  // The certificates tab's one description (columns, status pills, group options) — the block's toolbar and
  // this table read the same module (#3284 phase B).
  const userId = useAuth().currentUser?.id ?? null;
  const columnVisibility = useColumnVisibility('subcontractCertificates', columns, userId ?? undefined);
  const [groupMode, setGroupMode] = useState('none');
  if (isPending) return <ListState variant="loading" rows={5} />;
  if (isError) return <ListState variant="error" title={t('subcontractCertificates:error', "Couldn't load certificates")} onRetry={() => void refetch()} />;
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
    >
      {rows.length === 0 && status ? (
        <ListState variant="empty" icon="reports" title={t('subcontractCertificates:emptyFiltered', 'No certificates in this status')}
          action={{ label: t('subcontractCertificates:clearFilter', 'Show all'), onClick: () => onStatus('') }} />
      ) : rows.length === 0 ? (
        <ListState variant="empty" icon="reports" title={t('subcontractCertificates:empty', 'No certificates yet')}
          action={canPrepare ? { label: t('subcontractCertificates:new', 'New certificate'), onClick: onNew } : { label: t('subcontractCertificates:openProcurement', 'Open subcontract purchase orders'), onClick: () => navigate('/procurement') }} sub={t('subcontractCertificates:prepareRemedy', 'Certificates are prepared from subcontract purchase orders by Finance or the project manager.')} />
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
      <WindowPaginationFooter page={Math.floor(offset / 50) + 1} pageSize={50} shown={rows.length} hasMore={hasMore}
        onPageChange={(next) => onOffset((next - 1) * 50)} />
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
  if (rates.isError) return <ListState variant="error" title={t('subcontractCertificates:rateError', "Couldn't load the rate card")} onRetry={() => void rates.refetch()} />;
  if (rates.data.length === 0) {
    return <ListState variant="empty" icon="reports" title={t('subcontractCertificates:rateEmpty', 'No rates set yet')}
      action={canManage ? { label: t('subcontractCertificates:addRate', 'Set a rate'), onClick: onNew } : undefined} />;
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
  const viewOnly = realRole !== effectiveRole;

  const canPrepareRole = can('prepare', 'subcontractCertificate', {
    realRole,
    currentUserId: userId,
    record: { viewOnly },
  });
  const posQuery = useSubcontractPos();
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

  const canPreparePo = useCallback((po: SubcontractPoOption): boolean => {
    if (canPrepareRole) return true;
    if (!po.project_id) return false;
    const pmId = projectManagerByProjectId.get(po.project_id);
    return canPrepareForProject(pmId);
  }, [canPrepareRole, projectManagerByProjectId, canPrepareForProject]);

  const isPosPendingOrError = posQuery.isPending || posQuery.isError;
  const isProjectsPendingOrError = projectsQuery.isPending || projectsQuery.isError;
  const isPendingOrError = canPrepareRole ? isPosPendingOrError : (isPosPendingOrError || isProjectsPendingOrError);

  const eligiblePos = useMemo(() => {
    if (isPendingOrError) return [];
    return (posQuery.data ?? []).filter(canPreparePo);
  }, [isPendingOrError, posQuery.data, canPreparePo]);

  // Certificate offer: Admin/Finance retain existing behavior (canPrepareRole, unless viewOnly).
  // A Project Manager is offered New certificate only when managing an eligible project with lawful PO selection,
  // and never during pending or error states.
  const canPrepare = canPrepareRole || (!isPendingOrError && eligiblePos.length > 0);

  const canManageRates = may('manage', 'subcontractRate', { record: { viewOnly } });
  const canSeeRates = may('view', 'subcontractRate');
  const { values, setFilter, setFilters } = useUrlFilters(['view', 'status', 'page']);
  const view: View = values.view === 'rates' && canSeeRates ? 'rates' : 'certificates';
  const [dialog, setDialog] = useState<'certificate' | 'rate' | null>(null);
  // The certificates read lives at the page so the one Export & import menu and the tab's table
  // share it (#3284 phase B); the tab panel renders it. A status no longer offered falls back to ''.
  const status = (STATUSES as string[]).includes(values.status ?? '') ? (values.status as CertificateStatus) : '';
  const offset = (parsePageParam(values.page ?? '') - 1) * 50;
  const setOffset = (next: number) => setFilter('page', next > 0 ? String(Math.floor(next / 50) + 1) : '');
  const certificatesQuery = useCertificates({ status, offset });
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
      title={t('subcontractCertificates:title', 'Progress certificates')}
      count={view === 'certificates' && certificatesQuery.data && !certificatesQuery.data.hasMore ? offset + certificatesQuery.data.rows.length : undefined}
      countLine={view === 'certificates' && certificatesQuery.data?.hasMore ? t('subcontractCertificates:loadedCount', { count: certificatesQuery.data.rows.length, defaultValue: '{{count}} certificates loaded, more available' }) : undefined}
      sectionNavigation={tabs.length > 1 && <Tabs kind="section" items={tabs} value={view} onChange={(v) => setFilter('view', v === 'certificates' ? '' : v)}
        ariaLabel={t('subcontractCertificates:tabsLabel', 'Certificate views')} idBase="spc" className="mb-4" />}
      primaryAction={primary}
      // The read is 50 rows and `hasMore`: Export covers the rows loaded (the read has no
      // export-everything variant). The rate card is a line list and takes no export.
      exportImport={view === 'certificates' && !certificatesQuery.isPending && !certificatesQuery.isError ? {
        content: (
          <ExportButton
            rows={certificatesQuery.data?.rows ?? []}
            columns={certificateColumnsMemo}
            entity={t('subcontractCertificates:title', 'Progress certificates')}
          />
        ),
      } : undefined}
    >
      <div id={tabPanelId('spc', view)} role="tabpanel" aria-labelledby={tabId('spc', view)}>
        {view === 'certificates'
          ? <CertificateList canPrepare={canPrepare} onNew={() => setDialog('certificate')} slice={certificatesSlice} />
          : <RateCard canManage={canManageRates} onNew={() => setDialog('rate')} />}
      </div>
      {dialog === 'certificate' && (
        <NewCertificateModal
          onClose={() => setDialog(null)}
          eligiblePos={eligiblePos}
          canPreparePo={canPreparePo}
          isLoading={canPrepareRole ? posQuery.isPending : (posQuery.isPending || projectsQuery.isPending)}
          isError={canPrepareRole ? posQuery.isError : (posQuery.isError || projectsQuery.isError)}
        />
      )}
      {dialog === 'rate' && <RateModal onClose={() => setDialog(null)} />}
    </ListPage>
  );
};
export default SubcontractCertificatesPage;

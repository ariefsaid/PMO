import { RecordHeaderIcon } from '@/src/components/templates/RecordHeader';
import { useDomainOwnershipMode } from '@/src/hooks/useDomainOwnershipMode';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { firstContentState } from '@/src/components/shell/firstContentState';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { supplyRiskLabel, supplyRiskPillVariant } from '@/src/lib/supplyRiskLabels';
import React, { useEffect, useMemo, useState } from 'react';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ListPage } from '@/src/components/templates/ListPage';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { RecordTransitionName } from '@/src/components/blocks/RecordTransitionName';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { ListState } from '@/src/components/blocks/ListState';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';
import { ExportAllButton } from '@/src/components/export';
import { ImportButton } from '@/src/components/import';
import { companyImportDescriptor } from '@/src/lib/import';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useCompaniesExportAll, useCompaniesPage, useCompaniesTotal, useCompanyMutations, useCompanyDirectoryDetails } from '@/src/hooks/useCompanies';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { trackFilterApplied } from '@/src/lib/analytics';
import { useListSearchWorkingSet } from '@/src/hooks/useListSearchWorkingSet';
import { useListReturn } from '@/src/hooks/useListReturn';
import type { CompanyTypeFilter } from '@/src/lib/listWorkingSet';
import type { CompanyListRow } from '@/src/lib/db/companies';
import { CompanyFormModal } from './company/CompanyFormModal';
import { typeLabels } from './company/companyTypeLabels';
import { IDLE_PENDING_PUSH } from '@/src/lib/adapterSeam/pendingPush';

import { useColumnVisibility, DataTable, type Column, type RowMenuItem } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
/** Type filter segments: All + the three company_type enum values (Internal / Client / Vendor).
 *  Reuses the URL codec's own `CompanyTypeFilter` type so the toolbar and the `type`/`q` URL
 *  working set (list-working-set-return, #683) never drift into two shapes for the same filter. */
type TypeFilter = CompanyTypeFilter;
const TYPE_FILTERS: TypeFilter[] = ['All', 'Internal', 'Client', 'Vendor'];

/** The server page size (#1989): 50, the established Odoo-directory/AdminUsers page size. */
const PAGE_SIZE = 50;

// Company-type pill comes from the single status registry's CATEGORY family
// (`companyTypeVariant`): Client = categorical `violet` (the highlighted type),
// Vendor / Internal = `neutral`. Per the Freed-Blue Status Rule, a type pill never
// uses the action-blue (`open`) and never borrows a workflow tint (`won`/`lost`);
// the distinct LABEL carries identity, so the types read apart by label + dot.

const Companies: React.FC = () => {
  const { t } = useTranslation();
  const ownership = useDomainOwnershipMode('companies', { orgBinding: false });
  const ownershipReady = ownership.mode === 'pmo' || ownership.mode === 'external';
  const may = usePermission();
  const { realRole } = useEffectiveRole();
  const afterFirstData = useAfterFirstData();
  const navigate = useNavigate();
  const { toast } = useToast();
  // `?? IDLE_PENDING_PUSH` — existing hook mocks (RBAC/export test suites) predate this field.
  const { create, update, setProjectNumberSegment, archive, remove, pendingPush = IDLE_PENDING_PUSH } = useCompanyMutations();
  const exportAll = useCompaniesExportAll();

  // A-5 (rbac-visibility §D): Companies directory view = Admin·Exec·PM·Finance; Engineer = ○
  // (no nav, no page). The rail hides it but the ROUTE does not — so an Engineer reaching
  // /companies by URL gets a clean access-denied surface, not the master-data directory. RLS
  // is the authority for the rows; this is FE clarity.
  const canView = may('view', 'company');

  // list-working-set-return (#683): `type`/`q` are URL-owned (AC-LRC-006) — a copied link and a
  // refresh reproduce the same filtered set. Search stays LOCAL text, written to the URL after a
  // pause (never bound straight to `workingSet.q` — see useUrlSearchInput's search contract). A
  // Back return restores the list's scroll once its rows have loaded (`contentReady`).
  const { workingSet, setWorkingSet, search, setSearch, clearFilters } =
    useListSearchWorkingSet('companies');
  const filter = workingSet.type;
  const extraFilters = useUrlFilters(['risk', 'group']);
  const riskFilter = extraFilters.values.risk;
  type CompanyGroupMode = 'none' | 'type' | 'risk';
  const groupMode: CompanyGroupMode = extraFilters.values.group === 'type' || extraFilters.values.group === 'risk'
    ? extraFilters.values.group
    : 'none';
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize(PAGE_SIZE);
  // #1989 (the Master-data pattern): the directory reads ONE server page with the type filter and
  // search applied SERVER-side, plus the exact matching total. The whole directory is no longer
  // loaded to filter it in the browser.
  const directory = useCompaniesPage({ type: filter, search: workingSet.q, page, pageSize });
  const { openRecord } = useListReturn({ list: 'companies', contentReady: !directory.isPending && !directory.isError && !directory.isPlaceholderData });
  const unfiltered = filter === 'All' && !workingSet.q.trim() && !riskFilter;
  // Even when the shell's gate was opened by a previous route, paint this list's rows first.
  const [hasShownRows, setHasShownRows] = useState(false);
  useEffect(() => {
    if (directory.data?.rows.length && !directory.isError) setHasShownRows(true);
  }, [directory.data, directory.isError]);
  const secondaryReady = canView && afterFirstData && hasShownRows;
  // Exact, RLS-scoped totals are secondary to the directory's first rows.
  const clientCount = useCompaniesPage({ type: 'Client', search: '', page: 1, pageSize: 1, enabled: secondaryReady && unfiltered });
  const supplierCount = useCompaniesPage({ type: 'Vendor', search: '', page: 1, pageSize: 1, enabled: secondaryReady && unfiltered });
  // "Showing X of Y" keeps its meaning on a filtered view: Y is the whole directory, read as one
  // head count only while a filter/search is active (unfiltered, X IS Y — one request, not two).
  const totalCount = useCompaniesTotal({ enabled: !unfiltered });
  const rawPageRows = useMemo(() => directory.data?.rows ?? [], [directory.data]);
  const pageCompanyIds = useMemo(() => rawPageRows.map((company) => company.id), [rawPageRows]);
  const directoryDetails = useCompanyDirectoryDetails(pageCompanyIds, secondaryReady);
  const detailsByCompany = useMemo(() => {
    const details = new Map<string, { contacts: Array<{ name: string }>; projects: number }>();
    if (!secondaryReady || !directoryDetails.data) return details;
    for (const id of pageCompanyIds) details.set(id, { contacts: [], projects: 0 });
    for (const contact of directoryDetails.data.contacts) details.get(contact.company_id)?.contacts.push({ name: contact.full_name });
    for (const project of directoryDetails.data.projects) if (project.client_id && details.has(project.client_id)) details.get(project.client_id)!.projects++;
    for (const value of details.values()) value.contacts.sort((a, b) => a.name.localeCompare(b.name));
    return details;
  }, [directoryDetails.data, pageCompanyIds, secondaryReady]);
  const pageRows = useMemo(() => {
    if (!riskFilter) return rawPageRows;
    return rawPageRows.filter((c) => {
      if (riskFilter === 'at_risk') return c.supply_risk_status === 'at_risk';
      if (riskFilter === 'inactive') return c.supply_risk_status === 'inactive';
      if (riskFilter === 'active') return c.supply_risk_status !== 'at_risk' && c.supply_risk_status !== 'inactive';
      return true;
    });
  }, [rawPageRows, riskFilter]);
  // A placeholder with no rows belongs to the previous search. Clearing it
  // must not claim that an entire directory is empty.
  const awaitingRows = Boolean(directory.isPlaceholderData) && pageRows.length === 0;
  const total = directory.data?.total ?? 0;
  // Another server page exists that the risk filter cannot see: its result is this page only.
  const partialPage = Boolean(riskFilter) && total > rawPageRows.length;
  // Known only when the filter saw every matching row; the whole-directory figure stays unknown
  // until its own read answers.
  const resultKnown = Boolean(directory.data) && !directory.isPending && !directory.isError && !directory.isPlaceholderData;
  const matchCount = !resultKnown || partialPage ? undefined : riskFilter ? pageRows.length : total;
  const directoryTotal = unfiltered ? total : totalCount.data;
  const clearAllFilters = () => {
    clearFilters();
    if (riskFilter) extraFilters.setFilter('risk', '', { replace: true });
  };

  // A committed filter/search change (typing pause, a tab switch, or a Back-restore of the URL
  // working set) makes the old page number meaningless — always land on page 1.
  useEffect(() => { setPage(1); }, [filter, workingSet.q]);

  // Out-of-range correction (the AdminUsers ruling): a deletion or a narrowing filter can leave
  // `page` past the last page — an empty page-N is corrected down instead of shown as truth.
  useEffect(() => {
    if (!directory.data || directory.isPlaceholderData || rawPageRows.length > 0 || total === 0 || page <= 1) return;
    setPage(Math.max(1, Math.ceil(total / pageSize)));
  }, [directory.data, directory.isPlaceholderData, rawPageRows.length, total, page, pageSize]);

  // Modal: null = closed; { company: null } = create; { company } = edit.
  const [formTarget, setFormTarget] = useState<{ company: CompanyListRow | null } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<CompanyListRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CompanyListRow | null>(null);
  // In-use delete block (23503): the company whose hard-delete the RPC refused
  // because it is still referenced. Drives the inline GateNotice + Archive-instead
  // recovery path (crud-components §5.3).
  const [blockedCompany, setBlockedCompany] = useState<CompanyListRow | null>(null);

  const canCreate = ownershipReady && may('create', 'company');
  const canEdit = ownershipReady && may('edit', 'company');
  const canArchive = ownershipReady && may('archive', 'company');
  const canDelete = ownership.mode === 'pmo' && may('delete', 'company');
  const canRowWrite = canEdit || canArchive || canDelete;

  // Memoised with the columns below (#2102): the table's row memo keys on the columns array's
  // identity, so a toast, a menu or typing in search must not rebuild it. Above the access gate
  // so the hook order is stable.
  const typeLabel = useMemo(() => typeLabels(t), [t]);
  const filterLabel = (f: TypeFilter) => (f === 'All' ? t('companies.filters.all', 'All') : typeLabel[f]);

  const columns = useMemo<Column<CompanyListRow>[]>(() => [
    {
      key: 'name',
      header: t('companies.columns.name', 'Company'),
      lead: () => <RecordHeaderIcon variant="quiet"><Icon name="companies" /></RecordHeaderIcon>,
      cell: (c) => {
        const detail = detailsByCompany.get(c.id)?.contacts[0]?.name.trim()
          || (c.short_name?.trim() && c.short_name.trim() !== c.name ? c.name : c.address?.trim() || c.vendor_code?.trim() || c.client_number_segment?.trim());
        return (
          <div className="min-w-0" title={c.name}>
            <RecordTransitionName record={`/companies/${c.id}`}><span className="block truncate font-semibold">{companyDisplayName(c)}</span></RecordTransitionName>
            {detail && <span className="block truncate text-xs font-normal text-muted-foreground">{detail}</span>}
          </div>
        );
      },
      exportValue: (c) => c.name,
    },
    {
      key: 'type',
      // The pill reads the localised LABEL; `exportValue` keeps the raw enum so a spreadsheet
      // round-trips back into the same filter/import values regardless of the viewer's language.
      header: t('companies.columns.type', 'Type'),
      cell: (c) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <StatusBadge tone={c.type === 'Client' ? 'info' : c.type === 'Vendor' ? 'warning' : 'neutral'}>{typeLabel[c.type]}</StatusBadge>
          {/* #2583: a supplier flagged at risk or inactive shows it in the directory (status only, no computation). */}
          {c.type === 'Vendor' && (c.supply_risk_status === 'at_risk' || c.supply_risk_status === 'inactive') && (
            <StatusPill variant={supplyRiskPillVariant(c.supply_risk_status)}>{supplyRiskLabel(t as never, c.supply_risk_status)}</StatusPill>
          )}
        </span>
      ),
      exportValue: (c) => c.type,
    },
    {
      key: 'contacts', header: t('crm:companies.columns.contacts', 'Contacts'), kind: 'number', keepWhenBlank: true,
      cell: (c) => detailsByCompany.get(c.id)?.contacts.length ?? null,
      exportValue: (c) => detailsByCompany.get(c.id)?.contacts.length ?? '',
    },
    {
      key: 'projects', header: t('crm:companies.columns.projects', 'Active projects'), kind: 'number', keepWhenBlank: true,
      cell: (c) => detailsByCompany.get(c.id)?.projects ?? null,
      exportValue: (c) => detailsByCompany.get(c.id)?.projects ?? '',
    },
    {
      key: 'reference', header: t('crm:companies.columns.reference', 'Reference'),
      cell: (c) => c.vendor_code || c.client_number_segment || '—',
      exportValue: (c) => c.vendor_code || c.client_number_segment || '',
    },
    {
      key: 'address', header: t('crm:companies.columns.address', 'Address'),
      cell: (c) => <span className="text-muted-foreground">{c.address || '—'}</span>,
      exportValue: (c) => c.address || '',
    },
    {
      key: 'paymentTerms', header: t('crm:companies.columns.paymentTerms', 'Payment terms'),
      cell: (c) => c.payment_terms_days == null ? '—' : t('crm:companies.columns.days', { count: c.payment_terms_days, defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' }),
      exportValue: (c) => c.payment_terms_days ?? '',
    },
  ], [t, typeLabel, detailsByCompany]);

  // AC-LRC-012 (server-page form): the DataTable's `empty` branch below (with `clearFilters`)
  // only ever renders when the DIRECTORY holds rows (`unfiltered` false ⇒ the zero-match is a
  // filtered zero-match; the collection-empty case is the page-level `state === 'empty'`), so a
  // zero-match result there is always a filtered zero-match — clearing both controls is safe.

  const filterDefs = useMemo<ListFilterDef[]>(() => [
    {
      key: 'risk',
      label: t('crm:companies.filters.supplyRisk', 'Supply risk'),
      kind: 'select',
      options: [
        { value: 'at_risk', label: supplyRiskLabel(t as never, 'at_risk') },
        { value: 'inactive', label: supplyRiskLabel(t as never, 'inactive') },
        { value: 'active', label: t('crm:companies.filters.riskActive', 'Active / clear') },
      ],
    },
  ], [t]);

  const groupByFn = useMemo<((c: CompanyListRow) => string) | undefined>(() => {
    if (groupMode === 'type') return (c) => typeLabel[c.type];
    if (groupMode === 'risk') {
      return (c) => (c.supply_risk_status === 'at_risk' || c.supply_risk_status === 'inactive'
        ? supplyRiskLabel(t as never, c.supply_risk_status)
        : t('crm:companies.filters.riskActive', 'Active / clear'));
    }
    return undefined;
  }, [groupMode, t, typeLabel]);

  // ── States ──────────────────────────────────────────────────────────────
  const columnVisibility = useColumnVisibility('companies-list', columns);
  const state: 'loading' | 'empty' | 'error' | undefined = directory.isPending
    ? 'loading'
    : directory.isError || !directory.data
      ? 'error'
      : !awaitingRows && total === 0 && unfiltered
        ? 'empty'
        : undefined;

  // A-5 page view-gate (after all hooks — Rules of Hooks): a denied role (Engineer) gets the
  // shared access-denied surface, not the directory.
  if (!canView) {
    return (
      <AccessDenied
        title={t('companies.accessDenied.title', "You don't have access to Companies")}
        sub={t(
          'companies.accessDenied.sub',
          'The company directory is shared master data for managers and finance. Your work lives on your dashboard, projects, and tasks.',
        )}
        onBack={() => navigate('/')}
      />
    );
  }

  const rowMenu = (c: CompanyListRow): RowMenuItem[] => {
    const items: RowMenuItem[] = [];
    if (canEdit)
      items.push({
        label: t('companies.actions.edit', 'Edit'),
        onClick: () => setFormTarget({ company: c }),
      });
    if (canArchive)
      items.push({
        label: t('companies.actions.archive', 'Archive'),
        onClick: () => setArchiveTarget(c),
      });
    if (canDelete)
      items.push({
        label: t('companies.actions.delete', 'Delete'),
        onClick: () => setDeleteTarget(c),
        danger: true,
      });
    return items;
  };

  const onArchiveConfirm = async () => {
    if (!archiveTarget) return;
    const target = archiveTarget;
    try {
      await archive.mutateAsync(target.id);
      toast(t('companies.toast.archived', 'Company archived'), target.name, 'success');
      setArchiveTarget(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  const onDeleteConfirm = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await remove.mutateAsync(target.id);
      toast(t('companies.toast.deleted', 'Company deleted'), target.name, 'success');
      setDeleteTarget(null);
      setBlockedCompany(null);
    } catch (err) {
      // Centralized classification (ADR-0017): 23503 foreign_key_violation (referenced by
      // projects/procurements/profiles) → "Still in use"; for that case surface the recovery
      // path (Archive instead) as the detail rather than the verbatim FK message.
      const { headline, detail } = classifyMutationError(err);
      const isInUse = (err as { code?: string })?.code === '23503';
      toast(
        headline,
        isInUse
          ? t('crm:companyInUseToast', '{{name}} is referenced by other records and can\'t be deleted. Archive it instead to keep the audit trail.', { name: target.name })
          : detail,
        'warning',
      );
      setDeleteTarget(null);
      // A referenced company also renders a persistent inline GateNotice (the toast
      // auto-dismisses; the gate keeps the recovery path within reach).
      setBlockedCompany(isInUse ? target : null);
    }
  };

  return (
    <ListPage
      firstContent={firstContentState({ isPending: state === 'loading' || (state === undefined && awaitingRows), isError: state === 'error' })}
      resultsPending={directory.isPlaceholderData}
      title={filter === 'Vendor' ? t('shell.nav.vendors', 'Suppliers') : t('companies.title', 'Companies')}
      count={directory.data ? matchCount : undefined}
      countLine={directory.data && matchCount !== undefined ? (secondaryReady && unfiltered && clientCount.data && supplierCount.data
        ? t('crm:companies.countSummaryDetailed', {
          count: total,
          defaultValue: '{{count}} companies, {{clients}}, {{suppliers}}, {{internal}}',
          clients: t('crm:companies.clientCount', { count: clientCount.data.total, defaultValue_one: '{{count}} client', defaultValue_other: '{{count}} clients' }),
          suppliers: t('crm:companies.supplierCount', { count: supplierCount.data.total, defaultValue_one: '{{count}} supplier', defaultValue_other: '{{count}} suppliers' }),
          internal: t('crm:companies.internalCount', { count: total - clientCount.data.total - supplierCount.data.total, defaultValue: '{{count}} internal' }),
        })
        : t('crm:companies.count', { count: matchCount, defaultValue_one: '{{count}} company', defaultValue_other: '{{count}} companies' })) : undefined}
      total={resultKnown && !unfiltered ? directoryTotal : undefined}
      // The pager block under the list (#3478): one footer, padded like every list.
      pagination={{ page, pageSize,
        rangeLabel: partialPage ? (range) => t('crm:directoryRangeChecked', { ...range, defaultValue: 'Checked {{from}}–{{to}} of {{total}}' }) : undefined,
        onPageChange: setPage, onPageSizeChange: (size: number) => { setPageSize(size); setPage(1); } }}
      paginationTotal={!resultKnown ? undefined : riskFilter && !partialPage ? pageRows.length : total}
      // A server page holds PAGE_SIZE rows, except the last one (the range the old pager read).
      paginationShown={riskFilter && !partialPage ? pageRows.length : Math.max(0, Math.min(pageSize, total - (page - 1) * pageSize))}
      primaryAction={
        canCreate && state !== 'loading' && state !== 'empty' && (
          <Button variant="primary" onClick={() => setFormTarget({ company: null })}>
            <Icon name="plus" />
            {t('companies.actions.new', 'New company')}
          </Button>
        )
      }
      /* In-use delete block (23503) — inline GateNotice with an Archive-instead
         recovery path. Persists until the user archives or dismisses it. */
      banner={
        blockedCompany && (
          <GateNotice variant="blocked" className="mb-3.5" data-testid="company-delete-gate">
            <div>
              <b className="font-semibold">{blockedCompany.name}</b>{' '}
              {t('crm:companyInUseGate', 'is referenced by other records and can\'t be deleted. Archive it instead to remove it from new records while keeping the audit trail.')}
              <div className="mt-2.5 flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setArchiveTarget(blockedCompany);
                    setBlockedCompany(null);
                  }}
                >
                  {t('companies.deleteGate.archiveInstead', 'Archive instead')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setBlockedCompany(null)}>
                  {t('companies.deleteGate.dismiss', 'Dismiss')}
                </Button>
              </div>
            </div>
          </GateNotice>
        )
      }
      viewsConfig={state !== 'loading' ? {
        options: TYPE_FILTERS.map((f) => ({ value: f, label: filterLabel(f) })),
        value: filter,
        onChange: (v) => {
          setWorkingSet((ws) => ({ ...ws, type: v as TypeFilter }));
          trackFilterApplied('type', TYPE_FILTERS.length, 'companies');
        },
        ariaLabel: t('companies.filters.ariaLabel', 'Filter by type'),
        semantics: 'tabs',
      } : undefined}
      searchConfig={state !== 'loading' ? {
        value: search,
        onChange: setSearch,
        placeholder: t('companies.search.placeholder', 'Search companies…'),
        ariaLabel: t('companies.search.ariaLabel', 'Search companies'),
        searchSurface: 'companies-list',
        module: 'companies',
        resultCount: matchCount,
      } : undefined}
      filterBuilder={state !== 'loading' ? (
        <ListFilterChips
          defs={filterDefs}
          values={{ risk: riskFilter }}
          onChange={(next) => extraFilters.setFilter('risk', next.risk ?? '', { replace: true })}
          testId="companies-filters"
        />
      ) : undefined}
      groupConfig={state !== 'loading' ? {
        label: t('crm:companies.group.label', 'Group by'),
        value: groupMode,
        onChange: (next) => extraFilters.setFilter('group', next === 'none' ? '' : next, { replace: true }),
        options: [
          { value: 'none', label: t('crm:companies.group.none', 'Group by: None') },
          { value: 'type', label: t('crm:companies.group.type', 'Group by: Type') },
          { value: 'risk', label: t('crm:companies.group.risk', 'Group by: Supply risk') },
        ],
      } : undefined}
      columnsConfig={state !== 'loading' ? columnVisibility.columnsConfig : undefined}
      showing={!resultKnown ? undefined : partialPage
        ? { shown: pageRows.length, total: rawPageRows.length, label: t('crm:companies.filters.pageScope', '{{count}} of {{total}} matched on this page', { count: pageRows.length, total: rawPageRows.length }) }
        : directoryTotal !== undefined && matchCount !== undefined ? { shown: matchCount, total: directoryTotal } : undefined}
      exportImport={state !== 'loading' ? {
        /* One menu: every company matching the current filter/search, then bulk import (ADR-0027,
           role-gated via can('create','company')). The wizard stays mounted for its lifecycle (DD-BIMP-3). */
        content: (
          <>
            <ExportAllButton
              entity="Companies"
              columns={columns.filter((column) => column.key !== 'contacts' && column.key !== 'projects')}
              hasRows={total > 0}
              fetchRows={() =>
                exportAll.mutateAsync({
                  type: filter === 'All' ? undefined : filter,
                  search: search.trim() || undefined,
                })
              }
            />
            {canCreate && (
              <ImportButton
                entity="company"
                descriptor={companyImportDescriptor}
                onImported={() => void directory.refetch()}
              />
            )}
          </>
        ),
      } : undefined}
    >
      {/* Body */}
      {!ownershipReady && <p className="mb-3 text-sm text-muted-foreground">{ownership.mode === 'error' ? t('crm:ownershipError', 'Ownership could not be loaded. Try again.') : t('crm:ownershipChecking', 'Checking ownership…')}{ownership.mode === 'error' && <Button variant="ghost" size="sm" onClick={ownership.retry}>{t('crm:retry', 'Retry')}</Button>}</p>}
      {ownership.mode === 'external' && may('delete', 'company') && <p className="mb-3 text-sm text-muted-foreground">{t('crm:deleteManaged', 'Records managed in ERP can be archived here.')}</p>}
      {(state === 'loading' || (state === undefined && awaitingRows)) && (
        <ListState variant="loading" shape="table" columns={6} rows={6} framed />
      )}

      {state === 'error' && (
        <ListState
          variant="error"
          title={t('companies.states.errorTitle', 'Companies could not be loaded.')}
          sub={t('companies.states.errorSub', 'The request failed. Check your connection and try again.')}
          onRetry={() => directory.refetch()}
        />
      )}

      {state === 'empty' && (
        <ListState
          variant="empty"
          icon="folder"
          title={t('companies.states.emptyTitle', 'No companies yet')}
          stateId="companies-empty"
          role={realRole ?? undefined}
          action={canCreate ? { label: t('companies.actions.new', 'New company'), onClick: () => setFormTarget({ company: null }) } : undefined}
          module="companies"
        />
      )}

      {state === undefined && !awaitingRows && (
        <>
          <DataTable<CompanyListRow>
            mobileCardTitle={(c) => <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2"><span className="min-w-0 [&_.truncate]:whitespace-normal">{columns[0].cell(c)}</span>{columns[1].cell(c)}</span>}
            mobileCardDetails={() => null}
            cardMenuCorner
            rows={pageRows}
            columns={columns}
            hiddenColumns={columnVisibility.hiddenColumns}
            groupBy={groupByFn}
            // A server page (25 of the directory) has no order of its own to sort: the read's
            // stable order stands until the directory gains a server sort.
            sortable={false}
            rowKey={(c) => c.id}
            // CW-4b: rows now NAVIGATE to the routable `/companies/:id` record page (the
            // drawer-as-record is retired). Create/edit-in-modal are unchanged.
            // list-working-set-return (#683): capture the current filtered/searched Companies URL
            // + scroll position as return context (AC-LRC-006) instead of a bare navigate.
            onActivate={(c) => openRecord(`/companies/${c.id}`)}
            // ⚑ Not extracted — embeds a value; see the interpolation note above.
            rowHref={(c) => `/companies/${c.id}`}
            rowLabel={(c) => `Open ${companyDisplayName(c)}`}
            rowMenu={canRowWrite ? rowMenu : undefined}
            state={pageRows.length === 0 ? 'empty' : undefined}
            emptyTitle={partialPage ? t('crm:companies.filters.pageMissTitle', 'No match on this page') : t('companies.table.emptyTitle', 'No companies match these filters.')}
            emptySub={partialPage ? t('crm:companies.filters.pageMissSub', 'Other pages of this directory may still match. Use the page controls, or clear the filters.') : undefined}
            emptyActionVariant="outline"
            emptyAction={{ label: t('companies.table.clearFilters', 'Clear all filters'), onClick: clearAllFilters }}
            tableId="companies-table"
          />

        </>
      )}

      {/* Create / edit modal — the ONE shared company form (PGA02-003/OE01-005). The record
          page's edit modal uses the same module, so field/validation/error behavior can only
          ever be one thing. The edit save separates the company row from the client-number
          segment: a segment failure after the row committed is reported as PARTIAL success
          in-dialog (PGA02-001), not as a failed save that invites a blind retry. */}
      {formTarget && (
        <CompanyFormModal
          company={formTarget.company}
          ownership={ownership.mode}
          pendingPush={pendingPush}
          onClose={() => setFormTarget(null)}
          onCreate={async (input) => {
            await create.mutateAsync(input);
            toast(t('companies.toast.created', 'Company created'), input.name, 'success');
            setFormTarget(null);
          }}
          onUpdate={async (id, input, segment, opened) => {
            await update.mutateAsync({ id, input, opened });
            try {
              await setProjectNumberSegment.mutateAsync({ id, segment });
            } catch (segmentSaveError) {
              // The company row is already saved — the shared form states the partial truth.
              return { segmentSaveError };
            }
            toast(t('companies.toast.updated', 'Company updated'), input.name, 'success');
            setFormTarget(null);
          }}
          // The form shows the reason (#3833): classifying here only records the one `save_failed` event.
          onError={(err) => { classifyMutationError(err); }}
        />
      )}

      {/* Archive confirm (default tone) */}
      <ConfirmDialog
        open={!!archiveTarget}
        tone="default"
        /* ⚑ The named branch stays a template literal — see the interpolation note above. */
        title={
          archiveTarget
            ? `Archive ${archiveTarget.name}?`
            : t('companies.confirm.archiveTitle', 'Archive company?')
        }
        description={t(
          'companies.confirm.archiveDescription',
          "It will be hidden from the default list and can't be selected on new records. Existing references stay intact. You can restore it any time.",
        )}
        confirmLabel={t('companies.confirm.archiveConfirm', 'Archive company')}
        loading={archive.isPending}
        onConfirm={onArchiveConfirm}
        onCancel={() => setArchiveTarget(null)}
      />

      {/* Delete confirm (destructive tone) */}
      <ConfirmDialog
        open={!!deleteTarget}
        tone="destructive"
        title={
          deleteTarget
            ? `Delete ${deleteTarget.name}?`
            : t('companies.confirm.deleteTitle', 'Delete company?')
        }
        description={t(
          'companies.confirm.deleteDescription',
          "This permanently removes the company. A company referenced by projects or procurements can't be deleted; archive it instead.",
        )}
        confirmLabel={t('companies.confirm.deleteConfirm', 'Delete company')}
        loading={remove.isPending}
        onConfirm={onDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />
    </ListPage>
  );
};

export default Companies;

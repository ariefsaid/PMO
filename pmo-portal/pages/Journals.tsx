import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { Badge, StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useJournalLedgerSetup, useJournals } from '@/src/hooks/useJournals';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { formatDay, formatExactMoney } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { monthOf } from '@/src/lib/journals/journalRange';
import type { JournalDetail, JournalListRow } from '@/src/lib/db/journals';
import { useOpenParam } from '@/src/hooks/useOpenParam';
import { JournalDrawer } from './journals/JournalDrawer';
import { JournalFormModal } from './journals/JournalFormModal';
import { journalKindLabel } from './journals/journalWords';
import { DateField } from '@/src/components/blocks/fields';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';

import {
  cycleSort,
  sortTableRows,
  useColumnVisibility,
  type Column,
  type SortState,
} from '@/src/components/templates/table';
const rowKey = (r: JournalListRow) => (r.id ? `pmo:${r.id}` : `ledger:${r.ledger_name ?? ''}:${r.date}`);

/**
 * Manual journals (#895): the desk's own journals and the ledger moves made outside PMO, for one date range
 * (default: this organisation month). A Finance-or-above member drafts; a second one approves. The RPCs decide.
 */
const JournalsPage: React.FC = () => {
  const { t } = useTranslation('journals');
  const today = useOrgToday();
  const [range, setRange] = useState(() => monthOf(today));
  const { data, isPending, isError, refetch } = useJournals(range.from, range.to);
  const setup = useJournalLedgerSetup().data;
  const currency = useOrgCurrency();
  const currentUserId = useAuth().currentUser?.id ?? null;
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = effectiveRole !== realRole;
  const may = usePermission();
  // The journal panel is addressable (map #3277 rule 8): a PMO journal's address is `?open=<id>`, so a
  // shared link or a reload opens the same journal and Back closes the panel. A ledger line made outside
  // PMO has no record page and no id, so it opens in the panel for this session only (stated exception).
  const [openJournalId, setOpenJournalId] = useOpenParam();
  const [ledgerRow, setLedgerRow] = useState<JournalListRow | null>(null);
  const [form, setForm] = useState<{ draft?: JournalDetail } | null>(null);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [chipFilters, setChipFilters] = useState<Record<string, string>>({});
  const all = useMemo(() => data ?? [], [data]);
  const kindFilter = chipFilters.kind ?? '';
  const statusFilter = chipFilters.status ?? '';
  const originFilter = chipFilters.origin ?? '';
  const filtering = Boolean(search.trim() || kindFilter || statusFilter || originFilter);
  const rows = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return all.filter((r) => {
      if (kindFilter && (r.kind ?? '') !== kindFilter) return false;
      if (statusFilter && r.status !== statusFilter) return false;
      if (originFilter && r.origin !== originFilter) return false;
      if (!q) return true;
      return [r.memo, r.ledger_name, r.kind ? journalKindLabel(t, r.kind) : null].some((v) => v?.toLowerCase().includes(q));
    });
  }, [all, kindFilter, originFilter, deferredSearch, statusFilter, t]);
  const filterDefs = useMemo<ListFilterDef[]>(() => {
    const kinds = new Set<string>();
    const statuses = new Set<string>();
    for (const r of all) {
      if (r.kind) kinds.add(r.kind);
      statuses.add(r.status);
    }
    return [
      {
        key: 'kind',
        label: t('journals:form.kind', 'Kind'),
        kind: 'select',
        options: [...kinds].sort().map((k) => ({ value: k, label: journalKindLabel(t, k as JournalListRow['kind']) })),
      },
      {
        key: 'status',
        label: t('journals:list.status', 'Status'),
        kind: 'select',
        options: [...statuses].sort().map((s) => ({ value: s, label: s })),
      },
      {
        key: 'origin',
        label: t('journals:list.origin', 'Source'),
        kind: 'select',
        options: [
          { value: 'pmo', label: t('journals:list.originPmo', 'PMO') },
          { value: 'outside-pmo', label: t('journals:list.outside', 'Outside PMO') },
        ],
      },
    ];
  }, [all, t]);
  const canCreate = !viewOnly && may('create', 'journal');

  // A listed journal opens as itself; the address is still where it lives. A journal outside the visible
  // date range (or one just saved) opens from the by-id placeholder while its record loads.
  const selected = useMemo<JournalListRow | null>(() => {
    if (!openJournalId) return ledgerRow;
    return all.find((r) => r.origin === 'pmo' && r.id === openJournalId)
      ?? { origin: 'pmo', id: openJournalId, kind: null, date: today, memo: null, status: 'draft', ledger_name: null, total: '0.00' };
  }, [openJournalId, ledgerRow, all, today]);
  const openedById = openJournalId !== null && !all.some((r) => r.origin === 'pmo' && r.id === openJournalId);

  const openJournal = (id: string) => {
    setLedgerRow(null);
    setOpenJournalId(id);
  };
  const closeJournal = () => {
    setLedgerRow(null);
    setOpenJournalId(null);
  };

  const columns = useMemo<Column<JournalListRow>[]>(() => [
    { key: 'memo', header: t('journals:list.memo', 'Memo'), cell: (r) => <span className="font-medium">{r.memo ?? r.ledger_name ?? '—'}</span>,
      exportValue: (r) => r.memo ?? '' },
    { key: 'date', header: t('journals:list.date', 'Date'), cell: (r) => formatDay(r.date), exportValue: (r) => r.date },
    { key: 'kind', header: t('journals:form.kind', 'Kind'),
      cell: (r) => (r.origin === 'outside-pmo' ? <Badge>{t('journals:list.outside', 'Outside PMO')}</Badge> : journalKindLabel(t, r.kind)),
      exportValue: (r) => (r.origin === 'outside-pmo' ? t('journals:list.outside', 'Outside PMO') : journalKindLabel(t, r.kind)) },
    { key: 'ledger', header: t('journals:detail.ledgerRef', 'Ledger reference'), cell: (r) => (r.ledger_name ? <span className="tabular-nums">{r.ledger_name}</span> : '—'),
      exportValue: (r) => r.ledger_name ?? '' },
    { key: 'total', header: t('journals:list.total', 'Total'), align: 'num',
      cell: (r) => <span className="tabular-nums">{formatExactMoney(r.total, currency, getNumberLocale(), { trimZeroFraction: true }) ?? r.total}</span>, exportValue: (r) => r.total },
    { key: 'status', header: t('journals:list.status', 'Status'), cell: (r) => (
      <span className="block">
        <StatusPill record="journal" state={r.status} />
        {r.status === 'held' && r.held_reason && <span className="mt-1 block text-muted-foreground">{r.held_reason}</span>}
      </span>
    ), exportValue: (r) => r.status },
  ], [t, currency]);

  const columnVisibility = useColumnVisibility('journals-list', columns, currentUserId ?? undefined);
  const [sort, setSort] = useState<SortState | undefined>(undefined);
  const [group, setGroup] = useState<'none' | 'kind' | 'status'>('none');
  const sortedRows = useMemo(() => (sort ? sortTableRows(rows, columns, sort) : rows), [rows, columns, sort]);
  const kindLabel = (r: JournalListRow) => (r.kind
    ? journalKindLabel(t, r.kind)
    : r.origin === 'outside-pmo' ? t('journals:list.outside', 'Outside PMO') : t('journals:list.other', 'Other'));

  return (
    <ListPage
      title={t('journals:list.title', 'Journals')}
      count={data ? sortedRows.length : undefined} total={data ? all.length : undefined}
      toolbarCount={data ? (sortedRows.length === all.length
        ? t('journals:list.listCount', { count: all.length, defaultValue_one: '{{count}} journal', defaultValue_other: '{{count}} journals' })
        : t('journals:list.listCountFiltered', { matching: sortedRows.length, total: all.length, count: all.length, defaultValue_one: '{{matching}} of {{total}} journal', defaultValue_other: '{{matching}} of {{total}} journals' })) : undefined}
      primaryAction={canCreate ? <CanWrite entity="journal" action="create">
        <Button variant="primary" onClick={() => setForm({})}>
          <Icon name="plus" />
          {t('journals:actions.new', 'New journal')}
        </Button>
      </CanWrite> : undefined}
      filterBuilder={<div className="flex min-w-0 flex-wrap items-end gap-3">
        <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-[9.5rem_9.5rem]">
          <DateField label={t('journals:list.from', 'From')} value={range.from} max={range.to}
            onChange={(v) => { if (v) setRange((r) => ({ ...r, from: v })); }} />
          <DateField label={t('journals:list.to', 'To')} value={range.to} min={range.from}
            onChange={(v) => { if (v) setRange((r) => ({ ...r, to: v })); }} />
        </div>
        <ListFilterChips
          defs={filterDefs}
          values={chipFilters}
          onChange={setChipFilters}
          testId="journals-filters"
        />
      </div>}
      searchConfig={{
        value: search,
        onChange: setSearch,
        placeholder: t('journals:list.searchPlaceholder', 'Search journals…'),
        ariaLabel: t('journals:list.searchAria', 'Search journals'),
        searchSurface: 'journals-list',
        module: 'journals',
        resultCount: sortedRows.length,
      }}
      groupConfig={{
        label: t('journals:list.groupBy', 'Group by'),
        options: [
          { value: 'none', label: t('journals:list.groupNone', 'None') },
          { value: 'kind', label: t('journals:form.kind', 'Kind') },
          { value: 'status', label: t('journals:list.status', 'Status') },
        ],
        value: group,
        onChange: (value) => setGroup(value as 'none' | 'kind' | 'status'),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={{ shown: sortedRows.length, total: all.length }}
      exportImport={data ? {
        content: <ExportButton rows={sortedRows} columns={columns} entity="Journals" label={t('journals:list.export', 'Export')} />,
      } : undefined}
    >
      {setup?.needs_desk_journal && <GateNotice variant="blocked" className="mb-3">
        <Icon name="info" />
        <span>{t('journals:setup.needsDeskJournal', 'An Admin must choose the Odoo journal for desk entries in Odoo setup before journals can post.')}</span>
      </GateNotice>}
      {isPending && <ListState variant="loading" shape="table" rows={4} />}
      {!isPending && (isError || !data) && (
        <ListState variant="error" title={t('journals:list.error', 'Journals could not be loaded.')}
          sub={t('journals:list.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void refetch()} />
      )}
      {!isPending && !isError && data && (
        <DataTable<JournalListRow> rows={sortedRows} columns={columns} rowKey={rowKey}
          hiddenColumns={columnVisibility.hiddenColumns}
          sort={sort}
          onSort={(key) => setSort((current) => cycleSort(current, key))}
          groupBy={group === 'kind' ? kindLabel : group === 'status' ? (r) => r.status : undefined}
          onActivate={(r) => {
            if (r.origin === 'pmo' && r.id) openJournal(r.id);
            else { setOpenJournalId(null); setLedgerRow(r); }
          }}
          rowLabel={(r) => t('journals:list.rowLabel', 'Open {{memo}}', { memo: r.memo ?? r.ledger_name ?? '' })}
          state={rows.length === 0 ? 'empty' : undefined}
          recordName={t('journals:list.recordName', 'journals')}
          filteredEmpty={filtering && all.length > 0 ? { onClearFilters: () => { setSearch(''); setChipFilters({}); } } : undefined}
          emptyTitle={t('journals:list.empty', 'No journals in these dates')}
          emptySub={t('journals:list.emptySub', 'Journals appear here for the selected dates.')}
          emptyAction={canCreate ? { label: t('journals:actions.new', 'New journal'), onClick: () => setForm({}) } : undefined}
          emptyActionVariant="outline"
          tableId="journals-table" />
      )}
      {selected && !form && <JournalDrawer row={selected} currency={currency} currentUserId={currentUserId} viewOnly={viewOnly} today={today} placeholder={openedById}
        onClose={closeJournal} onEdit={(draft) => setForm({ draft })} onOpenJournal={openJournal} />}
      {form && <JournalFormModal draft={form.draft} currency={currency} today={today} onClose={() => setForm(null)}
        onDone={(id) => { setForm(null); openJournal(id); }} />}
    </ListPage>
  );
};
export default JournalsPage;

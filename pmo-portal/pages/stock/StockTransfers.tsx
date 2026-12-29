import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useTransferSettings, useProofStatus, useStockTransfers } from '@/src/hooks/useStockTransfers';
import { useStockWarehouses } from '@/src/hooks/useStock';
import { formatDay, formatInstantTime } from '@/src/lib/format';
import type { StockTransfer } from '@/src/lib/repositories/stockTransfers';
import { TRANSFER_VARIANT, openShortfalls } from './transferStatus';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
/** The groups in the order a person acts on them: a shortfall waits for a decision, then what is still on the road. */
const GROUPS = ['short', 'inTransit', 'closed'] as const;
const groupOf = (r: StockTransfer): (typeof GROUPS)[number] =>
  r.status === 'Received' ? 'short' : r.status === 'Sent' ? 'inTransit' : 'closed';

/**
 * Two-step transfers as ONE table in three groups (short, in transit, closed): a row per transfer with its
 * route, when it left, how many lines and its state. The open shortfalls and missing proof sit under the
 * number, inside the row's link. On a phone each row is a card: the receiver is often on site.
 *
 * List block (#3278): the three groups are the default grouping, the view pills are the same three (plus
 * All), search reads the number and both stores, status is a chip, and Export sits in the header menu.
 */
const StockTransfers: React.FC = () => {
  const { t } = useTranslation('stock');
  const navigate = useNavigate();
  const settings = useTransferSettings();
  const twoStep = !settings.isError && settings.data?.mode === 'two_step';
  const transfers = useStockTransfers(undefined, twoStep);
  const proof = useProofStatus('outstanding', twoStep);
  const warehouses = useStockWarehouses(true, { enabled: twoStep });
  const { realRole, effectiveRole } = useEffectiveRole();
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<'urgency' | 'none'>('urgency');
  const [status, setStatus] = useState('');
  const [view, setView] = useState<'all' | (typeof GROUPS)[number]>('all');
  const namesReady = !warehouses.isPending && !warehouses.isError;
  const nameOf = (id: string) => (warehouses.data ?? []).find((w) => w.id === id)?.name ?? '';
  const modeRetry = lookupRecovery(settings);
  const listRetry = lookupRecovery(transfers);
  const storeRetry = lookupRecovery(warehouses);
  const proofRetry = lookupRecovery(proof);
  const listReady = twoStep && !transfers.isPending && !transfers.isError;
  const all = transfers.data ?? [];
  const searchKnown = listReady && (namesReady || !search.trim() || !all.length);
  const missing = [
    storeRetry.visible && t('transfers.storesFailed'),
    proofRetry.visible && t('transfers.proofFailed'),
  ].filter(Boolean);
  const partialRetry = [storeRetry, proofRetry].filter(q => q.visible && !q.retrying);
  const outstanding = new Set((proof.data ?? []).map((p) => p.movementId));
  const flags = (r: StockTransfer) => {
    const short = openShortfalls(r).length;
    const parts = [
      ...(short > 0 ? [t('transfers.shortOpen', { count: short })] : []),
      ...(outstanding.has(r.id) ? [t('proof.outstanding')] : []),
    ];
    return parts.length > 0 ? parts.join(' · ') : null;
  };
  const columns: Column<StockTransfer>[] = [
    { key: 'number', header: t('transfers.columns.transfer'), kind: 'primary', size: 220, cell: (r) => r.number, primaryTitle: (r) => r.number, secondaryCell: flags },
    { key: 'from', header: t('transfers.print.from'), cell: (r) => nameOf(r.fromWarehouseId), exportValue: (r) => nameOf(r.fromWarehouseId) },
    { key: 'to', header: t('transfers.print.to'), cell: (r) => nameOf(r.toWarehouseId), exportValue: (r) => nameOf(r.toWarehouseId) },
    { key: 'lines', header: t('transfers.lines'), align: 'num', size: 88, cell: (r) => <span className="tabular-nums">{r.lines.length}</span>, exportValue: (r) => r.lines.length },
    { key: 'sent', header: t('transfers.columns.sent'), kind: 'date', size: 140, cell: (r) => <span className="whitespace-nowrap tabular-nums">{formatDay(r.sentAt)}, {formatInstantTime(r.sentAt)}</span>, exportValue: (r) => r.sentAt },
    { key: 'status', header: t('receiving.status'), kind: 'status', size: 216, cell: (r) => <StatusPill variant={TRANSFER_VARIANT[r.status]}>{t(`transfers.status.${r.status}`)}</StatusPill>, exportValue: (r) => r.status },
  ];
  const columnVisibility = useColumnVisibility('stock-transfers', columns);

  const rows = useMemo(() => {
    const text = search.trim().toLowerCase();
    return all
      .filter((r) => !status || r.status === status)
      .filter((r) => view === 'all' || groupOf(r) === view)
      .filter((r) => !text || `${r.number} ${nameOf(r.fromWarehouseId)} ${nameOf(r.toWarehouseId)}`.toLowerCase().includes(text));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nameOf derives from the warehouse list
  }, [all, status, view, search, warehouses.data]);

  const filterDefs = [{ key: 'status', label: t('receiving.status'), kind: 'select' as const, options: (['Sent', 'Received', 'Closed', 'Cancelled'] as const).map((s) => ({ value: s, label: t(`transfers.status.${s}`) })) }];

  return (
    <div>
      <ListPage forceFrame bodyInset={false} sectionNavigation={<StockTabs />}
        title={t('transfers.title')}
        count={searchKnown ? rows.length : undefined}
        primaryAction={twoStep && realRole === effectiveRole ? <Link to="/stock/transfers/new"><Button variant="primary">{t('transfers.send')}</Button></Link> : undefined}
        viewsConfig={twoStep ? {
          options: [
            { value: 'all', label: t('stock:block.all', 'All') },
            { value: 'short', label: t('transfers.groups.short') },
            { value: 'inTransit', label: t('transfers.groups.inTransit') },
            { value: 'closed', label: t('transfers.groups.closed') },
          ],
          value: view,
          onChange: (next) => setView(next as typeof view),
          ariaLabel: t('stock:block.views', 'Views'),
        } : undefined}
        searchConfig={twoStep ? {
          value: search, onChange: setSearch,
          placeholder: t('transfers.columns.transfer'),
          ariaLabel: t('transfers.columns.transfer'),
          module: 'stock', searchSurface: 'stock-transfers', resultCount: searchKnown ? rows.length : undefined,
        } : undefined}
        filterBuilder={twoStep ? (
          <ListFilterChips
            defs={filterDefs}
            values={{ status }}
            onChange={(next) => setStatus(next.status ?? '')}
            testId="stock-transfers-filters"
          />
        ) : undefined}
        groupConfig={twoStep ? {
          label: t('stock:block.groupBy', 'Group by'),
          options: [
            { value: 'urgency', label: t('receiving.status') },
            { value: 'none', label: t('stock:block.groupNone', 'No grouping') },
          ],
          value: group,
          onChange: (next) => setGroup(next as typeof group),
        } : undefined}
        columnsConfig={twoStep ? columnVisibility.columnsConfig : undefined}
        exportImport={twoStep ? { content: <ExportButton rows={rows} columns={columns} entity={t('transfers.title')} /> } : undefined}
        showing={searchKnown ? { shown: rows.length, total: all.length } : undefined}
      >
        {listReady && all.length > 0 && missing.length > 0 && (
          <ListState quiet variant="error" title={missing.join(' ')} retrying={!partialRetry.length}
            onRetry={() => partialRetry.forEach(q => q.button.onClick())} />
        )}
        {modeRetry.visible ? <ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retrying={modeRetry.retrying} onRetry={modeRetry.button.onClick} />
          : settings.isPending ? <ListState variant="loading" rows={4} />
          : !twoStep ? <ListState variant="empty" icon="folder" title={t('transfers.off.title')} sub={t('transfers.off.sub')} />
          : listRetry.visible ? <ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retrying={listRetry.retrying} onRetry={listRetry.button.onClick} />
          : transfers.isPending ? <ListState variant="loading" rows={4} />
          : rows.length === 0 && !searchKnown ? (storeRetry.visible ? null : <ListState variant="loading" rows={4} />)
          : rows.length === 0 && all.length > 0 ? <ListState variant="empty" icon="search" title={t('transfers.noMatch.title')} sub={t('transfers.noMatch.sub')} />
          : rows.length === 0 ? <ListState variant="empty" icon="folder" title={t('transfers.empty.title')} sub={t('transfers.empty.sub')} action={realRole === effectiveRole ? { label: t('transfers.send'), onClick: () => navigate('/stock/transfers/new'), create: true } : undefined} />
          : <DataTable<StockTransfer>
            rows={rows}
            columns={columns}
            hiddenColumns={columnVisibility.hiddenColumns}
            rowKey={(r) => r.id}
            onActivate={(r) => navigate(`/stock/transfers/${r.id}`)}
            rowHref={(r) => `/stock/transfers/${r.id}`}
            rowLabel={(r) => r.number}
            tableId="stock-transfers"
            accessibleName={t('transfers.title')}
            groupBy={group === 'none' ? undefined : groupOf}
            groupOrder={GROUPS.filter((g) => rows.some((r) => groupOf(r) === g))}
            groupLabel={(key) => `${t(`transfers.groups.${key}`)} (${rows.filter((r) => groupOf(r) === key).length})`}
            groupHeaderSpan
          />}
      </ListPage>
    </div>
  );
};
export default StockTransfers;

import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Figure } from '@/src/components/blocks/figures';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { FinanceAccessDenied } from '@/src/components/finance/FinanceAccessDenied';
import { useOpeningBalances } from '@/src/hooks/useOpeningBalances';
import { useSetupWorkflows } from '@/src/hooks/useSetupWorkflows';
import type { OpeningStock, OpeningWorkOrder, PastWorkOrder } from '@/src/lib/db/openingBalances';
import { DataTable, type Column } from '@/src/components/templates/table';
import { formatCurrency, formatDay, formatNumberExact } from '@/src/lib/format';

/**
 * Opening balances (FR-OBS-001, spec docs/specs/opening-balances-screen.spec.md): what the CLI loaded at go-live, for Finance and
 * Admin to check against the source file. Read-only: loading and reversing stay with `pmo`. Order (docs/ux/screen-rules.md):
 * the reconciliation totals first, then each opening with who loaded it and its lines.
 */
const money = (v: number, currency: string) => formatCurrency(v, currency, { precision: 'minor' });

const ScrollTable: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation('financeHub');
  return <div role="region" aria-label={t('openingBalances.tableLabel', 'Scroll table')} tabIndex={0} className="min-w-0 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{children}</div>;
};

/** Totals per currency, so two currencies are never added together. */
function sumBy<T>(rows: T[], currency: (r: T) => string, pick: (r: T) => number): [string, number][] {
  const out = new Map<string, number>();
  for (const r of rows) out.set(currency(r), Math.round(((out.get(currency(r)) ?? 0) + pick(r)) * 100) / 100);
  return [...out.entries()];
}

const Who: React.FC<{ row: OpeningStock | OpeningWorkOrder }> = ({ row }) => {
  const { t } = useTranslation('financeHub');
  return (
    <p className="text-control text-muted-foreground">
      {t('openingBalances.loadedLine', { defaultValue: 'Go-live {{asOf}} · loaded {{loadedAt}} by {{who}}', asOf: formatDay(row.asOf), loadedAt: formatDay(row.loadedAt.slice(0, 10)), who: row.loadedBy ?? t('openingBalances.unknownUser', 'a former member') })}
      {row.note ? ` · ${row.note}` : ''}
    </p>
  );
};

const StockCard: React.FC<{ row: OpeningStock }> = ({ row }) => {
  const { t } = useTranslation('financeHub');
  const columns: Column<OpeningStock['lines'][number]>[] = [
    { key: 'item', header: t('openingBalances.item', 'Item'), kind: 'text', cell: (l) => `${l.itemName} · ${l.itemCode}` },
    { key: 'quantity', header: t('openingBalances.quantity', 'Quantity'), kind: 'number', cell: (l) => formatNumberExact(l.quantity) },
    { key: 'value', header: t('openingBalances.value', 'Value'), kind: 'money', cell: (l) => money(l.value, row.currency) },
  ];
  return (
    <Card role="region" aria-labelledby={`ob-${row.id}`}>
      <CardHead id={`ob-${row.id}`}>{row.label}{row.subLabel ? ` · ${row.subLabel}` : ''}</CardHead>
      <CardPad>
        <Who row={row} />
        <div className="mt-2">
          <ScrollTable>
            <DataTable tableId="opening-balances-1"
              embedded
              rows={row.lines}
              columns={columns}
              rowKey={(l) => l.itemCode}
              sortable={false}
              totals={[{
                key: 'total',
                label: t('openingBalances.total', 'Total'),
                values: { quantity: formatNumberExact(row.quantity), value: money(row.value, row.currency) },
              }]}
            />
          </ScrollTable>
        </div>
      </CardPad>
    </Card>
  );
};

const WorkOrderCard: React.FC<{ row: OpeningWorkOrder }> = ({ row }) => {
  const { t } = useTranslation('financeHub');
  const columns: Column<OpeningWorkOrder['lines'][number]>[] = [
    { key: 'line', header: t('openingBalances.line', 'Contract line'), kind: 'text', cell: (l) => `${l.itemCode} · ${l.description}` },
    { key: 'certified', header: t('openingBalances.certified', 'Certified quantity'), kind: 'number', cell: (l) => formatNumberExact(l.certifiedQuantity) },
    { key: 'claimedQuantity', header: t('openingBalances.claimedQuantity', 'Claimed quantity'), kind: 'number', cell: (l) => formatNumberExact(l.claimedQuantity) },
    { key: 'claimedAmount', header: t('openingBalances.claimedAmount', 'Claimed value'), kind: 'money', cell: (l) => money(l.claimedAmount, row.currency) },
  ];
  return (
    <Card role="region" aria-labelledby={`ob-${row.id}`}>
      <CardHead id={`ob-${row.id}`}>{row.label}{row.subLabel ? ` · ${row.subLabel}` : ''}</CardHead>
      <CardPad>
        <Who row={row} />
        <div className="mt-2">
          <ScrollTable>
            <DataTable tableId="opening-balances-2"
              embedded
              rows={row.lines}
              columns={columns}
              rowKey={(l) => l.itemCode}
              sortable={false}
              totals={[{
                key: 'total',
                label: t('openingBalances.total', 'Total'),
                values: { claimedAmount: money(row.claimedValue, row.currency) },
              }]}
            />
          </ScrollTable>
        </div>
        <p className="mt-2 text-control text-muted-foreground">{t('openingBalances.certifiedValue', 'Certified value')}: <Figure className="text-foreground">{money(row.certifiedValue, row.currency)}</Figure></p>
      </CardPad>
    </Card>
  );
};

type PastEntry =
  | { kind: 'row'; row: PastWorkOrder }
  | { kind: 'total'; currency: string; count: number; sales: number; cost: number; margin: number };

/** FR-OPB-014: finished work orders loaded as past records, each with its sales against its cost, totalled per currency. */
const PastCard: React.FC<{ rows: PastWorkOrder[] }> = ({ rows }) => {
  const { t } = useTranslation('financeHub');
  const totals = [...new Set(rows.map((r) => r.currency))].map((cur) => {
    const of = rows.filter((r) => r.currency === cur);
    const sum = (pick: (r: PastWorkOrder) => number) => Math.round(of.reduce((a, r) => a + pick(r), 0) * 100) / 100;
    return { currency: cur, count: of.length, sales: sum((r) => r.sales), cost: sum((r) => r.cost), margin: sum((r) => r.margin) };
  });
  const entries: PastEntry[] = [...rows.map((row) => ({ kind: 'row' as const, row })), ...totals.map((total) => ({ kind: 'total' as const, ...total }))];
  const weight = (entry: PastEntry) => (entry.kind === 'total' ? 'font-semibold' : undefined);
  const columns: Column<PastEntry>[] = [
    {
      key: 'workOrder', header: t('openingBalances.workOrder', 'Work order'), kind: 'text',
      cell: (entry) => entry.kind === 'total'
        ? <span className={weight(entry)}>{t('openingBalances.pastTotal', { count: entry.count, defaultValue_one: 'Total, {{count}} work order', defaultValue_other: 'Total, {{count}} work orders' })}</span>
        : (
          <span className={weight(entry)}>
            <Link to={`/work-orders/${entry.row.workOrderId}`} className="font-medium text-primary-text underline-offset-4 hover:underline">{entry.row.label}</Link>
            {entry.row.subLabel ? ` · ${entry.row.subLabel}` : ''}
            {entry.row.note ? <span className="block text-muted-foreground">{entry.row.note}</span> : null}
          </span>
        ),
      primaryTitle: (entry) => (entry.kind === 'row' ? entry.row.label : ''),
    },
    { key: 'finished', header: t('openingBalances.finished', 'Finished'), kind: 'date', cell: (entry) => (entry.kind === 'row' ? formatDay(entry.row.closedOn) : '') },
    { key: 'sales', header: t('openingBalances.sales', 'Sales'), kind: 'money', cell: (entry) => <Figure>{money(entry.kind === 'row' ? entry.row.sales : entry.sales, entry.kind === 'row' ? entry.row.currency : entry.currency)}</Figure> },
    { key: 'cost', header: t('openingBalances.cost', 'Cost'), kind: 'money', cell: (entry) => <Figure>{money(entry.kind === 'row' ? entry.row.cost : entry.cost, entry.kind === 'row' ? entry.row.currency : entry.currency)}</Figure> },
    { key: 'margin', header: t('openingBalances.margin', 'Margin'), kind: 'money', cell: (entry) => <Figure>{money(entry.kind === 'row' ? entry.row.margin : entry.margin, entry.kind === 'row' ? entry.row.currency : entry.currency)}</Figure> },
  ];
  return (
    <Card role="region" aria-labelledby="ob-past">
      <CardHead id="ob-past">{t('openingBalances.pastTitle', 'Finished work orders: sales against cost')}</CardHead>
      <CardPad>
        <ScrollTable>
          <DataTable tableId="opening-balances-3"
            embedded
            rows={entries}
            columns={columns}
            rowKey={(entry) => (entry.kind === 'row' ? entry.row.id : `total-${entry.currency}`)}
            rowTestId={(entry) => (entry.kind === 'total' ? 'past-total' : undefined)}
            sortable={false}
          />
        </ScrollTable>
      </CardPad>
    </Card>
  );
};

/** One reconciliation line: what was loaded, how many, and its value in one currency. */
interface TotalRow { key: string; testId: string; what: string; count: React.ReactNode; value: React.ReactNode }

const OpeningBalances: React.FC = () => {
  const { t } = useTranslation('financeHub');
  const may = usePermission();
  const allowed = may('view', 'openingBalance');
  const setupWorkflows = useSetupWorkflows();
  const query = useOpeningBalances(allowed && setupWorkflows.enabled && !setupWorkflows.isLoading && !setupWorkflows.isError);

  if (!allowed) return <FinanceAccessDenied surface="openingBalances" />;

  const frame = (body: React.ReactNode) => (
    <ListPage
      title={t('openingBalances.title', 'Opening balances')}
      help={<>
        <p>{t('openingBalances.help.what', 'What was loaded when you went live: where each running work order stood, what each stock location held, and each finished work order\'s sales against its cost. Nothing here can be changed on this screen.')}</p>
        <p>{t('openingBalances.help.how', 'Opening balances are loaded and reversed with the pmo command line tool. Check the totals below against your source file.')}</p>
      </>}
      helpSubject={t('openingBalances.title', 'Opening balances')}
    >
      <div className="min-w-0 p-3">{body}</div>
    </ListPage>
  );

  if (setupWorkflows.isLoading) {
    return frame(<ListState variant="loading" shape="table" rows={2} loadingLabel={t('setupWorkflows.loading', 'Checking setup workflow access')} />);
  }
  if (setupWorkflows.isError) {
    return frame(<ListState variant="error" title={t('setupWorkflows.error', 'Could not load or save this setting. Try again.')} retryLabel={t('openingBalances.retry', 'Try again')} onRetry={() => void setupWorkflows.refetch()} />);
  }
  if (!setupWorkflows.enabled) {
    return frame(<p className="text-control text-muted-foreground">{t('openingBalances.setupDisabled', 'Opening balances are turned off for this organisation. Ask an Admin to turn on Work order import and opening balances in Administration.')}</p>);
  }

  if (query.isLoading) {
    return frame(<ListState variant="loading" shape="table" rows={4} loadingLabel={t('openingBalances.loading', 'Loading opening balances')} />);
  }
  if (query.isError || !query.data) {
    return frame(<ListState variant="error" title={t('openingBalances.error', 'Opening balances could not be loaded.')} retryLabel={t('openingBalances.retry', 'Try again')} onRetry={() => void query.refetch()} />);
  }

  const stock = query.data.filter((r): r is OpeningStock => r.kind === 'stock');
  const orders = query.data.filter((r): r is OpeningWorkOrder => r.kind === 'work_order');
  const past = query.data.filter((r): r is PastWorkOrder => r.kind === 'past_work_order');
  const totalRows: TotalRow[] = [
    ...(stock.length > 0 ? sumBy(stock, (r) => r.currency, (r) => r.value).map(([cur, v]) => ({
      key: `s-${cur}`, testId: 'ob-total-stock',
      what: t('openingBalances.stockTotal', 'Stock (value at cost)'),
      count: t('openingBalances.locations', { count: stock.filter((r) => r.currency === cur).length, defaultValue_one: '{{count}} location', defaultValue_other: '{{count}} locations' }),
      value: money(v, cur),
    })) : []),
    ...(orders.length > 0 ? sumBy(orders, (r) => r.currency, (r) => r.certifiedValue).map(([cur, v]) => ({
      key: `c-${cur}`, testId: 'ob-total-certified',
      what: t('openingBalances.certifiedTotal', 'Work orders: certified value'),
      count: t('openingBalances.orders', { count: orders.filter((r) => r.currency === cur).length, defaultValue_one: '{{count}} work order', defaultValue_other: '{{count}} work orders' }),
      value: money(v, cur),
    })) : []),
    ...(orders.length > 0 ? sumBy(orders, (r) => r.currency, (r) => r.claimedValue).map(([cur, v]) => ({
      key: `b-${cur}`, testId: 'ob-total-claimed',
      what: t('openingBalances.claimedTotal', 'Work orders: already invoiced'),
      count: '',
      value: money(v, cur),
    })) : []),
  ];
  const totalColumns: Column<TotalRow>[] = [
    { key: 'what', header: t('openingBalances.kind', 'What'), kind: 'text', cell: (r) => r.what },
    { key: 'count', header: t('openingBalances.count', 'Loaded'), align: 'num', cell: (r) => r.count },
    { key: 'value', header: t('openingBalances.totalValue', 'Value'), kind: 'money', cell: (r) => r.value },
  ];
  if (stock.length === 0 && orders.length === 0 && past.length === 0) {
    return frame(<ListState variant="empty" title={t('openingBalances.empty', 'No opening balances are loaded')} />);
  }

  return frame(
    <>
      <p className="mb-3 text-control text-muted-foreground sm:hidden">{t('openingBalances.scrollHint', 'Scroll sideways to see every column.')}</p>
      <div className="space-y-[var(--space-panel-gap)]">
        <Card role="region" aria-labelledby="ob-totals">
          <CardHead id="ob-totals">{t('openingBalances.totalsTitle', 'Totals to check against your source file')}</CardHead>
          <CardPad>
            <ScrollTable>
              <DataTable tableId="opening-balances-4"
                embedded
                rows={totalRows}
                columns={totalColumns}
                rowKey={(r) => r.key}
                rowTestId={(r) => r.testId}
                sortable={false}
              />
            </ScrollTable>
            <p className="mt-3 text-control text-muted-foreground" data-testid="ob-source-note">
              {t('openingBalances.sourceNote', 'The totals of the source file are not kept with the load. Compare these with your file. Receivables, payables and site cash floats are not loaded by the command line tool, so none are shown.')}
            </p>
          </CardPad>
        </Card>
        {stock.length > 0 && <h2 className="text-group font-semibold text-foreground">{t('openingBalances.stockHeading', 'Stock by location')}</h2>}
        {stock.map((r) => <StockCard key={r.id} row={r} />)}
        {orders.length > 0 && <h2 className="text-group font-semibold text-foreground">{t('openingBalances.ordersHeading', 'Running work orders')}</h2>}
        {orders.map((r) => <WorkOrderCard key={r.id} row={r} />)}
        {past.length > 0 && <PastCard rows={past} />}
        <p className="text-control text-muted-foreground"><Link to="/finance" className="font-medium text-primary-text underline-offset-4 hover:underline">{t('openingBalances.back', 'Back to Finance')}</Link></p>
      </div>
    </>,
  );
};

export default OpeningBalances;

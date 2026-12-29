import React from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { ListPage } from '@/src/components/templates/ListPage';
import { DataTable, type Column } from '@/src/components/templates/table';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { cn } from '@/src/lib/ui/cn';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import type { StatTile } from '@/src/components/blocks/figures';
import { FigureHiddenLine, FigureScope } from '@/src/components/blocks/figures';
import { useFigureReport, type HiddenFigure } from '@/src/components/blocks/figures';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { usePermission } from '@/src/auth/usePermission';
import { useWorkInHand } from '@/src/hooks/useWorkInHand';
import { formatExactCents } from '@/src/lib/exactDecimal';
import { cardFigure, formatDay, formatExactMoney, formatMonthYearShort } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import {
  formatBacklogTenths, hiddenFigures, rankWorkInHand, workInHandSummary,
  type WipCurrencyGroup, type WipMonthCents, type WipOrder, type WipRow, type WipTotals,
} from '@/src/lib/workInHand';

/**
 * Work in hand (#2575, spec docs/specs/work-in-hand-backlog.spec.md): per contract and work order, how much is still to be
 * billed and how many months that is at the pace now billed. Read-only; the figures are derived in `src/lib/workInHand.ts`
 * from the database inputs. Order on screen (docs/ux/screen-rules.md): what is off, then position, then the table.
 */
const ATTENTION_ROWS = 5;

function useMoney() {
  const locale = getNumberLocale();
  return React.useCallback((cents: bigint, currency: string) => formatExactMoney(formatExactCents(cents), currency, locale, { wholeUnits: true }) ?? `${currency} ${formatExactCents(cents)}`, [locale]);
}

const linkFor = (row: WipRow) => (row.kind === 'contract' ? `/projects/${row.id}` : `/work-orders/${row.id}`);
const labelFor = (row: WipRow) => (row.code ? `${row.code} ${row.name}` : row.name);

/** Why a row has no billing rate, in words. */
function useNoRateCause() {
  const { t } = useTranslation('workInHand');
  return (row: WipRow) => (row.rate?.state === 'none' && row.rate.cause === 'began-this-month'
    ? t('row.noRateThisMonth', 'Billing began this month')
    : t('row.noRateNothing', 'Nothing billed in 6 months'));
}

/** Registers what could not be shown with the page's one hidden-figures line (NFR-WIH-004). */
const HiddenReport: React.FC<{ figures: HiddenFigure[] }> = ({ figures }) => {
  useFigureReport(figures);
  return null;
};

/** The per-currency figures as list-page summary tiles. With more than one currency the label names it, so no two tiles read alike. */
function useTotalsTiles(groups: WipCurrencyGroup[], orgCurrency?: string): StatTile[] {
  const { t } = useTranslation('workInHand');
  return groups.flatMap((group) => {
    const tot: WipTotals = group.totals;
    const ratePresent = tot.ratePerMonthCents > 0n;
    const suffix = groups.length > 1 ? ` (${group.currency})` : '';
    return [
      { label: `${t('tile.left', 'Left to bill')}${suffix}`, ...cardFigure(formatExactCents(tot.leftToBillCents), group.currency), valueTestId: group.currency === orgCurrency ? 'wih-capacity-summary-value' : undefined, sub: t('tile.acrossContracts', { count: tot.rowCount, defaultValue_one: 'Across {{count}} contract', defaultValue_other: 'Across {{count}} contracts' }) },
      {
        label: `${t('tile.rate', 'Billing rate per month')}${suffix}`,
        ...cardFigure(ratePresent ? formatExactCents(tot.ratePerMonthCents) : null, group.currency),
        sub: t('tile.acrossContracts', { count: group.contracts.filter(({ contract }) => contract.rate?.state === 'rate').length, defaultValue_one: 'Across {{count}} contract', defaultValue_other: 'Across {{count}} contracts' }),
        unavailableReason: ratePresent ? undefined : t('tile.rateUnknown', 'no row has a billing rate'),
      },
    ] as StatTile[];
  });
}

interface WipEntry { row: WipRow; nested: boolean; parent?: string }

/** Every contract and work order of one currency, in ranking order, with the work orders marked as nested. */
function groupEntries(group: WipCurrencyGroup): WipEntry[] {
  const entries: WipEntry[] = [];
  for (const g of group.contracts) {
    entries.push({ row: g.contract, nested: false });
    for (const w of g.workOrders) entries.push({ row: w, nested: true, parent: labelFor(g.contract) });
  }
  for (const w of group.unparentedWorkOrders) entries.push({ row: w, nested: false });
  return entries;
}

const MonthColumns = (money: (cents: bigint, currency: string) => string, currency: string, monthLabel: string, billedLabel: string): Column<WipMonthCents>[] => [
  { key: 'month', header: monthLabel, kind: 'text', rowHeader: true, cell: (m) => formatMonthYearShort(`${m.month}-01`) },
  { key: 'billed', header: billedLabel, kind: 'money', cell: (m) => money(m.billedCents, currency) },
];

const MonthsTable: React.FC<{ row: WipRow; currency: string }> = ({ row, currency }) => {
  const { t } = useTranslation('workInHand');
  const money = useMoney();
  const columns = React.useMemo(() => MonthColumns(money, currency, t('col.months', 'Months'), t('col.billed', 'Billed to date')), [currency, money, t]);
  const totals = row.rate?.state === 'rate'
    ? [{ key: 'counted', label: t('row.monthsCounted', { count: row.rate.monthsCounted, defaultValue_one: '{{count}} month counted', defaultValue_other: '{{count}} months counted' }) }]
    : undefined;
  return (
    <div data-testid={`wih-months-${row.id}`} className="max-w-md pb-3 pl-6">
      <DataTable tableId="work-in-hand-1"
        embedded
        rows={row.months}
        columns={columns}
        rowKey={(m) => m.month}
        accessibleName={t('col.months', 'Months')}
        sortable={false}
        totals={totals}
      />
    </div>
  );
};

const GroupTable: React.FC<{ group: WipCurrencyGroup }> = ({ group }) => {
  const { t } = useTranslation('workInHand');
  const money = useMoney();
  const noRateCause = useNoRateCause();
  const [openId, setOpenId] = React.useState<string | null>(null);
  const toggle = React.useCallback((id: string) => setOpenId((cur) => (cur === id ? null : id)), []);
  const entries = React.useMemo(() => groupEntries(group), [group]);
  const openRow = entries.find((entry) => entry.row.id === openId)?.row ?? null;

  const columns = React.useMemo<Column<WipEntry>[]>(() => [
    {
      key: 'item', header: t('col.item', 'Contract or work order'), kind: 'text', rowHeader: true,
      cell: ({ row, nested, parent }) => {
        const name = labelFor(row);
        return (
          <div className={cn(nested && 'pl-6')}>
            <Link to={linkFor(row)} className="text-primary-text underline-offset-4 hover:underline" aria-label={t('row.open', { name, defaultValue: 'Open {{name}}' })}>{name}</Link>
            <div className="text-muted-foreground">{nested ? `${t('row.workOrder', 'Work order')} · ${parent}` : t(`status.${row.status}`, row.status)}</div>
          </div>
        );
      },
      primaryTitle: ({ row }) => labelFor(row),
    },
    { key: 'value', header: t('col.value', 'Value'), kind: 'money', cell: ({ row }) => money(row.valueCents ?? 0n, row.currency) },
    { key: 'billed', header: t('col.billed', 'Billed to date'), kind: 'money', cell: ({ row }) => money(row.billedCents ?? 0n, row.currency) },
    {
      key: 'left', header: t('col.left', 'Left to bill'), kind: 'money',
      cell: ({ row }) => (
        <>
          {money(row.leftToBillCents ?? 0n, row.currency)}
          {row.overBilled && <div className="text-destructive-text">{t('row.over', 'Billed over value')}</div>}
        </>
      ),
    },
    {
      key: 'rate', header: t('col.rate', 'Billing rate per month'), kind: 'money',
      cell: ({ row }) => (row.rate?.state === 'rate' ? money(row.rate.perMonthCents, row.currency) : <span className="text-muted-foreground">—</span>),
    },
    {
      key: 'backlog', header: t('col.backlog', 'Months of backlog'), kind: 'money',
      cell: ({ row }) => (row.backlogTenths !== null ? formatBacklogTenths(row.backlogTenths) : (
        <><span className="font-medium text-warning-text">{t('row.noRate', 'No billing rate')}</span><div className="text-muted-foreground">{noRateCause(row)}</div></>
      )),
    },
    {
      key: 'months', header: <span className="sr-only">{t('col.months', 'Months')}</span>, kind: 'actions',
      cell: ({ row }) => {
        const name = labelFor(row);
        const open = openId === row.id;
        return (
          <button
            type="button" aria-expanded={open} data-testid={`wih-toggle-${row.id}`}
            aria-label={open ? t('row.hideMonths', { name, defaultValue: 'Hide months for {{name}}' }) : t('row.showMonths', { name, defaultValue: 'Show months for {{name}}' })}
            onClick={() => toggle(row.id)}
            className="min-h-11 min-w-11 rounded-md px-2 text-primary-text underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          >{t('row.monthDetails', 'Monthly details')}</button>
        );
      },
    },
  ], [money, noRateCause, openId, t, toggle]);

  return (
    <div role="region" aria-label={t('table.scrollLabel', { currency: group.currency, defaultValue: '{{currency}} contracts and work orders' })} tabIndex={0} className="min-w-0 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" data-testid={`wih-table-${group.currency}`}>
      <AutoPagedDataTable tableId="work-in-hand-2" pageKey={`page-${group.currency}`}
        embedded
        rows={entries}
        columns={columns}
        rowKey={(entry) => entry.row.id}
        rowTestId={(entry) => `wih-row-${entry.row.id}`}
        accessibleName={t('table.scrollLabel', { currency: group.currency, defaultValue: '{{currency}} contracts and work orders' })}
        sortable={false}
      />
      {openRow && <MonthsTable row={openRow} currency={openRow.currency} />}
    </div>
  );
};

const WorkInHand: React.FC = () => {
  const { t } = useTranslation('workInHand');
  const navigate = useNavigate();
  const may = usePermission();
  const canView = may('view', 'workInHand');
  const isProjectManager = may('viewAssigned', 'workInHand');
  const query = useWorkInHand(canView);
  const [order, setOrder] = React.useState<WipOrder>('leftToBill');
  const noRateCause = useNoRateCause();

  const facts = query.facts;
  const rows = query.rows;
  const groups = React.useMemo(() => (facts ? rankWorkInHand(rows, order, facts.orgCurrency) : []), [facts, rows, order]);
  const totalsTiles = useTotalsTiles(groups, facts?.orgCurrency);
  const incompleteRows = React.useMemo(() => rows.filter((r) => r.state === 'incomplete'), [rows]);
  const hidden = React.useMemo(() => (facts ? hiddenFigures(rows, { noValueContractCount: facts.noValueContractCount, undatedInvoiceCount: facts.undatedInvoiceCount, truncated: facts.truncated }) : null), [facts, rows]);

  if (!canView) return <AccessDenied title={t('title', 'Work in hand')} sub={t('access.denied', 'Work in hand is available to Finance, Executive, Admin, and Project Managers for their assigned projects.')} onBack={() => navigate('/')} />;

  const hiddenFigureList: HiddenFigure[] = [];
  if (hidden && facts) {
    if (hidden.noValue > 0) {
      const only = facts.noValue.length === 1 ? facts.noValue[0] : null;
      hiddenFigureList.push({
        label: t('hidden.noValue', 'No contract value'),
        reason: t('hidden.noValueReason', { count: hidden.noValue, defaultValue_one: '{{count}} contract has no value set', defaultValue_other: '{{count}} contracts have no value set' }),
        link: { to: only ? `/projects/${only.projectId}` : '/projects', label: t('hidden.noValueFix', 'Set value') },
      });
    }
    if (hidden.incomplete > 0) {
      hiddenFigureList.push({
        label: t('hidden.incomplete', 'Left to bill'),
        reason: t('hidden.incompleteReason', { count: hidden.incomplete, defaultValue_one: '{{count}} row has invoices that cannot be totalled', defaultValue_other: '{{count}} rows have invoices that cannot be totalled' }),
      });
    }
    if (hidden.undatedInvoices > 0) {
      hiddenFigureList.push({
        label: t('hidden.undated', 'Undated invoices'),
        reason: t('hidden.undatedReason', { count: hidden.undatedInvoices, defaultValue_one: '{{count}} invoice has no date and is not counted', defaultValue_other: '{{count}} invoices have no date and are not counted' }),
        link: { to: '/finance/receivables', label: t('hidden.undatedFix', 'Open invoices') },
      });
    }
    if (hidden.truncated) {
      hiddenFigureList.push({ label: t('hidden.truncated', 'Rows beyond the limit'), reason: t('hidden.truncatedReason', 'the list is cut at 500 contracts and 3,000 work orders') });
    }
  }

  const attention = rows.filter((r) => r.state === 'figures' && (r.overBilled || (r.rate?.state === 'none' && (r.leftToBillCents ?? 0n) > 0n)));
  const sharedAttentionReason = attention.length > 1 && attention.every((r) => !r.overBilled && noRateCause(r) === noRateCause(attention[0])) ? noRateCause(attention[0]) : null;

  const capacity = facts ? workInHandSummary(rows, facts.orgCurrency, facts.monthlyCapacity) : null;
  const money = (cents: bigint, currency: string) => formatExactMoney(formatExactCents(cents), currency, getNumberLocale(), { wholeUnits: true }) ?? `${currency} ${formatExactCents(cents)}`;
  const capacityTile: StatTile | null = capacity ? {
    testId: 'wih-capacity-summary', valueTestId: 'wih-capacity-summary-months', label: t('summary.months', 'Months of work in hand'),
    value: capacity.monthsTenths !== null ? t('summary.monthsValue', '{{months}} months', { months: formatBacklogTenths(capacity.monthsTenths) }) : '—',
    sub: <>
      {capacity.capacityCents !== null ? t('summary.capacityBasis', 'Based on {{capacity}}/month', { capacity: money(capacity.capacityCents, capacity.orgCurrency) }) : t('summary.noCapacity', 'No monthly capacity set')}
      {capacity.capacityCents === null && may('manage', 'workInHandCapacity') && <> · <Link to="/administration/projects#work-in-hand-capacity" className="text-primary-text underline">{t('summary.setCapacity', 'Set capacity')}</Link></>}
      {capacity.otherCurrencies.length > 0 && <span data-testid="wih-capacity-summary-other-currencies"> · {t('summary.excludedFromMonths', '{{currencies}} not included in months (no conversion)', { currencies: capacity.otherCurrencies.map((item) => item.currency).join(', ') })}</span>}
      {(capacity.excludedIncompleteCount > 0 || facts?.truncated) && <span data-testid="wih-capacity-summary-exclusions"> · {capacity.excludedIncompleteCount > 0 && t('summary.excludedIncomplete', { count: capacity.excludedIncompleteCount })}{capacity.excludedIncompleteCount > 0 && facts?.truncated && ' · '}{facts?.truncated && t('summary.excludedTruncated')}</span>}
    </>,
  } : null;

  const managedScope = isProjectManager ? <p className="text-control text-muted-foreground">{t('managedScope', 'These figures cover only projects assigned to you.')}</p> : null;
  const frame = (body: React.ReactNode, summary?: { tiles: StatTile[] }) => (
    <ListPage
      forceFrame
      bodyInset={false}
      title={isProjectManager ? t('titleManaged', 'My work in hand') : t('title', 'Work in hand')}
      countLine={facts ? t(facts.truncated ? 'table.loadedCount' : 'table.count', {
        count: rows.filter((row) => row.state === 'figures').length,
        defaultValue_one: facts.truncated ? '{{count}} contract or work order loaded, more available' : '{{count}} contract or work order',
        defaultValue_other: facts.truncated ? '{{count}} contracts and work orders loaded, more available' : '{{count}} contracts and work orders',
      }) : undefined}
      help={<>
        <p>{t('help.leftToBill', 'Left to bill is the value not yet invoiced: the contract or work-order value less invoiced work, before tax. Draft and cancelled invoices do not count.')}</p>
        <p>{t('help.rate', 'Billing rate per month is invoiced work in the last 6 complete months, divided by the months since billing began (at most 6).')}</p>
        <p>{t('help.backlog', "Months of backlog per row is Left to bill divided by the row's billing rate. Months of work in hand divides organisation-currency work in hand by the Admin's monthly capacity; other currencies are not converted or included.")}</p>
      </>}
      helpSubject={t('title', 'Work in hand')}
      summary={summary}
      headerSubtitle={facts ? <><span data-testid="wih-as-of">{t('asOf', { date: formatDay(facts.asOf), defaultValue: 'As of {{date}}' })}</span><FigureHiddenLine compact className="text-label text-muted-foreground before:mr-2 before:content-['·']" /></> : undefined}
      banner={managedScope}
    >
      <div className="min-w-0 p-3">{body}</div>
    </ListPage>
  );

  if (query.isLoading) {
    return frame(<ListState variant="loading" shape="table" rows={5} loadingLabel={t('loading', 'Loading work in hand')} />);
  }
  if (query.isError || !facts || !hidden) {
    return frame(<ListState variant="error" title={t('error.title', 'Work in hand could not be loaded.')} retryLabel={t('error.retry', 'Try again')} onRetry={() => void query.refetch()} />);
  }

  const nothingRanked = groups.length === 0 && incompleteRows.length === 0;

  return (
    <FigureScope>
      {frame(<>
        <HiddenReport figures={hiddenFigureList} />
        {nothingRanked ? (
          <ListState variant="empty" title={t('empty.title', 'No contract is in work in hand')} action={{ label: t('empty.action', 'Open projects'), onClick: () => navigate('/projects') }} />
        ) : (
          <div className="space-y-[var(--space-panel-gap)]">
            {attention.length > 0 && (
              <Card role="region" aria-labelledby="wih-attention">
                <CardHead id="wih-attention">{t('attention.titleWithCount', 'Needs a look · {{count}}', { count: attention.length })}</CardHead>
                <CardPad>
                  {sharedAttentionReason && <p className="mb-2 text-control text-muted-foreground">{sharedAttentionReason}</p>}
                  <ul className="divide-y divide-border" data-testid="wih-attention-list">
                    {attention.slice(0, ATTENTION_ROWS).map((r) => (
                      <li key={r.id} className="text-sm">
                        <Link to={linkFor(r)} aria-label={labelFor(r)} className="grid min-h-11 items-center gap-1 py-1.5 underline-offset-4 hover:underline sm:min-h-9 sm:grid-cols-2 sm:gap-4">
                          <span className="text-primary-text">{labelFor(r)}</span>
                          {!sharedAttentionReason && <span className={r.overBilled ? 'text-destructive-text' : 'text-warning-text'}>
                            {r.overBilled ? t('attention.over', 'Billed over value') : `${t('attention.noRate', 'No billing rate')}: ${noRateCause(r)}`}
                          </span>}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </CardPad>
              </Card>
            )}
            <div className="flex justify-end">
              <ViewToggle<WipOrder>
                ariaLabel={t('sort.label', 'Order by')} semantics="toggle" value={order} onChange={setOrder}
                options={[
                  { value: 'leftToBill', label: t('sort.leftToBill', 'Left to bill'), testId: 'wih-sort-left' },
                  { value: 'backlog', label: t('sort.backlog', 'Months of backlog'), testId: 'wih-sort-backlog' },
                ]}
              />
            </div>
            {groups.map((group) => (
              <Card key={group.currency} role="region" aria-labelledby={`wih-${group.currency}`} data-testid={`wih-group-${group.currency}`}>
                <CardHead id={`wih-${group.currency}`}>{group.currency}</CardHead>
                <CardPad className="space-y-[var(--space-panel-gap)]">
                  <GroupTable group={group} />
                </CardPad>
              </Card>
            ))}
            {incompleteRows.length > 0 && (
              <Card role="region" aria-labelledby="wih-incomplete">
                <CardHead id="wih-incomplete">{t('incomplete.title', 'Figures incomplete')}</CardHead>
                <CardPad>
                  <ul className="space-y-1" data-testid="wih-incomplete-list">
                    {incompleteRows.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                        <Link to={linkFor(r)} className="min-h-11 text-primary-text underline-offset-4 hover:underline">{labelFor(r)}</Link>
                        <span className="text-muted-foreground">
                          {[
                            r.foreignCurrencyInvoiceCount > 0 ? t('incomplete.foreign', { count: r.foreignCurrencyInvoiceCount, defaultValue_one: '{{count}} invoice in another currency', defaultValue_other: '{{count}} invoices in another currency' }) : null,
                            r.unpricedInvoiceCount > 0 ? t('incomplete.unpriced', { count: r.unpricedInvoiceCount, defaultValue_one: '{{count}} invoice with no amount', defaultValue_other: '{{count}} invoices with no amount' }) : null,
                          ].filter(Boolean).join(' · ') || t('incomplete.unknown', 'Some invoices cannot be totalled')}
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardPad>
              </Card>
            )}
          </div>
        )}
      </>, { tiles: capacityTile ? [...totalsTiles, capacityTile] : totalsTiles })}
    </FigureScope>
  );
};

export default WorkInHand;

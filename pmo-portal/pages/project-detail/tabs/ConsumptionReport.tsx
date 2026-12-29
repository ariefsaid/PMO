import { ListFrame } from '@/src/components/blocks/FramedList';
import { WithheldPrice } from '@/src/components/blocks/figures';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import React, { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { SelectField } from '@/src/components/blocks/fields';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { firstContentState } from '@/src/components/shell/firstContentState';
import { breakdownTotals } from '@/src/lib/breakdownTotals';
import { BreakdownQuantity, ExpandableBreakdown } from '@/src/components/blocks/ExpandableBreakdown';
import { DataTable, type Column } from '@/src/components/templates/table';
import { useProjectConsumption, useStockLedger } from '@/src/hooks/useStock';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { formatQuantity, formatStockValue, monthRangeDates, defaultMonthRange } from '@/src/lib/stockFormat';
import { formatDay, formatUtcMonthYearFull } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import type { ConsumptionAllowanceRow, ConsumptionMonthRow, ConsumptionUnplannedRow } from '@/src/lib/db/stockReports';

const WorkItem: React.FC<{ code: string; description: string }> = ({ code, description }) => (
  <div className="min-w-0"><span className="block record-id font-semibold text-foreground">{code}</span><span className="block text-sm text-muted-foreground">{description}</span></div>
);
const Item: React.FC<{ code: string; name: string }> = ({ code, name }) => (
  <div className="min-w-0"><span className="block record-id font-semibold text-foreground">{code}</span><span className="block text-sm text-muted-foreground">{name}</span></div>
);
const Section: React.FC<{ title: string; sub?: string; children: React.ReactNode; testId?: string }> = ({ title, sub, children, testId }) => (
  <section className="flex min-w-0 flex-col gap-4">
    <div>
      <h4 className="text-group font-semibold">{title}</h4>
      {sub && <p className="text-control text-muted-foreground">{sub}</p>}
    </div>
    <ListFrame data-testid={testId} className="min-w-0">{children}</ListFrame>
  </section>
);

const MonthMovementDetails: React.FC<{ projectId: string; row: ConsumptionMonthRow }> = ({ projectId, row }) => {
  const { t } = useTranslation('stock');
  const [all, setAll] = useState(false);
  const month = row.month.slice(0, 7);
  const { from, to } = monthRangeDates(month, month);
  const q = useStockLedger({ projectId, itemId: row.itemId, boqItemId: row.boqItemId, from, to });
  if (q.isPending) return <span role="status">{t('consumption.activityLoading', 'Loading movements…')}</span>;
  if (q.isError || !q.data) return <div role="status">{t('consumption.activityUnavailable', 'Movement details are unavailable.')} <button type="button" className="min-h-11 text-primary-text underline" onClick={() => void q.refetch()}>{t('actions.retry')}</button></div>;
  const movements = q.data.pages.flatMap((page) => page.rows).filter((line) => line.kind === 'issue' || line.kind === 'return');
  const shown = all ? movements : movements.slice(0, 4);
  return <div><p className="text-muted-foreground">{t('consumption.activityCoverage', 'These are visible stock movements; other sources can also contribute to the monthly total.')}</p>
    {shown.length === 0 && !q.hasNextPage && <p>{t('consumption.activityEmpty', 'No visible stock movements.')}</p>}
    <ul>{shown.map((line) => <li key={line.id}>{formatDay(line.occurredOn)} · {line.documentId ? <Link className="text-primary-text underline" to={`/stock/documents/${line.documentId}`}>{line.documentNumber}</Link> : line.documentNumber} · {t(`consumption.activityKind.${line.kind}`, line.kind)} · {formatQuantity(line.qtyDelta, getNumberLocale())} {line.unitCode}{line.actorName ? ` · ${line.actorName}` : ''}</li>)}</ul>
    {(movements.length > 4 && !all) ? <button type="button" className="min-h-11 text-primary-text underline" onClick={() => setAll(true)}>{t('consumption.activityMore', 'Show more movements')}</button>
      : q.hasNextPage && <button type="button" className="min-h-11 text-primary-text underline" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{t('consumption.activityMore', 'Show more movements')}</button>}
  </div>;
};

/**
 * Consumption against allowance for one project (#1512 S5, FR-STK-042/043): "how much of X did this project use per month,
 * against its allowance, and who issued it". Aggregated by the server; value columns only when the server sent a value.
 */
const ConsumptionReport: React.FC<{ projectId: string }> = ({ projectId }) => {
  const { t } = useTranslation('stock');
  const maySeePrices = useMaySeePrices();
  const loc = getNumberLocale();
  const currency = useOrgCurrency();
  const organizationDay = useFxOrgDay(true);
  const orgDay = organizationDay.day;
  const [picked, setRange] = useState<{ fromMonth: string; toMonth: string } | null>(null);
  const range = picked ?? (orgDay ? defaultMonthRange(orgDay) : null);
  const { from, to } = range ? monthRangeDates(range.fromMonth, range.toMonth) : { from: '', to: '' };
  const reversed = Boolean(range && range.fromMonth > range.toMonth);                                // 'YYYY-MM' compares as text; the server would only say "invalid range"
  const q = useProjectConsumption(range && !reversed ? projectId : undefined, from, to);
  const qty = (v: string, unit: string) => <>{formatQuantity(v, loc)} <span className="text-muted-foreground">{unit}</span></>;
  const monthLabel = (iso: string) => formatUtcMonthYearFull(new Date(`${iso}T00:00:00Z`));
  const signed = (v: string) => (v.startsWith('-') || /^0(\.0+)?$/.test(v) ? formatQuantity(v, loc) : `+${formatQuantity(v, loc)}`);

  const r = q.data;
  const monthOptions = (() => {
    if (!range) return [];
    const start = Number(range.fromMonth.slice(0, 4)) - 5;
    const end = Number(range.toMonth.slice(0, 4)) + 5;
    return Array.from({ length: Math.max(1, end - start + 1) * 12 }, (_, index) => {
      const year = start + Math.floor(index / 12);
      const month = String(index % 12 + 1).padStart(2, '0');
      const value = `${year}-${month}`;
      return { value, label: formatUtcMonthYearFull(new Date(`${value}-01T00:00:00Z`)) };
    });
  })();
  const showValue = maySeePrices && (r?.months ?? []).some((m: ConsumptionMonthRow) => m.netValue !== undefined);
  const categoryValue = showValue ? breakdownTotals((r?.months ?? []).map((month) => ({ unit: currency, value: month.netValue }))) : null;
  const empty = !reversed && r && r.months.length === 0 && r.allowances.length === 0 && r.unplanned.length === 0;

  const allowanceColumns: Column<ConsumptionAllowanceRow>[] = [
    {
      key: 'workItem',
      header: t('consumption.columns.workItem'),
      rowHeader: true,
      cell: (a) => <WorkItem code={a.boqItemCode} description={a.boqDescription} />,
    },
    { key: 'item', header: t('consumption.columns.item'), cell: (a) => <Item code={a.itemCode} name={a.itemName} /> },
    { key: 'allowance', header: t('consumption.columns.allowance'), align: 'num', cell: (a) => qty(a.plannedQuantity, a.unitCode) },
    { key: 'usedToDate', header: t('consumption.columns.usedToDate'), align: 'num', cell: (a) => qty(a.netToDate, a.unitCode) },
    { key: 'variance', header: t('consumption.columns.variance'), align: 'num', cell: (a) => signed(a.variance) },
    { key: 'status', header: <span className="sr-only">{t('consumption.columns.status')}</span>, cell: (a) => (a.overAllowance ? <StatusPill variant="overdue">{t('consumption.overAllowance')}</StatusPill> : null) },
  ];
  const monthColumns: Column<ConsumptionMonthRow>[] = [
    { key: 'month', header: t('consumption.columns.month'), cell: (m) => <span className="whitespace-nowrap">{monthLabel(m.month)}</span> },
    { key: 'workItem', header: t('consumption.columns.workItem'), cell: (m) => <WorkItem code={m.boqItemCode} description={m.boqDescription} /> },
    { key: 'item', header: t('consumption.columns.item'), cell: (m) => <Item code={m.itemCode} name={m.itemName} /> },
    { key: 'issued', header: t('consumption.columns.issued'), align: 'num', cell: (m) => formatQuantity(m.issued, loc) },
    { key: 'returned', header: t('consumption.columns.returned'), align: 'num', cell: (m) => formatQuantity(m.returned, loc) },
    { key: 'net', header: t('consumption.columns.net'), align: 'num', cell: (m) => <span className="font-semibold">{qty(m.netConsumed, m.unitCode)}</span> },
    ...(showValue ? [{ key: 'value', header: t('consumption.columns.value'), kind: 'money' as const, cell: (m: ConsumptionMonthRow) => formatStockValue(m.netValue, currency, loc) }] : []),
    { key: 'issuedBy', header: t('consumption.columns.issuedBy'), cell: (m) => m.issuedBy.join(', ') },
  ];
  const unplannedColumns: Column<ConsumptionUnplannedRow>[] = [
    {
      key: 'workItem',
      header: t('consumption.columns.workItem'),
      rowHeader: true,
      cell: (u) => <WorkItem code={u.boqItemCode} description={u.boqDescription} />,
    },
    { key: 'item', header: t('consumption.columns.item'), cell: (u) => <Item code={u.itemCode} name={u.itemName} /> },
    { key: 'usedToDate', header: t('consumption.columns.usedToDate'), align: 'num', cell: (u) => qty(u.netToDate, u.unitCode) },
  ];

  // With no organization day there is no range to read: a failed day is a failed report, not one still loading.
  const firstContent = firstContentState({
    isPending: range ? !reversed && q.isPending : !organizationDay.isError,
    isError: !range || (!reversed && q.isError),
  });
  return (
    <div className="flex min-w-0 flex-col gap-4" data-first-content={firstContent}>
      {!maySeePrices && q.isSuccess && <WithheldPrice />}
      {range && <div className="grid grid-cols-2 items-end gap-3">
        <SelectField label={t('consumption.from')} value={range.fromMonth} options={monthOptions} onChange={(value) => value && setRange({ ...range, fromMonth: value })} />
        <SelectField label={t('consumption.to')} value={range.toMonth} options={monthOptions} onChange={(value) => value && setRange({ ...range, toMonth: value })} />
      </div>}

      {reversed && <p role="alert" className="text-sm text-destructive-text">{t('consumption.rangeReversed')}</p>}
      {(!range || (!reversed && q.isPending)) && <ListState variant="loading" rows={4} framed />}
      {!reversed && q.isError && (
        <ListState variant="error" title={t('consumption.errorTitle')} sub={t('consumption.errorSub')} retryLabel={t('actions.retry')} onRetry={() => void q.refetch()} />
      )}
      {empty && <ListState variant="empty" icon="folder" title={t('consumption.empty')} />}

      {!reversed && r && !empty && (
        <>
          {r.allowances.length > 0 && (
            <Section title={t('consumption.allowanceTitle')} sub={t('consumption.allowanceSub')} testId="consumption-phone-allowances">
              <DataTable<ConsumptionAllowanceRow> tableId="consumption-report-1"
                embedded
                sortable={false}
                rows={r.allowances}
                columns={allowanceColumns}
                rowKey={(a) => a.id}
                accessibleName={t('consumption.allowanceTitle')}
              />
            </Section>
          )}

          {r.months.length > 0 && <ExpandableBreakdown title={t('consumption.activity', 'Material activity')}
            categoryQuantity={<BreakdownQuantity rows={r.months.map((month) => ({ unit: month.unitCode, value: month.netConsumed }))} />}
            itemLabel={t('consumption.columns.item')} quantityLabel={t('consumption.columns.net')}
            categoryActual={showValue ? categoryValue?.[0] ? formatStockValue(categoryValue[0].value, currency, loc) : '—' : undefined}
            actualLabel={showValue ? t('consumption.columns.value') : undefined} showAllLabel={t('consumption.activityMore', 'Show more movements')}
            testId="project-material-breakdown" items={r.months.map((month) => ({
              key: `${month.month}:${month.boqItemId}:${month.itemId}`, label: `${monthLabel(month.month)} · ${month.itemName} · ${month.itemCode} · ${month.boqItemCode} · ${month.boqDescription}`,
              quantity: qty(month.netConsumed, month.unitCode), actual: showValue ? formatStockValue(month.netValue, currency, loc) : undefined,
              detail: <MonthMovementDetails projectId={projectId} row={month} />,
            }))} />}

          <Section title={t('consumption.monthTitle')} sub={t('consumption.monthSub')} testId="consumption-phone-months">
            {r.months.length === 0 ? (
              <p className="px-3 py-4 text-sm text-muted-foreground">{t('consumption.noMonths')}</p>
            ) : (
              <DataTable<ConsumptionMonthRow> tableId="consumption-report-2"
                embedded
                sortable={false}
                rows={r.months}
                columns={monthColumns}
                rowKey={(m) => `${m.month}:${m.boqItemId}:${m.itemId}`}
                accessibleName={t('consumption.monthTitle')}
              />
            )}
          </Section>

          {r.unplanned.length > 0 && (
            <Section title={t('consumption.unplannedTitle')} sub={t('consumption.unplannedSub')} testId="consumption-phone-unplanned">
              <DataTable<ConsumptionUnplannedRow> tableId="consumption-report-3"
                embedded
                sortable={false}
                rows={r.unplanned}
                columns={unplannedColumns}
                rowKey={(u) => `${u.boqItemId}:${u.itemId}`}
                accessibleName={t('consumption.unplannedTitle')}
              />
            </Section>
          )}
        </>
      )}
    </div>
  );
};

export default ConsumptionReport;

import { WithheldPrice } from '@/src/components/ui/WithheldPrice';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SelectField } from '@/src/components/blocks/fields';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useProjectConsumption } from '@/src/hooks/useStock';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { formatQuantity, formatStockValue, monthRangeDates, defaultMonthRange } from '@/src/lib/stockFormat';
import { formatUtcMonthYearFull } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import type { ConsumptionMonthRow } from '@/src/lib/db/stockReports';

const th = 'px-4 py-2 text-sm font-normal text-muted-foreground';
const thText = `${th} text-left`;
const thNum = `${th} text-right tabular-nums`;
const td = 'px-4 py-2 align-baseline text-sm';
const tdNum = `${td} text-right tabular-nums whitespace-nowrap`;
const phoneMetric = (label: string, value: React.ReactNode, className?: string) => (
  <div className={className}>
    <dt className="text-control text-muted-foreground">{label}</dt>
    <dd className="break-words text-control text-foreground">{value}</dd>
  </div>
);

const WorkItem: React.FC<{ code: string; description: string }> = ({ code, description }) => (
  <div className="min-w-0"><span className="block record-id font-semibold text-foreground">{code}</span><span className="block text-sm text-muted-foreground">{description}</span></div>
);
const Item: React.FC<{ code: string; name: string }> = ({ code, name }) => (
  <div className="min-w-0"><span className="block record-id font-semibold text-foreground">{code}</span><span className="block text-sm text-muted-foreground">{name}</span></div>
);
const Section: React.FC<{ title: string; sub?: string; children: React.ReactNode }> = ({ title, sub, children }) => (
  <section className="flex min-w-0 flex-col gap-4">
    <div>
      <h4 className="text-group font-semibold">{title}</h4>
      {sub && <p className="text-control text-muted-foreground">{sub}</p>}
    </div>
    {/* Focusable so a keyboard user can scroll a wide table at phone width (axe scrollable-region-focusable). */}
    <div tabIndex={0} role="group" aria-label={title} className="overflow-x-auto rounded-lg border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{children}</div>
  </section>
);

/**
 * Consumption against allowance for one project (#1512 S5, FR-STK-042/043): "how much of X did this project use per month,
 * against its allowance, and who issued it". Aggregated by the server; value columns only when the server sent a value.
 */
const ConsumptionReport: React.FC<{ projectId: string }> = ({ projectId }) => {
  const { t } = useTranslation('stock');
  const maySeePrices = useMaySeePrices();
  const loc = getNumberLocale();
  const currency = useOrgCurrency();
  const orgDay = useFxOrgDay(true).day;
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
  const empty = !reversed && r && r.months.length === 0 && r.allowances.length === 0 && r.unplanned.length === 0;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {!maySeePrices && q.isSuccess && <WithheldPrice />}
      {range && <div className="grid grid-cols-2 items-end gap-3">
        <SelectField label={t('consumption.from')} value={range.fromMonth} options={monthOptions} onChange={(value) => value && setRange({ ...range, fromMonth: value })} />
        <SelectField label={t('consumption.to')} value={range.toMonth} options={monthOptions} onChange={(value) => value && setRange({ ...range, toMonth: value })} />
      </div>}

      {reversed && <p role="alert" className="text-sm text-destructive-text">{t('consumption.rangeReversed')}</p>}
      {(!range || (!reversed && q.isPending)) && <div className="rounded-lg border border-border bg-card"><ListState variant="loading" rows={4} /></div>}
      {!reversed && q.isError && (
        <ListState variant="error" title={t('consumption.errorTitle')} sub={t('consumption.errorSub')} retryLabel={t('actions.retry')} onRetry={() => void q.refetch()} />
      )}
      {empty && <ListState variant="empty" icon="folder" title={t('consumption.empty')} />}

      {!reversed && r && !empty && (
        <>
          {r.allowances.length > 0 && (
            <Section title={t('consumption.allowanceTitle')} sub={t('consumption.allowanceSub')}>
              <table className="hidden w-full min-w-[40rem] sm:table" aria-label={t('consumption.allowanceTitle')}>
                <thead className="border-b border-border"><tr>
                  <th scope="col" className={thText}>{t('consumption.columns.workItem')}</th>
                  <th scope="col" className={thText}>{t('consumption.columns.item')}</th>
                  <th scope="col" className={thNum}>{t('consumption.columns.allowance')}</th>
                  <th scope="col" className={thNum}>{t('consumption.columns.usedToDate')}</th>
                  <th scope="col" className={thNum}>{t('consumption.columns.variance')}</th>
                  <th scope="col" className={thText}><span className="sr-only">{t('consumption.columns.status')}</span></th>
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {r.allowances.map((a) => (
                    <tr key={a.id}>
                      <td className={td}><WorkItem code={a.boqItemCode} description={a.boqDescription} /></td>
                      <td className={td}><Item code={a.itemCode} name={a.itemName} /></td>
                      <td className={tdNum}>{qty(a.plannedQuantity, a.unitCode)}</td>
                      <td className={tdNum}>{qty(a.netToDate, a.unitCode)}</td>
                      <td className={`${tdNum} `}>{signed(a.variance)}</td>
                      <td className={td}>{a.overAllowance && <StatusPill variant="overdue">{t('consumption.overAllowance')}</StatusPill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="divide-y divide-border sm:hidden" aria-label={t('consumption.allowanceTitle')} data-testid="consumption-phone-allowances">
                {r.allowances.map((a) => (
                  <li key={a.id} className="min-w-0 space-y-2 p-4 text-control">
                    <dl className="grid min-w-0 grid-cols-2 gap-3">
                      {phoneMetric(t('consumption.columns.workItem'), <WorkItem code={a.boqItemCode} description={a.boqDescription} />, 'min-w-0')}
                      {phoneMetric(t('consumption.columns.item'), <Item code={a.itemCode} name={a.itemName} />, 'min-w-0')}
                    </dl>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                      {phoneMetric(t('consumption.columns.allowance'), qty(a.plannedQuantity, a.unitCode))}
                      {phoneMetric(t('consumption.columns.usedToDate'), qty(a.netToDate, a.unitCode))}
                      {phoneMetric(t('consumption.columns.variance'), signed(a.variance), a.overAllowance ? 'font-semibold' : undefined)}
                      {a.overAllowance && <div><dt className="text-control text-muted-foreground">{t('consumption.columns.status')}</dt><dd><StatusPill variant="overdue">{t('consumption.overAllowance')}</StatusPill></dd></div>}
                    </dl>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title={t('consumption.monthTitle')} sub={t('consumption.monthSub')}>
            {r.months.length === 0 ? (
              <p className="px-3 py-4 text-sm text-muted-foreground">{t('consumption.noMonths')}</p>
            ) : (
              <>
              <table className="hidden w-full min-w-[48rem] sm:table" aria-label={t('consumption.monthTitle')}>
                <thead className="border-b border-border"><tr>
                  <th scope="col" className={thText}>{t('consumption.columns.month')}</th>
                  <th scope="col" className={thText}>{t('consumption.columns.workItem')}</th>
                  <th scope="col" className={thText}>{t('consumption.columns.item')}</th>
                  <th scope="col" className={thNum}>{t('consumption.columns.issued')}</th>
                  <th scope="col" className={thNum}>{t('consumption.columns.returned')}</th>
                  <th scope="col" className={thNum}>{t('consumption.columns.net')}</th>
                  {showValue && <th scope="col" className={thNum}>{t('consumption.columns.value')}</th>}
                  <th scope="col" className={thText}>{t('consumption.columns.issuedBy')}</th>
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {r.months.map((m) => (
                    <tr key={`${m.month}:${m.boqItemId}:${m.itemId}`}>
                      <td className={`${td} whitespace-nowrap`}>{monthLabel(m.month)}</td>
                      <td className={td}><WorkItem code={m.boqItemCode} description={m.boqDescription} /></td>
                      <td className={td}><Item code={m.itemCode} name={m.itemName} /></td>
                      <td className={tdNum}>{formatQuantity(m.issued, loc)}</td>
                      <td className={tdNum}>{formatQuantity(m.returned, loc)}</td>
                      <td className={`${tdNum} font-semibold`}>{qty(m.netConsumed, m.unitCode)}</td>
                      {showValue && <td className={tdNum}>{formatStockValue(m.netValue, currency, loc)}</td>}
                      <td className={td}>{m.issuedBy.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="divide-y divide-border sm:hidden" aria-label={t('consumption.monthTitle')} data-testid="consumption-phone-months">
                {r.months.map((m) => (
                  <li key={`${m.month}:${m.boqItemId}:${m.itemId}`} className="min-w-0 space-y-2 p-4 text-control">
                    <dl className="grid min-w-0 grid-cols-2 gap-3">
                      {phoneMetric(t('consumption.columns.month'), monthLabel(m.month))}
                      {phoneMetric(t('consumption.columns.workItem'), <WorkItem code={m.boqItemCode} description={m.boqDescription} />, 'min-w-0')}
                      {phoneMetric(t('consumption.columns.item'), <Item code={m.itemCode} name={m.itemName} />, 'min-w-0')}
                    </dl>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                      {phoneMetric(t('consumption.columns.issued'), formatQuantity(m.issued, loc))}
                      {phoneMetric(t('consumption.columns.returned'), formatQuantity(m.returned, loc))}
                      {phoneMetric(t('consumption.columns.net'), qty(m.netConsumed, m.unitCode), 'font-semibold')}
                      {showValue && phoneMetric(t('consumption.columns.value'), formatStockValue(m.netValue, currency, loc))}
                      {phoneMetric(t('consumption.columns.issuedBy'), m.issuedBy.join(', '), 'col-span-2')}
                    </dl>
                  </li>
                ))}
              </ul>
              </>
            )}
          </Section>

          {r.unplanned.length > 0 && (
            <Section title={t('consumption.unplannedTitle')} sub={t('consumption.unplannedSub')}>
              <table className="hidden w-full min-w-[32rem] sm:table" aria-label={t('consumption.unplannedTitle')}>
                <thead className="border-b border-border"><tr>
                  <th scope="col" className={thText}>{t('consumption.columns.workItem')}</th>
                  <th scope="col" className={thText}>{t('consumption.columns.item')}</th>
                  <th scope="col" className={thNum}>{t('consumption.columns.usedToDate')}</th>
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {r.unplanned.map((u) => (
                    <tr key={`${u.boqItemId}:${u.itemId}`}>
                      <td className={td}><WorkItem code={u.boqItemCode} description={u.boqDescription} /></td>
                      <td className={td}><Item code={u.itemCode} name={u.itemName} /></td>
                      <td className={tdNum}>{qty(u.netToDate, u.unitCode)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="divide-y divide-border sm:hidden" aria-label={t('consumption.unplannedTitle')} data-testid="consumption-phone-unplanned">
                {r.unplanned.map((u) => (
                  <li key={`${u.boqItemId}:${u.itemId}`} className="min-w-0 space-y-2 p-4 text-control">
                    <dl className="grid min-w-0 grid-cols-2 gap-3">
                      {phoneMetric(t('consumption.columns.workItem'), <WorkItem code={u.boqItemCode} description={u.boqDescription} />, 'min-w-0')}
                      {phoneMetric(t('consumption.columns.item'), <Item code={u.itemCode} name={u.itemName} />, 'min-w-0')}
                    </dl>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                      {phoneMetric(t('consumption.columns.usedToDate'), qty(u.netToDate, u.unitCode))}
                    </dl>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </div>
  );
};

export default ConsumptionReport;

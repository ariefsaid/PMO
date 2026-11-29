import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListState, RecordSection } from '@/src/components/ui';
import { formatExactDecimal, formatNumberExact, formatTableMoney } from '@/src/lib/format';
import { pickLineRate } from '@/src/lib/workOrderScopeRate';
import type { ScopeProgress } from '@/src/lib/workOrderProgress';

/** What a person who sees prices adds (#3191); null/absent = the table as it was. `areaRates`: the work order's area rate per contract line. */
export interface ScopePrices { currency: string; areaRates: Record<string, string> | undefined; pending: boolean; error: boolean }
interface Props { projectId: string; progress: ScopeProgress | null; isPending: boolean; isError: boolean; onRetry: () => void; prices?: ScopePrices | null }

/** Scope and progress (FR-WORP-020): BoQ lines on this work order with accepted-to-date quantity and percent. */
export const ScopeSection: React.FC<Props> = ({ projectId, progress, isPending, isError, onRetry, prices }) => {
  const { t } = useTranslation('workOrders');
  const title = t('scope.title', 'Scope and progress');
  if (isPending) return <RecordSection title={title}><ListState variant="loading" rows={2} /></RecordSection>;
  if (isError || !progress) {
    return <RecordSection title={title}><ListState variant="error" title={t('scope.error', "Couldn't load the scope")} onRetry={onRetry} /></RecordSection>;
  }
  if (progress.lines.length === 0) {
    return (
      <RecordSection title={title}>
        <p className="text-control text-muted-foreground">
          {t('scope.empty', 'No contract lines are allocated to this work order yet.')}{' '}
          <Link className="underline" to={`/projects/${projectId}/work-orders`}>{t('scope.allocate', 'Allocate lines on the project')}</Link>
        </p>
      </RecordSection>
    );
  }
  const rateCells = (l: ScopeProgress['lines'][number]) => {
    if (!prices) return null;
    const mute = 'text-muted-foreground';
    if (prices.pending || prices.error || !prices.areaRates) {
      const text = prices.error ? t('scope.rateUnavailable', 'Rate unavailable') : '…';
      return [<span key="r" className={mute}>{text}</span>, <span key="v" className={mute}>—</span>];
    }
    const picked = pickLineRate({ contractRate: l.rate, areaRate: prices.areaRates[l.boqItemId], quantity: l.allocated });
    if (picked.kind === 'none') {
      return [
        <span key="r"><span className={mute}>{t('scope.noRate', 'No rate')}</span>
          <Link className="block underline" to={`/projects/${projectId}/contract?open=${encodeURIComponent(l.boqItemId)}&openType=billingBoq`}>{t('scope.openRates', 'Open in the rate list')}</Link></span>,
        <span key="v" className={mute} data-testid={`scope-value-${l.boqItemId}`}>—</span>,
      ];
    }
    return [
      <span key="r"><span data-testid={`scope-rate-${l.boqItemId}`}>{formatExactDecimal(picked.rate)}</span>
        <span className={`block text-sm ${mute}`}>{picked.kind === 'area' ? t('scope.areaRate', 'Area rate') : t('scope.contractRate', 'Contract rate')}</span></span>,
      <span key="v" data-testid={`scope-value-${l.boqItemId}`}>{formatTableMoney(picked.value, prices.currency) ?? '—'}</span>,
    ];
  };
  const pct = (v: number | null) => (v == null ? '—' : `${formatNumberExact(Math.round(v * 10) / 10)}%`);
  return (
    <RecordSection title={title}>
      <div className="overflow-x-auto">
        <table className="w-full text-control" data-testid="scope-lines">
          <thead className="max-sm:sr-only"><tr className="text-muted-foreground">
            <th scope="col" className="pb-2 pr-4 text-left font-normal">{t('scope.col.line', 'Contract line')}</th>
            <th scope="col" className="pb-2 pr-4 text-right font-normal">{t('scope.col.accepted', 'Accepted')}</th>
            {prices && <>
              <th scope="col" className="pb-2 pr-4 text-right font-normal">{t('scope.col.rate', 'Rate ({{currency}})', { currency: prices.currency })}</th>
              <th scope="col" className="pb-2 pr-4 text-right font-normal">{t('scope.col.value', 'Line value')}</th>
            </>}
            <th scope="col" className="w-20 pb-2 text-right font-normal">{t('scope.col.percent', 'Complete')}</th>
          </tr></thead>
          <tbody>
            {progress.lines.map((l) => (
              <tr key={l.id} className="border-t border-border max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4 max-sm:py-3" data-testid={`scope-line-${l.boqItemId}`}>
                <td className="py-2.5 pr-4 align-baseline max-sm:col-span-2 max-sm:py-0">
                  <span className="whitespace-nowrap font-medium">{l.itemCode ?? '—'}</span>
                  {l.description && <span className="block text-muted-foreground sm:ml-2 sm:inline">{l.description}</span>}
                </td>
                <td className="whitespace-nowrap py-2.5 pr-4 text-right align-baseline tabular-nums max-sm:pr-0 max-sm:text-left max-sm:pb-0">
                  <span className="block text-muted-foreground sm:hidden">{t('scope.col.accepted', 'Accepted')}</span>{l.lumpSum
                    ? t('scope.lump', '{{done}} of {{all}}', { done: pct(l.accepted * 100), all: pct(l.allocated * 100) })
                    : t('scope.qty', '{{done}} of {{all}} {{unit}}', { done: formatNumberExact(l.accepted), all: formatNumberExact(l.allocated), unit: l.unit ?? '' })}
                </td>
                {prices && (() => {
                  const [rate, value] = rateCells(l) ?? [];
                  return <>
                    <td className="py-2.5 pr-4 text-right align-baseline tabular-nums max-sm:pr-0 max-sm:text-left"><span className="block text-muted-foreground sm:hidden">{t('scope.col.rate', 'Rate ({{currency}})', { currency: prices.currency })}</span>{rate}</td>
                    <td className="whitespace-nowrap py-2.5 pr-4 text-right align-baseline tabular-nums max-sm:pr-0 max-sm:text-left"><span className="block text-muted-foreground sm:hidden">{t('scope.col.value', 'Line value')}</span>{value}</td>
                  </>;
                })()}
                <td className="py-2.5 text-right align-baseline font-medium tabular-nums"><span className="block font-normal text-muted-foreground sm:hidden">{t('scope.col.percent', 'Complete')}</span><span data-testid={`scope-pct-${l.boqItemId}`}>{pct(l.percent)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </RecordSection>
  );
};

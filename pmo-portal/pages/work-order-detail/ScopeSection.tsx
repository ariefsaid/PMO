import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table';
import { formatNumberExact, formatTableMoney } from '@/src/lib/format';
import { pickLineRate } from '@/src/lib/workOrderScopeRate';
import type { ScopeLineRates } from '@/src/lib/repositories/workOrderLists';
import type { ScopeLine, ScopeProgress } from '@/src/lib/workOrderProgress';

/** What a person who sees prices adds (#3191); null or absent = the table without prices. `rates`: the gated read, per contract line. */
export interface ScopePrices { currency: string; rates: Record<string, ScopeLineRates> | undefined; pending: boolean; error: boolean }
interface Props { projectId: string; workOrderId: string; progress: ScopeProgress | null; isPending: boolean; isError: boolean; onRetry: () => void; prices?: ScopePrices | null }

/** Scope and progress (FR-WORP-020): BoQ lines on this work order with accepted-to-date quantity and percent. */
export const ScopeSection: React.FC<Props> = ({ projectId, workOrderId, progress, isPending, isError, onRetry, prices }) => {
  const { t } = useTranslation('workOrders');
  const title = t('scope.title', 'Scope and progress');
  if (isPending) return <RecordSection title={title} subline={t('recordFrame.scope', 'Allocated contract lines and accepted progress.')}><ListState variant="loading" rows={2} /></RecordSection>;
  if (isError || !progress) {
    return <RecordSection title={title} subline={t('recordFrame.scope', 'Allocated contract lines and accepted progress.')}><ListState variant="error" title={t('scope.error', 'The scope could not be loaded.')} onRetry={onRetry} /></RecordSection>;
  }
  if (progress.lines.length === 0) {
    return (
      <RecordSection title={title} subline={t('recordFrame.scope', 'Allocated contract lines and accepted progress.')}>
        <p className="text-control text-muted-foreground">
          {t('scope.empty', 'No contract lines are allocated to this work order yet.')}{' '}
          <Link className="underline" to={`/projects/${encodeURIComponent(projectId)}/orders?wo=${encodeURIComponent(workOrderId)}`}>{t('scope.allocate', 'Allocate lines on the project')}</Link>
        </p>
      </RecordSection>
    );
  }
  const pct = (v: number | null) => (v == null ? '—' : `${formatNumberExact(Math.round(v * 10) / 10)}%`);
  const priced = (l: ScopeLine) => {
    const rates = prices?.error ? undefined : prices?.rates?.[l.boqItemId];
    return rates ? pickLineRate({ ...rates, quantity: l.allocated }) : null;
  };
  const priceColumns: Column<ScopeLine>[] = prices ? [
    {
      key: 'rate',
      header: t('scope.col.rate', 'Rate ({{currency}})', { currency: prices.currency }),
      align: 'num',
      cell: (l) => {
        const picked = priced(l);
        if (!picked) return <span className="text-muted-foreground">{prices.pending ? '…' : t('scope.rateUnavailable', 'Rate unavailable')}</span>;
        if (picked.kind === 'none') {
          return <><span className="text-muted-foreground">{t('scope.noRate', 'No rate')}</span>
            <Link className="block underline" to={`/projects/${encodeURIComponent(projectId)}/contract?open=${encodeURIComponent(l.boqItemId)}&openType=billingBoq`}>{t('scope.openRates', 'Open in the rate list')}</Link></>;
        }
        return <><span data-testid={`scope-rate-${l.boqItemId}`}>{formatNumberExact(Number(picked.rate))}</span>
          <span className="block text-sm text-muted-foreground">{picked.kind === 'area' ? t('scope.areaRate', 'Area rate') : t('scope.contractRate', 'Contract rate')}</span></>;
      },
    },
    {
      key: 'value',
      header: t('scope.col.value', 'Line value'),
      align: 'num',
      cell: (l) => {
        const picked = priced(l);
        return <span data-testid={`scope-value-${l.boqItemId}`}>{picked && picked.kind !== 'none' ? formatTableMoney(picked.value, prices.currency) ?? '—' : '—'}</span>;
      },
    },
  ] : [];
  const columns: Column<ScopeLine>[] = [
    {
      key: 'line',
      header: t('scope.col.line', 'Contract line'),
      kind: 'primary',
      cell: (l) => <span className="whitespace-nowrap">{l.itemCode ?? '—'}</span>,
      primaryTitle: (l) => l.itemCode ?? '',
      secondaryCell: (l) => l.description ?? null,
    },
    {
      key: 'accepted',
      header: t('scope.col.accepted', 'Accepted'),
      align: 'num',
      cell: (l) => (l.lumpSum
        ? t('scope.lump', '{{done}} of {{all}}', { done: pct(l.accepted * 100), all: pct(l.allocated * 100) })
        : t('scope.qty', '{{done}} of {{all}} {{unit}}', { done: formatNumberExact(l.accepted), all: formatNumberExact(l.allocated), unit: l.unit ?? '' })),
    },
    ...priceColumns,
    {
      key: 'percent',
      header: t('scope.col.percent', 'Complete'),
      align: 'num',
      cell: (l) => <span data-testid={`scope-pct-${l.boqItemId}`}>{pct(l.percent)}</span>,
    },
  ];
  return (
    <RecordSection title={title} subline={t('recordFrame.scope', 'Allocated contract lines and accepted progress.')} flush>
      <div data-testid="scope-lines">
        <DataTable<ScopeLine>
          embedded
          rows={progress.lines}
          columns={columns}
          rowKey={(l) => l.id}
          rowTestId={(l) => `scope-line-${l.boqItemId}`}
          tableId="work-order-scope-lines"
          accessibleName={title}
        />
      </div>
    </RecordSection>
  );
};

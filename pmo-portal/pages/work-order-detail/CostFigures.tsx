import React from 'react';
import { useTranslation } from 'react-i18next';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { formatTableMoney } from '@/src/lib/format';
import { planVariance } from '@/src/lib/workOrderPlanVsActual';
import type { WorkOrderFigures, PvaWorkOrder } from '@/src/lib/workOrderPlanVsActual';

interface Props {
  work?: PvaWorkOrder;
  figures?: WorkOrderFigures;
  failed?: boolean;
  /** The rollup is still being read: every tile keeps its icon and label and shows a skeleton. */
  loading?: boolean;
  retry: () => void;
  /** Opens the cost ledger, which the cost tab does not draw by default. */
  onOpenLedger?: () => void;
  /** How many categories are over their own plan. Shown in the difference caption once category plans are known. */
  overCategories?: number;
  onOpenPlan?: () => void;
}

/** The six values are the existing work-order rollup and its existing variance helper. */
export const CostFigures: React.FC<Props> = ({ work, figures, failed = false, loading = false, retry, onOpenLedger, overCategories = 0, onOpenPlan }) => {
  const { t } = useTranslation('workOrderPva');
  const variance = figures ? planVariance(figures.plan.direct_budget, figures.direct) : null;
  const currency = work?.currency ?? '';
  const money = (value: string | null | undefined) => value == null ? null : formatTableMoney(value, currency);
  const revenue = work?.revenueComplete ? work.revenue : null;
  const zero = (value: string | null | undefined) => value != null && /^-?0(?:\.0+)?$/.test(value);
  const entries = [
    { key: 'plan', label: t('figures.plan', 'Cost plan'), value: figures?.plan.direct_budget, caption: zero(figures?.plan.direct_budget) ? t('figures.zeroPlan', 'Direct cost plan is zero') : t('figures.planBasis', 'Direct cost, whole work order') },
    { key: 'actual', label: t('figures.actual', 'Actual cost'), value: figures?.direct, caption: zero(figures?.direct) ? t('figures.zeroActual', 'Recorded direct cost is zero') : t('figures.actualBasis', 'Recorded direct cost') },
    { key: 'difference', label: t('figures.difference', 'Cost difference'), value: variance?.by, caption: variance?.state === 'over' ? (overCategories > 0 ? t('figures.overCategories', { count: overCategories, defaultValue_one: 'Over plan, {{count}} category', defaultValue_other: 'Over plan, {{count}} categories' }) : t('figures.overBasis', 'Over the direct cost plan')) : t('figures.leftBasis', 'Remaining direct cost plan') },
    { key: 'revenue', oldId: 'wo-page-pva-revenue', label: t('figures.revenue', 'Billed revenue'), value: revenue, caption: zero(revenue) ? t('figures.zeroRevenue', 'Billed revenue is zero') : t('figures.revenueBasis', 'Invoices for this work order') },
    { key: 'margin', oldId: 'wo-page-pva-direct-margin', label: t('figures.margin', 'Direct margin'), value: figures?.directMargin.amount, caption: t('figures.marginBasis', 'Revenue less direct cost') },
    { key: 'result', oldId: 'wo-page-pva-result', label: t('figures.result', 'After shared cost'), value: figures?.result.amount, caption: t('figures.resultBasis', 'Margin less shared cost') },
  ];
  const unknown = loading ? [] : entries.filter((entry) => entry.value == null);
  return <div data-testid="wo-cost-figures">
    <KPIRow aria-label={t('figures.title', 'Cost and margin')} className="grid-cols-2 min-[900px]:grid-cols-3">
      {entries.map((entry) => <div key={entry.key} data-testid={`wo-cost-figure-${entry.key}`}><KPITile testId={entry.oldId} icon="dollar" tone={entry.key === 'difference' && variance?.state === 'over' ? 'red' : ['revenue', 'margin', 'result'].includes(entry.key) ? 'green' : 'blue'} loading={loading} label={entry.label} value={money(entry.value)} caption={entry.caption} keepWhenUnknown negative={entry.key === 'difference' && variance?.state === 'over'} error={failed} onRetry={failed ? retry : undefined} /></div>)}
    </KPIRow>
    {!failed && unknown.length > 0 && <p className="mt-3 text-control text-muted-foreground" data-testid="wo-cost-figures-recovery">{t('figures.unknownList', 'Unknown figures: {{figures}}.', { figures: unknown.map((entry) => entry.label).join(', ') })} {' '}{figures?.plan.direct_budget == null && <span>{t('figures.noPlanReason', 'No direct cost plan is recorded')}. </span>}{figures?.direct == null && <span>{t('figures.noCostReason', 'Direct cost cannot be determined')}. </span>}{work && (!work.revenueComplete || work.revenue === null) && <span>{t('revenueUnknown', 'Revenue unknown')}. </span>}{(figures?.directMargin.reason === 'different-currencies' || figures?.result.reason === 'different-currencies') && <span>{t('figures.currencyReason', 'Costs include another currency')}. </span>}{t('figures.reviewReason', 'Review the underlying cost records and plan.')} {' '}{figures?.plan.direct_budget == null && onOpenPlan && <><button type="button" className="text-primary-text" onClick={onOpenPlan}>{t('figures.fixPlan', 'Enter plan')}</button>{' · '}</>}{onOpenLedger ? <button type="button" className="text-primary-text" onClick={onOpenLedger}>{t('figures.reviewCosts', 'Review cost records')}</button> : <a className="text-primary-text" href="#work-order-cost-ledger">{t('figures.reviewCosts', 'Review cost records')}</a>}</p>}
  </div>;
};

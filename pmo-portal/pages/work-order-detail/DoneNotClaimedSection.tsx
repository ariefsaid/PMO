import React from 'react';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { ListState } from '@/src/components/blocks/ListState';
import { useBillingPlanCandidates } from '@/src/hooks/useBillingPlan';
import { formatCurrency, formatNumberExact } from '@/src/lib/format';

/**
 * #3130: what this work order can still claim: accepted (confirmed BAST) quantity not yet on a claim, per contract line, with its
 * value and the total. The billing plan's own read (`billing_plan_candidates`, one derivation in the database), narrowed to this work
 * order; nothing here raises a claim. Shown to the same readers as the invoice figures.
 */
export const DoneNotClaimedSection: React.FC<{ projectId: string; workOrderId: string }> = ({ projectId, workOrderId }) => {
  const { t } = useTranslation('workOrders');
  // #3130 review M1: read only this work order (filtered in the database, before the read's bound).
  const q = useBillingPlanCandidates(projectId, useAfterFirstData(), workOrderId);
  const title = t('billing.doneNotClaimed.title', 'Done, not yet claimed');
  const rows = (q.data?.rows ?? []).filter((c) => c.workOrderId === workOrderId);
  const currency = rows[0]?.currency ?? '';
  const totalCents = rows.reduce((sum, c) => sum + Math.round(c.value * 100), 0);
  return (
    <RecordSection title={title} data-testid="wo-done-not-claimed">
      {/* A read held back until the opening screen is ready is idle, not loading: a skeleton here would keep that screen from ever being ready. */}
      {q.isPending && q.fetchStatus !== 'idle' && <ListState variant="loading" rows={1} />}
      {q.isError && <ListState variant="error" title={t('billing.doneNotClaimed.loadError', 'The work not yet claimed could not be loaded.')} onRetry={() => void q.refetch()} />}
      {/* A capped read is never "all claimed": it says how many lines it covers. */}
      {q.data?.truncated && <p className="text-control text-muted-foreground" data-testid="wo-done-not-claimed-capped">
        {t('billing.doneNotClaimed.capped', 'Showing the first {{count}} lines only; more accepted work is waiting to be claimed.', { count: rows.length })}
      </p>}
      {q.data && !q.data.truncated && rows.length === 0 && <p className="text-control text-muted-foreground">{t('billing.doneNotClaimed.allClaimed', 'All accepted work on this work order is claimed.')}</p>}
      {rows.length > 0 && <>
        <ul aria-label={title} className="divide-y divide-border">
          {rows.map((c) => (
            <li key={c.key} className="flex min-h-11 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
              <span className="min-w-0">
                <span className="block text-control font-medium">{c.kind === 'line' ? `${c.itemCode ?? ''} ${c.description ?? ''}`.trim() : (c.description ?? t('billing.doneNotClaimed.moneyOnly', 'No contract lines'))}</span>
                {c.kind === 'line' && c.unclaimedQuantity !== null && <span className="block text-control text-muted-foreground">
                  {t('billing.doneNotClaimed.unclaimedQty', { defaultValue: '{{qty}} {{unit}} accepted, not claimed', qty: formatNumberExact(c.unclaimedQuantity), unit: c.unit ?? '' })}
                </span>}
              </span>
              <span className="tabular-nums text-control font-medium">{formatCurrency(c.value, c.currency)}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-baseline justify-between gap-2 border-t border-border pt-2 font-medium" data-testid="wo-done-not-claimed-total">
          <span>{q.data?.truncated ? t('billing.doneNotClaimed.leftToClaimShown', 'Left to claim on the lines shown') : t('billing.doneNotClaimed.leftToClaim', 'Left to claim')}</span>
          <span className="tabular-nums">{formatCurrency(totalCents / 100, currency)}</span>
        </div>
      </>}
    </RecordSection>
  );
};

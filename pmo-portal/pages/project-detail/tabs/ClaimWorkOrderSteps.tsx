import React, { useContext } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '@/src/auth/AuthContext';
import { useWorkOrderSteps } from '@/src/hooks/useBillingSteps';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { formatIsoDay } from '@/src/lib/format';
import { stepStatus } from '@/src/lib/workOrderBillingSteps';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusPill } from '@/src/components/blocks/StatusPill';

/** The list starts open up to this many steps (#3865). */
const OPEN_UP_TO = 6;

/**
 * The claim's link to its work order's billing steps (billing-steps.spec.md FR-WBS-009): the list lives on the work order and is not
 * copied here, so the claim shows where the chain stands and opens it. Shows only the steps the viewer may see; nothing when the work
 * order has none. Advisory: the claim's own steps above are what gate its invoice, and the block says so (#3865). Read-only: no action
 * belongs here.
 */
const Body: React.FC<{ workOrderId: string }> = ({ workOrderId }) => {
  const { t } = useTranslation('billingSteps');
  const query = useWorkOrderSteps(workOrderId);
  // Off: this only looks at the orders the drawer's page already loaded, for the number. It never starts a read.
  const orders = useProjectWorkOrders(query.data?.[0]?.projectId ?? '', false);
  if (query.isError) return <ListState variant="error" title={t('loadError', 'The billing steps could not be loaded.')} onRetry={() => void query.refetch()} />;
  if (query.isPending) return <ListState variant="loading" rows={2} />;
  const steps = query.data ?? [];
  if (steps.length === 0) return null;
  const done = steps.filter((s) => stepStatus(s) === 'done' || stepStatus(s) === 'skipped').length;
  const current = steps.find((s) => stepStatus(s) === 'current');
  const allDone = done === steps.length;
  const number = orders.data?.find((o) => o.id === workOrderId)?.wo_number;
  return <section className="border-t border-border p-4 text-sm" data-testid="claim-wo-steps" aria-label={t('title', 'Billing steps')}>
    <div className="flex flex-wrap items-baseline gap-x-2">
      <h3 className="min-w-0 break-words font-semibold">{number
        ? t('claimTitleWithOrder', 'Work order billing steps {{number}}', { number }) : t('claimTitle', 'Work order billing steps')}</h3>
      <span className="text-muted-foreground">{t('claimGuide', 'guide')}</span>
    </div>
    <p className="mt-1 text-muted-foreground">
      {allDone ? t('allDone', 'Every billing step is finished.') : t('claimProgress', '{{done}} of {{total}} steps finished', { done, total: steps.length })}
      {current && ` · ${t('claimCurrent', 'now: {{name}}', { name: current.name })}`}
    </p>
    <p className="mt-2 text-muted-foreground">
      {t('claimSeparate', "This list belongs to the work order and does not hold the invoice. The claim's stages above hold it. Each list has its own progress.")}
    </p>
    <details className="mt-2" open={!allDone && steps.length <= OPEN_UP_TO}>
      <summary className="touch-target cursor-pointer text-primary-text">{t('claimShowSteps', 'Show the steps')}</summary>
      <ol aria-label={t('claimTitle', 'Work order billing steps')} className="mt-2 divide-y divide-border border-t border-border">
        {steps.map((s) => {
          const status = stepStatus(s);
          return <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="min-w-0 break-words">{s.name}</span>
            <StatusPill variant={status === 'done' ? 'won' : status === 'current' ? 'progress' : 'neutral'}>
              {status === 'done' ? t('done', 'Done {{date}}', { date: formatIsoDay(s.doneOn ?? '') })
                : status === 'skipped' ? t('skipped', 'Skipped {{date}}', { date: formatIsoDay(s.skippedOn ?? '') })
                : status === 'current' ? t('current', 'Current') : t('waiting', 'Not yet open')}
            </StatusPill>
          </li>;
        })}
      </ol>
    </details>
    <Link to={`/work-orders/${encodeURIComponent(workOrderId)}/billing`} className="mt-1 inline-flex min-h-11 items-center font-medium text-primary-text hover:underline">
      {t('claimOpen', 'Open the work order\'s billing steps')}
    </Link>
  </section>;
};

export const ClaimWorkOrderSteps: React.FC<{ workOrderId: string | null | undefined }> = ({ workOrderId }) => {
  const auth = useContext(AuthContext);
  if (!auth || !workOrderId) return null;
  return <Body workOrderId={workOrderId} />;
};

export default ClaimWorkOrderSteps;

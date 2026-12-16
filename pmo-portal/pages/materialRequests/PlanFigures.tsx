import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { cn } from '@/src/lib/ui/cn';
import { Link } from 'react-router';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { PriorRequestsList, PriorRequestsToggle } from './PriorRequests';

interface Props {
  workOrderId: string;
  itemId: string;
  excludeRequestId?: string | null;
  unit: string;
  plan: number;
  prior: number;
  newTotal: number | undefined;
  /** The work order's own limit is exceeded (the section's is shown beside the section figures). */
  overPlan: boolean;
  /** #3098: nothing plans this item yet. Replaces the over-plan mark; The way to plan shows only to someone who may. */
  noPlan?: { project: object | null } | null;
  /** Where the plan figure comes from, said once under it. */
  source?: React.ReactNode;
  /** The section's own plan and earlier requests, when the request names a section. */
  section?: { label: string; plan: number; prior: number; newTotal?: number; over?: boolean } | null;
}

/** #3098: where to plan, for the person who may (Engineer level and up); everyone else is told who to ask. */
const NoPlanHint: React.FC<{ workOrderId: string; project: object | null }> = ({ workOrderId, project }) => {
  const { t } = useTranslation('materialRequests');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const canPlan = may('generate', 'consumablePlan', { record: { ...(project ?? {}), viewOnly: realRole !== effectiveRole } });
  return (
    <p className="text-control text-muted-foreground" data-testid="mrq-no-plan-hint">
      {canPlan
        ? <Link to={`/work-orders/${workOrderId}`} className="font-medium text-primary-text hover:underline">{t('form.noPlan.link', 'Plan from the usage standard')}</Link>
        : t('form.noPlan.ask', 'Ask an Engineer to plan this work order from the usage standard.')}
    </p>
  );
};

/**
 * A line's position against the work order's plan as figures, not a sentence: Plan, Requested before (tap for the
 * earlier requests), New total (this request included). One figure per cell, the unit beside it; the over-plan mark
 * sits on the total it is about. A section's own plan is a second row on the same columns.
 */
export const PlanFigures: React.FC<Props> = ({ workOrderId, itemId, excludeRequestId, unit, plan, prior, newTotal, overPlan, noPlan, source, section }) => {
  const { t } = useTranslation('materialRequests');
  const [open, setOpen] = React.useState(false);
  const loc = getNumberLocale();
  // #3589: the number never breaks, but a long unit wraps under it inside its own column instead of running into the next one.
  const figure = (n: number | undefined) => n === undefined ? '—' : <span className="min-w-0 break-words" data-testid="mrq-figure">
    <span className="whitespace-nowrap">{formatQuantity(String(n), loc)}</span>{unit && <span className="text-muted-foreground"> {unit}</span>}</span>;
  const label = 'text-control text-muted-foreground';
  const value = 'flex min-h-11 min-w-0 items-center text-group font-medium tabular-nums text-foreground';
  return (
    <div className="space-y-2">
      {/* Labels on row 1, figures on row 2, captions on row 3: a label that wraps never moves its figure off the shared baseline. */}
      <div className="space-y-2 rounded-md bg-secondary px-3 py-2" data-testid="mrq-plan">
        <dl className="grid grid-cols-3 gap-x-3">
          <dt className={cn(label, 'col-start-1 row-start-1')}>{t('form.figures.plan', 'Plan')}</dt>
          <dd className={cn(value, 'col-start-1 row-start-2')} data-testid="mrq-plan-qty">{figure(plan)}</dd>
          {source && <dd className="col-start-1 row-start-3 text-control text-muted-foreground" data-testid="mrq-plan-source">{source}</dd>}
          <dt className={cn(label, 'col-start-2 row-start-1')}>{t('form.figures.prior', 'Requested before')}</dt>
          <dd className={cn(value, 'col-start-2 row-start-2')} data-testid="mrq-prior-qty">
            <PriorRequestsToggle prior={prior} open={open} onToggle={() => setOpen((v) => !v)}>{figure(prior)}</PriorRequestsToggle>
          </dd>
          <dt className={cn(label, 'col-start-3 row-start-1')}>{t('form.figures.total', 'New total')}</dt>
          <dd className={cn(value, 'col-start-3 row-start-2')} data-testid="mrq-new-total">{figure(newTotal)}</dd>
          {noPlan && <dd className="col-start-3 row-start-3 text-control font-medium text-warning-foreground" data-testid="mrq-no-plan">{t('form.noPlan.label', 'No plan yet')}</dd>}
          {overPlan && !noPlan && <dd className="col-start-3 row-start-3 text-control font-medium text-warning-foreground">{t('form.overPlan', 'Over plan')}</dd>}
        </dl>
        {section && <dl className="grid grid-cols-3 gap-x-3 border-t border-border pt-2" data-testid="mrq-section-plan">
          <dt className={cn(label, 'col-start-1 row-start-1')}>{t('form.figures.sectionPlan', '{{section}} plan', { section: section.label })}</dt>
          <dd className={cn(value, 'col-start-1 row-start-2')} data-testid="mrq-section-plan-qty">{figure(section.plan)}</dd>
          <dt className={cn(label, 'col-start-2 row-start-1')}>{t('form.figures.prior', 'Requested before')}</dt>
          <dd className={cn(value, 'col-start-2 row-start-2')} data-testid="mrq-section-prior-qty">{figure(section.prior)}</dd>
          <dt className={cn(label, 'col-start-3 row-start-1')}>{t('form.figures.total', 'New total')}</dt>
          <dd className={cn(value, 'col-start-3 row-start-2')} data-testid="mrq-section-new-total">{figure(section.newTotal)}</dd>
          {section.over && <dd className="col-start-3 row-start-3 text-control font-medium text-warning-foreground" data-testid="mrq-section-over">{t('form.figures.sectionOver', 'Over {{section}} plan', { section: section.label.toLowerCase() })}</dd>}
        </dl>}
      </div>
      {noPlan && <NoPlanHint workOrderId={workOrderId} project={noPlan.project} />}
      <PriorRequestsList workOrderId={workOrderId} itemId={itemId} excludeRequestId={excludeRequestId} prior={prior} open={open} />
    </div>
  );
};

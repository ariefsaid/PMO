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
  /** The line's Quantity field, placed between Requested before and New total. */
  quantity?: React.ReactNode;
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

/** One figure under its column head. On a phone the head shows above the figure (three figures share a card row); from `md` up the grid's head row is the label. */
const FigureCell: React.FC<{ label: React.ReactNode; className?: string; end?: boolean; children: React.ReactNode }> = ({ label, className, end, children }) => (
  <div className={cn('flex min-w-0 flex-col gap-1 md:items-end md:gap-0', end && 'max-md:items-end', className)}>
    <span className="whitespace-nowrap text-control text-muted-foreground md:sr-only">{label}</span>
    {children}
  </div>
);

/**
 * A line's position against the work order's plan as cells of the line grid: Plan, Requested before (tap for the
 * earlier requests, which open under the row on the same columns), the Quantity field passed in (so it sits between
 * them as in the picture), and New total (this request included). One figure per cell, the unit beside it; the
 * over-plan mark sits under the total it is about. A section's own plan is a second row on the same columns.
 * Render it as children of a `FormLine`.
 */
export const PlanFigures: React.FC<Props> = ({ workOrderId, itemId, excludeRequestId, unit, plan, prior, newTotal, overPlan, noPlan, source, section, quantity }) => {
  const { t } = useTranslation('materialRequests');
  const [open, setOpen] = React.useState(false);
  const loc = getNumberLocale();
  // #3589: the number never breaks, but a long unit wraps under it inside its own column instead of running into the next one.
  const figure = (n: number | undefined) => n === undefined ? '—' : <span className="min-w-0 break-words" data-testid="mrq-figure">
    <span className="whitespace-nowrap">{formatQuantity(String(n), loc)}</span>{unit && <span className="text-muted-foreground"> {unit}</span>}</span>;
  const value = 'flex min-h-11 min-w-0 items-center text-control tabular-nums text-foreground md:min-h-[var(--control-height)] md:justify-end';
  const caption = 'whitespace-nowrap text-control font-medium text-warning-foreground';
  return (
    <div className="contents" data-testid="mrq-plan">
      <FigureCell label={t('form.figures.plan', 'Plan')} className="max-md:order-3">
        <div className={value} data-testid="mrq-plan-qty">{figure(plan)}</div>
      </FigureCell>
      <FigureCell label={t('form.figures.prior', 'Requested before')} className="max-md:order-3">
        <div className={value} data-testid="mrq-prior-qty">
          <PriorRequestsToggle prior={prior} open={open} onToggle={() => setOpen((v) => !v)}>{figure(prior)}</PriorRequestsToggle>
        </div>
      </FigureCell>
      <div className="min-w-0 max-md:order-5 max-md:col-span-3">{quantity}</div>
      <FigureCell label={t('form.figures.total', 'New total')} end className="max-md:order-3">
        <div className={cn(value, 'text-end')} data-testid="mrq-new-total">{figure(newTotal)}</div>
        {noPlan && <div className={caption} data-testid="mrq-no-plan">{t('form.noPlan.label', 'No plan yet')}</div>}
        {overPlan && !noPlan && <div className={caption}>{t('form.overPlan', 'Over plan')}</div>}
      </FigureCell>
      <PriorRequestsList workOrderId={workOrderId} itemId={itemId} excludeRequestId={excludeRequestId} prior={prior} open={open} unit={unit} />
      {(section || noPlan || source) && (
        <div className="min-w-0 space-y-2 max-md:order-6 max-md:col-span-3 md:col-span-full">
          {source && <p className="text-control text-muted-foreground" data-testid="mrq-plan-source">{source}</p>}
          {section && (
            <div className="grid grid-cols-3 gap-x-3 rounded-md bg-secondary px-3 py-2 md:gap-x-4 md:[grid-template-columns:var(--form-lines-cols)]" data-testid="mrq-section-plan">
              <span className="col-span-3 text-control text-muted-foreground md:col-span-1">{t('form.figures.sectionPlan', '{{section}} plan', { section: section.label })}</span>
              <span className={cn(value, 'md:col-start-2')} data-testid="mrq-section-plan-qty">{figure(section.plan)}</span>
              <span className={cn(value, 'md:col-start-3')} data-testid="mrq-section-prior-qty">{figure(section.prior)}</span>
              <span className={cn(value, 'md:col-start-5')} data-testid="mrq-section-new-total">{figure(section.newTotal)}</span>
              {section.over && <span className={cn(caption, 'col-span-3 md:col-start-5 md:col-span-1 md:text-right')} data-testid="mrq-section-over">{t('form.figures.sectionOver', 'Over {{section}} plan', { section: section.label.toLowerCase() })}</span>}
            </div>
          )}
          {noPlan && <NoPlanHint workOrderId={workOrderId} project={noPlan.project} />}
        </div>
      )}
    </div>
  );
};

/** The same four columns with no figures yet (no item, or the plan is loading or unavailable): the Quantity field keeps its column. */
export const PlanFigureGap: React.FC<{ quantity: React.ReactNode }> = ({ quantity }) => {
  const dash = <span aria-hidden className="hidden text-control text-muted-foreground md:block md:pt-2 md:text-right">—</span>;
  return (
    <div className="contents">
      {dash}{dash}
      <div className="min-w-0 max-md:order-5 max-md:col-span-3">{quantity}</div>
      {dash}
    </div>
  );
};

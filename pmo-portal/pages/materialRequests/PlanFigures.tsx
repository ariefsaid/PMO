import React from 'react';
import { useTranslation } from 'react-i18next';
import { formatQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { cn } from '@/src/components/shadcn/cn';
import { Link } from 'react-router';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { PriorRequestsToggle } from './PriorRequests';

/** #3098: where to plan, for the person who may (Engineer level and up); everyone else is told who to ask. #3853: when a plan is made and waits for approval, it says who approves and opens that plan instead. */
const NoPlanHint: React.FC<{ workOrderId: string; project: object | null; waitingFor?: string }> = ({ workOrderId, project, waitingFor }) => {
  const { t } = useTranslation('materialRequests');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const canPlan = may('generate', 'consumablePlan', { record: { ...(project ?? {}), viewOnly: realRole !== effectiveRole } });
  const link = 'font-medium text-primary-text hover:underline';
  return (
    <p className="text-control text-muted-foreground" data-testid="mrq-no-plan-hint">
      {waitingFor && <>{t('form.noPlan.waitingHint', 'A plan was made and waits for {{approver}}. Until it is approved, give a reason for this request.', { approver: waitingFor })}{' '}
        <Link to={`/work-orders/${workOrderId}/material`} className={link}>{t('form.noPlan.viewPlan', 'View the plan')}</Link>{canPlan && ' · '}</>}
      {canPlan
        ? <Link to={`/work-orders/${workOrderId}`} className={link}>{t('form.noPlan.link', 'Plan from the usage standard')}</Link>
        : !waitingFor && t('form.noPlan.ask', 'Ask an Engineer to plan this work order from the usage standard.')}
    </p>
  );
};

/** One figure under its column head. On a card the head stands above the figure; in the grid the head row is the label. */
const FigureCell: React.FC<{ label: React.ReactNode; className?: string; end?: boolean; children: React.ReactNode }> = ({ label, className, end, children }) => (
  <div className={cn('flex min-w-0 flex-col gap-1 sheet-card:order-4 sheet-grid:items-end sheet-grid:gap-0', end && 'sheet-card:items-end', className)}>
    <span className="whitespace-nowrap text-control text-muted-foreground sheet-grid:sr-only">{label}</span>
    {children}
  </div>
);

const valueClass = 'flex min-h-11 min-w-0 items-center text-control tabular-nums text-foreground sheet-grid:min-h-[var(--control-height)] sheet-grid:justify-end';
const captionClass = 'whitespace-nowrap text-control font-medium text-warning-foreground';

/** A figure with its unit beside it. #3589: the number never breaks, but a long unit wraps under it inside its own column instead of running into the next one. */
const Figure: React.FC<{ n: number | undefined; unit: string }> = ({ n, unit }) => {
  const loc = getNumberLocale();
  return n === undefined ? <>—</> : (
    <span className="min-w-0 break-words" data-testid="mrq-figure">
      <span className="whitespace-nowrap">{formatQuantity(String(n), loc)}</span>{unit && <span className="text-muted-foreground"> {unit}</span>}
    </span>
  );
};

/**
 * A line's position against the work order's plan, as cells of the line sheet: Plan, Requested before (tap for the earlier
 * requests, which open under the row on the same columns) and New total (this request included). The over-plan mark sits under
 * the total it is about. The Quantity field is the line's own cell, between Requested before and New total, so it never moves
 * or remounts when these figures arrive. Render them as children of a `SheetLine`.
 */
export const PlanCell: React.FC<{ plan: number; unit: string; source?: React.ReactNode; waiting?: boolean }> = ({ plan, unit, waiting }) => {
  const { t } = useTranslation('materialRequests');
  return (
    <FigureCell label={t('form.figures.plan', 'Plan')}>
      <div className={valueClass} data-testid="mrq-plan-qty">{waiting ? <StatusPill variant="warn">{t('form.noPlan.waiting', 'Awaiting approval')}</StatusPill> : <Figure n={plan} unit={unit} />}</div>
    </FigureCell>
  );
};

export const PriorCell: React.FC<{ prior: number; unit: string; open: boolean; onToggle: () => void }> = ({ prior, unit, open, onToggle }) => {
  const { t } = useTranslation('materialRequests');
  return (
    <FigureCell label={t('form.figures.prior', 'Requested before')}>
      <div className={valueClass} data-testid="mrq-prior-qty">
        <PriorRequestsToggle prior={prior} open={open} onToggle={onToggle}><Figure n={prior} unit={unit} /></PriorRequestsToggle>
      </div>
    </FigureCell>
  );
};

export const TotalCell: React.FC<{ newTotal: number | undefined; unit: string; overPlan: boolean; noPlan: boolean; waiting?: boolean }> = ({ newTotal, unit, overPlan, noPlan, waiting }) => {
  const { t } = useTranslation('materialRequests');
  return (
    <FigureCell label={t('form.figures.total', 'New total')} end>
      <div className={cn(valueClass, 'text-end')} data-testid="mrq-new-total"><Figure n={newTotal} unit={unit} /></div>
      {noPlan && !waiting && <div className={captionClass} data-testid="mrq-no-plan">{t('form.noPlan.label', 'No plan yet')}</div>}
      {overPlan && !noPlan && <div className={captionClass}>{t('form.overPlan', 'Over plan')}</div>}
    </FigureCell>
  );
};

/** The same column with no figure yet (no item, or the plan is loading or unavailable). */
export const PlanFigureGap: React.FC = () => (
  <span aria-hidden className="text-control text-muted-foreground sheet-card:hidden sheet-grid:flex sheet-grid:min-h-[var(--control-height)] sheet-grid:items-center sheet-grid:justify-end">—</span>
);

/** What goes under the row: where the plan comes from, the section's own figures, and where to plan when there is no plan. */
export const PlanNotes: React.FC<{
  workOrderId: string; unit: string; source?: React.ReactNode;
  noPlan?: { project: object | null; waitingFor?: string } | null;
  /** The section's own plan and earlier requests, when the request names a section. */
  section?: { label: string; plan: number; prior: number; newTotal?: number; over?: boolean } | null;
}> = ({ workOrderId, unit, source, noPlan, section }) => {
  const { t } = useTranslation('materialRequests');
  if (!section && !noPlan && !source) return null;
  return (
    <div className="min-w-0 space-y-2 sheet-card:order-7 sheet-card:col-span-full sheet-grid:col-span-full">
      {source && !noPlan?.waitingFor && <p className="text-control text-muted-foreground" data-testid="mrq-plan-source">{source}</p>}
      {section && (
        <div className="grid grid-cols-3 gap-x-3 rounded-md bg-secondary px-3 py-2 sheet-grid:-mx-4 sheet-grid:gap-x-4 sheet-grid:rounded-none sheet-grid:bg-secondary/40 sheet-grid:px-4 sheet-grid:[grid-template-columns:var(--form-lines-cols)]" data-testid="mrq-section-plan">
          <span className="col-span-3 text-control text-muted-foreground sheet-grid:col-span-1">{t('form.figures.sectionPlan', '{{section}} plan', { section: section.label })}</span>
          <span className={cn(valueClass, 'flex-col items-start sheet-grid:col-start-2 sheet-grid:items-end')}><span className="sr-only sheet-card:not-sr-only sheet-card:text-muted-foreground">{t('form.figures.plan', 'Plan')}</span><span data-testid="mrq-section-plan-qty"><Figure n={section.plan} unit={unit} /></span></span>
          <span className={cn(valueClass, 'flex-col items-start sheet-grid:col-start-3 sheet-grid:items-end sheet-grid:justify-center')}><span className="sr-only sheet-card:not-sr-only sheet-card:text-muted-foreground">{t('form.figures.prior', 'Requested before')}</span><span data-testid="mrq-section-prior-qty"><Figure n={section.prior} unit={unit} /></span></span>
          <span className={cn(valueClass, 'flex-col items-start sheet-grid:col-start-5 sheet-grid:items-end sheet-grid:justify-center')}><span className="sr-only sheet-card:not-sr-only sheet-card:text-muted-foreground">{t('form.figures.total', 'New total')}</span><span data-testid="mrq-section-new-total"><Figure n={section.newTotal} unit={unit} /></span></span>
          {section.over && <span className={cn(captionClass, 'col-span-3 sheet-grid:col-span-1 sheet-grid:col-start-5 sheet-grid:text-right')} data-testid="mrq-section-over">{t('form.figures.sectionOver', 'Over {{section}} plan', { section: section.label.toLowerCase() })}</span>}
        </div>
      )}
      {noPlan && <NoPlanHint workOrderId={workOrderId} project={noPlan.project} waitingFor={noPlan.waitingFor} />}
    </div>
  );
};

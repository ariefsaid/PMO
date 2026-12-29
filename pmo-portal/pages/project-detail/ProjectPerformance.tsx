import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Icon } from '@/src/components/blocks/Icon';
import { cn } from '@/src/lib/ui/cn';
import { ListState } from '@/src/components/blocks/ListState';
import { PerformanceGate } from '@/src/components/performance/PerformanceGate';
import { formatExactDecimal, formatIsoDay } from '@/src/lib/format';
import { useProjectPerformance } from '@/src/hooks/useWorkOrderPerformance';
import { deriveProjectPerformance } from '@/src/lib/workOrderPerformance';
import { Link } from 'react-router';
import { PerformanceFigures } from '../work-order-detail/PerformanceIndices';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

/**
 * The project's cost and schedule indices beside the S-curve (#2597, FR-CSP-010). The project figure is the ratio of
 * sums over its issued and closed work orders, never an average of their indices. Renders nothing at all, and issues
 * no request, until the organisation turns the panels on (AC-CSP-018).
 */
export const ProjectPerformance: React.FC<{ projectId: string; /** One closed row inside another panel instead of a panel of its own. */ fold?: boolean }> = ({ projectId, fold = false }) => {
  const inScope = React.useContext(ProjectMoneyScopeContext);
  const afterFirstData = useAfterFirstData();
  if (!inScope || !afterFirstData) return null;
  return <PerformanceGate><ProjectPerformancePanel projectId={projectId} fold={fold} /></PerformanceGate>;
};

/**
 * Starts the lower panel's read after first content. It uses the same key, permission and money scope as the panel.
 */
export const ProjectPerformancePrefetch: React.FC<{ projectId: string }> = ({ projectId }) => {
  const inScope = React.useContext(ProjectMoneyScopeContext);
  const afterFirstData = useAfterFirstData();
  if (!inScope || !afterFirstData) return null;
  return <PerformanceGate><PerformanceRead projectId={projectId} /></PerformanceGate>;
};

const PerformanceRead: React.FC<{ projectId: string }> = ({ projectId }) => {
  useProjectPerformance(projectId, true);
  return null;
};

const ProjectPerformancePanel: React.FC<{ projectId: string; fold: boolean }> = ({ projectId, fold }) => {
  const [open, setOpen] = React.useState(false);
  const { t } = useTranslation('workOrderPva');
  const query = useProjectPerformance(projectId, true);
  const title = t('performance.title', 'Cost and schedule performance');
  // No rows shows nothing, so the wait reserves no height: a skeleton here shrank the page when the read came back empty.
  if (query.isPending) return <span data-testid="project-performance" role="status" className="sr-only">{t('common:ui.listState.loading', 'Loading…')}</span>;
  if (query.isError || !query.data) {
    return (
      <RecordSection title={title} subline={t('project:recordFrame.performance', 'The project’s recorded performance.')} className="mt-[var(--space-section)]" data-testid="project-performance">
        <ListState variant="error" title={t('performance.loadError', 'Cost and schedule performance could not be loaded.')} retryLabel={t('performance.retry', 'Try again')} onRetry={() => void query.refetch()} />
      </RecordSection>
    );
  }
  const { rows, bands, asOf, truncated, omitted } = query.data;
  if (rows.length === 0) return null;
  const project = deriveProjectPerformance(rows, bands);
  const currency = rows.find((r) => r.status === 'Issued' || r.status === 'Closed')?.currency ?? rows[0].currency;
  const workOrders = rows.filter((row) => row.status === 'Issued' || row.status === 'Closed');
  const figures = (
    <>
        <PerformanceFigures performance={project} currency={currency} bands={bands} idPrefix="project-performance" />
        <div className="text-control text-muted-foreground">
          {asOf && <p data-testid="project-performance-asof">{t('performance.asOf', 'As of {{date}}', { date: formatIsoDay(asOf) })}</p>}
          <p>{t('performance.projectBasis', 'Work orders issued or closed, summed together. Earned value is validated progress at contract rate; the plan is calendar-linear.')}</p>
          <p data-testid="project-performance-counted">
            {t('performance.counted', '{{included}} work orders counted, {{excluded}} left out because their figures are incomplete or they are not issued or closed', { included: project.includedCount, excluded: project.excludedCount })}
          </p>
          {workOrders.length > 0 && <Link to={`/projects/${encodeURIComponent(projectId)}/orders?status=performance`} className="inline-flex font-medium text-primary-text hover:underline">
            {t('performance.workOrdersCount', '{{count}} SPKs in performance', { count: workOrders.length })}
          </Link>}
          {truncated && <p data-testid="project-performance-truncated">{t('performance.truncated', 'The first 500 work orders are shown; {{count}} more are left out.', { count: omitted })}</p>}
        </div>
    </>
  );
  if (fold) {
    const index = (label: string, value: typeof project.cpi) => value.state === 'value' ? `${label} ${formatExactDecimal(String(value.value))}` : null;
    const summary = [index(t('performance.cpiShort', 'cost index'), project.cpi), index(t('performance.spiShort', 'schedule index'), project.spi)].filter(Boolean).join(' · ');
    return (
      <section aria-label={title} data-testid="project-performance">
        <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="hit-target touch-target flex w-full flex-wrap items-center gap-x-2 text-left text-sm font-semibold text-foreground">
          <Icon name="chev" className={cn('size-3.5 transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
          {title}
          {summary && <span className="font-normal tabular-nums text-muted-foreground">{summary}</span>}
        </button>
        {open && <div className="space-y-4 pt-4">{figures}</div>}
      </section>
    );
  }
  return (
    <Card className="mt-[var(--space-section)] min-w-0" data-testid="project-performance">
      <CardHead level={2} subline={t('project:recordFrame.performance', 'The project’s recorded performance.')}>{title}</CardHead>
      <CardPad className="space-y-4 pt-0">
        {figures}
      </CardPad>
    </Card>
  );
};

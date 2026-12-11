import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { ListState } from '@/src/components/blocks/ListState';
import { PerformanceGate } from '@/src/components/performance/PerformanceGate';
import { formatIsoDay } from '@/src/lib/format';
import { useProjectPerformance } from '@/src/hooks/useWorkOrderPerformance';
import { deriveProjectPerformance } from '@/src/lib/workOrderPerformance';
import { Link } from 'react-router';
import { PerformanceFigures } from '../work-order-detail/PerformanceIndices';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';

/**
 * The project's cost and schedule indices beside the S-curve (#2597, FR-CSP-010). The project figure is the ratio of
 * sums over its issued and closed work orders, never an average of their indices. Renders nothing at all, and issues
 * no request, until the organisation turns the panels on (AC-CSP-018).
 */
export const ProjectPerformance: React.FC<{ projectId: string }> = ({ projectId }) => {
  const inScope = React.useContext(ProjectMoneyScopeContext);
  if (!inScope) return null;
  return <PerformanceGate><ProjectPerformancePanel projectId={projectId} /></PerformanceGate>;
};

/**
 * Starts the panel's own read (same key, same gate, same scope) as soon as the project is known, instead of after the
 * Overview's summaries have landed: the settings read and the performance read then overlap the Overview read rather
 * than following it. Renders nothing; where the panel makes no request (off, no right, outside the money scope), this makes none.
 */
export const ProjectPerformancePrefetch: React.FC<{ projectId: string }> = ({ projectId }) => {
  const inScope = React.useContext(ProjectMoneyScopeContext);
  if (!inScope) return null;
  return <PerformanceGate><PerformanceRead projectId={projectId} /></PerformanceGate>;
};

const PerformanceRead: React.FC<{ projectId: string }> = ({ projectId }) => {
  useProjectPerformance(projectId, true);
  return null;
};

const ProjectPerformancePanel: React.FC<{ projectId: string }> = ({ projectId }) => {
  const { t } = useTranslation('workOrderPva');
  const query = useProjectPerformance(projectId, true);
  const title = t('performance.title', 'Cost and schedule performance');
  if (query.isPending) return <RecordSection title={title} className="mt-[var(--space-section)]" data-testid="project-performance"><ListState variant="loading" rows={2} /></RecordSection>;
  if (query.isError || !query.data) {
    return (
      <RecordSection title={title} className="mt-[var(--space-section)]" data-testid="project-performance">
        <ListState variant="error" title={t('performance.loadError', "Couldn't load cost and schedule performance")} retryLabel={t('performance.retry', 'Try again')} onRetry={() => void query.refetch()} />
      </RecordSection>
    );
  }
  const { rows, bands, asOf, truncated, omitted } = query.data;
  if (rows.length === 0) return null;
  const project = deriveProjectPerformance(rows, bands);
  const currency = rows.find((r) => r.status === 'Issued' || r.status === 'Closed')?.currency ?? rows[0].currency;
  const workOrders = rows.filter((row) => row.status === 'Issued' || row.status === 'Closed');
  return (
    <Card className="mt-[var(--space-section)] min-w-0" data-testid="project-performance">
      <CardHead level={2}>{title}</CardHead>
      <CardPad className="space-y-4 pt-0">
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
      </CardPad>
    </Card>
  );
};

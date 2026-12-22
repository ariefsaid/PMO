import React, { useContext } from 'react';
import { AuthContext } from '@/src/auth/AuthContext';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table';
import { usePermission } from '@/src/auth/usePermission';
import { useRevenuePlanSettings } from '@/src/hooks/useWorkOrderRevenuePlan';
import { useProjectDailyTarget } from '@/src/hooks/useWorkOrderDailyTarget';
import type { DailyTargetRow } from '@/src/lib/dailyTarget';
import { formatTableMoney } from '@/src/lib/format';
import { revenueGap } from '@/src/lib/revenuePlan';

interface Props { projectId: string }

/**
 * Month-to-date roll-up on the project page (#2672, FR-WDT-021): per work order, target to date, actual to date and the
 * projection to month end, and one total per currency (never blended). Renders nothing while the organisation's switch is
 * off or for a role that may not read it. Same SQL figures as the work-order page, so the two always agree (AC-WDT-014).
 */
const DailyTargetRollup: React.FC<Props> = ({ projectId }) => {
  const auth = useContext(AuthContext);
  if (!auth) return null;
  return <Inner projectId={projectId} />;
};

const Inner: React.FC<Props> = ({ projectId }) => {
  const { t } = useTranslation('workOrderRevenuePlan');
  const canView = usePermission()('view', 'workOrderRevenuePlan');
  const settings = useRevenuePlanSettings(canView);
  const on = canView && settings.data?.enabled === true;
  const q = useProjectDailyTarget(projectId, on);
  if (!on) return null;
  const head = <CardHead>{t('dailyRollup.title', 'Daily target, month to date')}</CardHead>;
  if (q.isPending) return <Card data-testid="project-daily-target">{head}<CardPad><ListState variant="loading" rows={3} /></CardPad></Card>;
  if ((q.error as { code?: string } | null)?.code === '42501') {
    return <Card data-testid="project-daily-target">{head}<CardPad><p role="status" className="text-control text-muted-foreground">{t('restricted', 'The revenue plan is restricted for your role.')}</p></CardPad></Card>;
  }
  if (q.isError) return <Card data-testid="project-daily-target">{head}<CardPad><ListState variant="error" title={t('daily.loadError', 'The daily target could not be loaded.')} retryLabel={t('retry', 'Try again')} onRetry={() => void q.refetch()} /></CardPad></Card>;
  const data = q.data;
  if (!data) return null;
  const money = (v: string, currency: string) => formatTableMoney(v, currency) ?? v;
  const gapText = (gap: string, currency: string) => {
    const g = revenueGap(gap);
    return g.state === 'behind' ? t('daily.behind', '{{amount}} behind target', { amount: money(g.by, currency) })
      : g.state === 'ahead' ? t('daily.ahead', '{{amount}} ahead of target', { amount: money(g.by, currency) }) : t('daily.onTarget', 'On target');
  };
  const projection = (v: string | null, currency: string) => (v === null ? t('dailyRollup.projectionNone', 'Not enough days yet') : money(v, currency));
  const columns: Column<DailyTargetRow>[] = [
    {
      key: 'workOrder',
      header: t('rollup.workOrder', 'Work order'),
      rowHeader: true,
      cell: (r) => <Link className="text-primary-text underline-offset-2 hover:underline" to={`/work-orders/${r.workOrderId}`}>{r.woNumber ?? r.title}</Link>,
    },
    { key: 'target', header: t('daily.mtdTarget', 'Target to date'), kind: 'money', cell: (r) => (r.hasTarget ? money(r.mtdTarget, r.currency) : t('daily.noTarget', 'No target entered')) },
    { key: 'actual', header: t('daily.mtdActual', 'Actual to date'), kind: 'money', cell: (r) => money(r.mtdActual, r.currency) },
    { key: 'gap', header: t('daily.mtdGap', 'Gap to date'), align: 'num', cell: (r) => (r.hasTarget ? gapText(r.mtdGap, r.currency) : '—') },
    { key: 'projection', header: t('daily.projection', 'Projection to month end'), align: 'num', cell: (r) => projection(r.projection, r.currency) },
  ];
  const totals: Array<{ key: string; label: React.ReactNode; values: Record<string, React.ReactNode> }> = data.totals.map((x) => ({
    key: x.currency,
    label: <span data-testid={`daily-target-total-${x.currency}`}>{t('dailyRollup.total', 'Total ({{currency}}, work orders with a target)', { currency: x.currency })}</span>,
    values: {
      target: money(x.mtdTarget, x.currency),
      actual: money(x.mtdActual, x.currency),
      gap: gapText(x.mtdGap, x.currency),
      projection: projection(x.projection, x.currency),
    },
  }));
  return (
    <Card data-testid="project-daily-target">
      {head}
      <CardPad>
        {data.rows.length === 0 ? <p className="text-control text-muted-foreground">{t('rollup.empty', 'No work orders to plan yet.')}</p> : (
          <DataTable<DailyTargetRow>
            embedded
            sortable={false}
            rows={data.rows}
            columns={columns}
            rowKey={(r) => r.workOrderId}
            rowTestId={(r) => `daily-target-row-${r.workOrderId}`}
            accessibleName={t('dailyRollup.caption', 'Daily target month to {{date}} per work order', { date: data.asOf })}
            tableId="project-daily-target"
            totals={totals}
          />
        )}
      </CardPad>
    </Card>
  );
};

export default DailyTargetRollup;

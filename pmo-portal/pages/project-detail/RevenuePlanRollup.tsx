import React, { useContext } from 'react';
import { AuthContext } from '@/src/auth/AuthContext';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table';
import { usePermission } from '@/src/auth/usePermission';
import { useProjectRevenuePlan, useRevenuePlanSettings } from '@/src/hooks/useWorkOrderRevenuePlan';
import { formatTableMoney } from '@/src/lib/format';
import { revenueGap, type RevenuePlanRow } from '@/src/lib/revenuePlan';

interface Props { projectId: string }

/**
 * Revenue plan roll-up on the project page (#2671, FR-WRP-021): per work order, plan to date, actual and gap, and one
 * total per currency (never blended). Renders nothing while the organisation's switch is off or for a role that may not
 * read it. Reads the same SQL figures as the work-order page, so the two always agree (AC-WRP-013).
 */
const RevenuePlanRollup: React.FC<Props> = ({ projectId }) => {
  // Outside the app's providers (a bare render) there is nothing to read: show nothing, as when the plan is off.
  const auth = useContext(AuthContext);
  if (!auth) return null;
  return <RollupInner projectId={projectId} />;
};

const RollupInner: React.FC<Props> = ({ projectId }) => {
  const { t } = useTranslation('workOrderRevenuePlan');
  const canView = usePermission()('view', 'workOrderRevenuePlan');
  const settings = useRevenuePlanSettings(canView);
  const on = canView && settings.data?.enabled === true;
  const q = useProjectRevenuePlan(projectId, on);
  if (!on) return null;
  const title = t('rollup.title', 'Revenue plan');
  const head = <CardHead>{title}</CardHead>;
  if (q.isPending) return <Card data-testid="project-revenue-plan">{head}<CardPad><ListState variant="loading" rows={3} /></CardPad></Card>;
  if ((q.error as { code?: string } | null)?.code === '42501') {
    return <Card data-testid="project-revenue-plan">{head}<CardPad><p role="status" className="text-control text-muted-foreground">{t('restricted', 'The revenue plan is restricted for your role.')}</p></CardPad></Card>;
  }
  if (q.isError) return <Card data-testid="project-revenue-plan">{head}<CardPad><ListState variant="error" title={t('loadError', 'The revenue plan could not be loaded.')} retryLabel={t('retry', 'Try again')} onRetry={() => void q.refetch()} /></CardPad></Card>;
  const data = q.data;
  if (!data) return null;
  const money = (v: string, currency: string) => formatTableMoney(v, currency) ?? v;
  const gapText = (gap: string, currency: string, hasPlan: boolean) => {
    if (!hasPlan) return t('noPlan', 'No plan entered');
    const g = revenueGap(gap);
    return g.state === 'behind' ? t('behind', '{{amount}} behind plan', { amount: money(g.by, currency) })
      : g.state === 'ahead' ? t('ahead', '{{amount}} ahead of plan', { amount: money(g.by, currency) }) : t('onPlan', 'On plan');
  };
  const columns: Column<RevenuePlanRow>[] = [
    {
      key: 'workOrder',
      header: t('rollup.workOrder', 'Work order'),
      rowHeader: true,
      cell: (r) => <Link className="text-primary-text underline-offset-2 hover:underline" to={`/work-orders/${r.workOrderId}`}>{r.woNumber ?? r.title}</Link>,
    },
    { key: 'plan', header: t('planToDate', 'Plan to date'), kind: 'money', cell: (r) => (r.hasPlan ? money(r.planToDate, r.currency) : '—') },
    {
      key: 'actual',
      header: t('actualToDate', 'Actual to date'),
      kind: 'money',
      cell: (r) => <>{money(r.actualToDate, r.currency)}{r.pendingReports > 0 && <div className="text-muted-foreground">{t('rollup.pending', '{{count}} not yet validated', { count: r.pendingReports })}</div>}</>,
    },
    { key: 'gap', header: t('gap', 'Gap'), align: 'num', cell: (r) => gapText(r.gap, r.currency, r.hasPlan) },
  ];
  const totals: Array<{ key: string; label: React.ReactNode; values: Record<string, React.ReactNode> }> = data.totals.map((x) => ({
    key: x.currency,
    label: <span data-testid={`revenue-plan-total-${x.currency}`}>{t('rollup.total', 'Total ({{currency}}, planned work orders)', { currency: x.currency })}</span>,
    values: {
      plan: money(x.planToDate, x.currency),
      actual: money(x.actualToDate, x.currency),
      gap: gapText(x.gap, x.currency, true),
    },
  }));
  return (
    <Card data-testid="project-revenue-plan">
      {head}
      <CardPad>
        {data.rows.length === 0 ? <p className="text-control text-muted-foreground">{t('rollup.empty', 'No work orders to plan yet.')}</p> : (
          <DataTable<RevenuePlanRow>
            embedded
            sortable={false}
            rows={data.rows}
            columns={columns}
            rowKey={(r) => r.workOrderId}
            rowTestId={(r) => `revenue-plan-row-${r.workOrderId}`}
            accessibleName={t('rollup.caption', 'Revenue plan to {{date}} per work order', { date: data.asOf })}
            tableId="project-revenue-plan"
            totals={totals}
          />
        )}
      </CardPad>
    </Card>
  );
};

export default RevenuePlanRollup;

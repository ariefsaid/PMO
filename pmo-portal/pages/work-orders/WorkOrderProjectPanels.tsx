import React, { useContext } from 'react';
import { AuthContext } from '@/src/auth/AuthContext';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';
import { useProjectWorkOrderPanels } from '@/src/hooks/useProjectWorkOrderPanels';
import { WhenNearViewport } from '@/src/components/blocks/WhenNearViewport';
import { ListState } from '@/src/components/blocks/ListState';

import WorkOrderPlanVsActual from '../project-detail/WorkOrderPlanVsActual';
import DisciplineProfit from '../project-detail/DisciplineProfit';
import RevenuePlanRollup from '../project-detail/RevenuePlanRollup';
import EarnedBilledProfit from '../project-detail/EarnedBilledProfit';
import DailyTargetRollup from '../project-detail/DailyTargetRollup';
import { CandidateRecords } from './CandidateRecords';

/**
 * One project's work-order panels under its work-order table (walk M1, M9, PC3): plan
 * versus actual and profit per work order, profit per discipline, the revenue plan, earned versus billed and the daily
 * target, and last any earlier candidate work orders, read-only. Each panel keeps its own gate and organisation switch and renders nothing for a reader it refuses, so a role
 * without work-order money sees no gap. Shown on the project's Work order tab and on the work-order
 * dashboard once it is narrowed to one project.
 *
 * #3249: these panels shared thirteen separate data reads between them. Their section now starts ONE read, which seeds
 * every figure those panels draw; the section renders once that read settles, and falls back to the panels' own reads if
 * it fails. The earlier candidate records keep their own single read.
 */
const WorkOrderProjectPanelsBody: React.FC<{ projectId: string; projectManagerId?: string | null }> = ({ projectId, projectManagerId }) => {
  // The money panels follow the project's money scope (DD-R1125-14); the delivery panels stay.
  const moneyInScope = useContext(ProjectMoneyScopeContext);
  const may = usePermission();
  const maySeePrices = useMaySeePrices();
  const { currentUser } = useAuth();
  // The same gate the plan panel itself applies, including the hide-prices record flag, so this read is never enabled
  // for a caller whose panel would not read.
  const canPlan = moneyInScope && may('view', 'workOrderPlan', { record: { pricesHidden: !maySeePrices } });
  const canRevenue = may('view', 'workOrderRevenuePlan');
  // #3249: the bundle is enabled only for a caller every section it asks for actually reads. `work_order_cost_amounts`
  // answers the money roles only (an engineer holding the engineer job role reads the plan, never the cost amounts), and
  // the two discipline reads plus both revenue reads ask `dsr_may_see_revenue` (the finance roles, the project's own
  // manager, or the project-control-manager job role). Asking first keeps a refused reader on its own reads instead of
  // paying a refused request. A dashboard filtered to a project knows no manager, so only the finance roles bundle there.
  const mayReadRevenue = may('view', 'workOrderRevenue', { record: { managesProject: Boolean(currentUser?.id) && projectManagerId === currentUser?.id } });
  const canBundle = canPlan && may('view', 'workOrderMoney') && mayReadRevenue;
  // The revenue sections ride along only for a caller this read already serves; alone they would be one request more.
  const panels = useProjectWorkOrderPanels(projectId, { cost: canBundle, discipline: canBundle, revenue: canBundle && canRevenue });
  const waiting = canBundle && panels.isPending;
  return (
    <div className="mt-[var(--space-section)] flex min-w-0 flex-col gap-[var(--space-panel-gap)] empty:hidden" data-testid="work-order-project-panels">
      {waiting ? (
        <ListState variant="loading" rows={3} testId="work-order-project-panels-loading" />
      ) : (
        <>
          {moneyInScope && <>
            <WorkOrderPlanVsActual projectId={projectId} />
            <DisciplineProfit projectId={projectId} />
            <RevenuePlanRollup projectId={projectId} />
            <EarnedBilledProfit projectId={projectId} />
          </>}
          <DailyTargetRollup projectId={projectId} />
        </>
      )}
      <CandidateRecords projectId={projectId} />
    </div>
  );
};

/** Renders nothing outside the auth and query providers (bare renders of the page in unit tests). */
export const WorkOrderProjectPanels: React.FC<{ projectId: string; projectManagerId?: string | null }> = (props) => {
  const auth = useContext(AuthContext);
  if (!auth) return null;
  return <WhenNearViewport minHeight={1}><WorkOrderProjectPanelsBody {...props} /></WhenNearViewport>;
};

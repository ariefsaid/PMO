import React, { useContext } from 'react';
import { AuthContext } from '@/src/auth/AuthContext';
import { usePermission } from '@/src/auth/usePermission';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';
import { useProjectWorkOrderPanels } from '@/src/hooks/useProjectWorkOrderPanels';
import { ListState, WhenNearViewport } from '@/src/components/ui';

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
 * #3249: these panels shared nineteen separate data reads between them. Their section now starts ONE read, which seeds
 * every figure those panels draw; the section renders once that read settles, and falls back to the panels' own reads if
 * it fails. The earlier candidate records keep their own single read.
 */
const WorkOrderProjectPanelsBody: React.FC<{ projectId: string }> = ({ projectId }) => {
  // The money panels follow the project's money scope (DD-R1125-14); the delivery panels stay.
  const moneyInScope = useContext(ProjectMoneyScopeContext);
  const may = usePermission();
  const maySeePrices = useMaySeePrices();
  // The same gate the plan panel itself applies, including the hide-prices record flag, so this read is never enabled
  // for a caller whose panel would not read.
  const canPlan = moneyInScope && may('view', 'workOrderPlan', { record: { pricesHidden: !maySeePrices } });
  const canRevenue = may('view', 'workOrderRevenuePlan');
  // The revenue sections ride along only for a caller this read already serves; alone they would be one request more.
  const panels = useProjectWorkOrderPanels(projectId, { cost: canPlan, discipline: canPlan, revenue: canPlan && canRevenue });
  const waiting = canPlan && panels.isPending;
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
export const WorkOrderProjectPanels: React.FC<{ projectId: string }> = (props) => {
  const auth = useContext(AuthContext);
  if (!auth) return null;
  return <WhenNearViewport minHeight={1}><WorkOrderProjectPanelsBody {...props} /></WhenNearViewport>;
};

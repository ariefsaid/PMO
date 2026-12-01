import type { QueryClient } from '@tanstack/react-query';
import { readProjectWorkOrderPanels } from '@/src/lib/db/projectWorkOrderPanels';
import { DEFAULT_WORKING_WEEKDAYS } from '@/src/lib/db/workOrderRevenuePlan';
import { assemble } from '@/src/lib/repositories/workOrderFinance';

export interface ProjectPanelFlags {
  /** Plan-versus-actual and its cost sources (the work-order plan right, inside the project's money scope). */
  cost: boolean;
  /** The discipline list, profit per discipline and earned versus billed (the same right, the same scope). */
  discipline: boolean;
  /** The revenue plan, its settings and the daily target (the revenue-plan right). */
  revenue: boolean;
}

/**
 * #3249: the ONE read behind the money panels under a project's Orders table. It seeds the exact cache keys the panels'
 * own hooks use — the plan-versus-actual roll-up, the discipline list, the discipline revenue, the earned/billed rows,
 * the organisation's discipline-profit switch, the revenue-plan settings, the revenue plan and the daily target — so
 * those hooks find fresh data and issue no request. A panel whose section the caller may not read keeps its own read
 * (this query is only enabled for the rights that section needs, and every seeded value is the same parser's output).
 * When the call fails the panels' hooks read for themselves, exactly as before.
 */
export function projectWorkOrderPanelsQuery(
  qc: QueryClient,
  orgId: string | undefined,
  projectId: string,
  flags: ProjectPanelFlags,
) {
  return {
    queryKey: ['project-work-order-panels', orgId, projectId, flags] as const,
    queryFn: async () => {
      const read = await readProjectWorkOrderPanels(projectId, flags);
      if (flags.cost) {
        qc.setQueryData(['work-order-plan-vs-actual', orgId, projectId], assemble(
          read.workOrders,
          read.billing,
          read.costAmounts,
          read.planLines,
          read.split,
          read.finances?.invoices ?? null,
        ));
      }
      if (flags.discipline) {
        qc.setQueryData(['cost-disciplines', orgId], read.disciplines);
        qc.setQueryData(['org-setting', orgId, 'disciplineProfit'], read.disciplineProfitEnabled);
        qc.setQueryData(['discipline-revenue', orgId, projectId], read.disciplineRevenue);
        qc.setQueryData(['earned-billed', orgId, projectId], read.earnedBilled);
      }
      if (flags.revenue) {
        // A null here is the read's own answer (no settings row means off with Monday to Friday; a project with no plan
        // has no figures), so the panels find it cached instead of asking the same two questions again.
        qc.setQueryData(['revenue-plan-settings', orgId], read.revenueSettings ?? { enabled: false, workingWeekdays: [...DEFAULT_WORKING_WEEKDAYS] });
        qc.setQueryData(['revenue-plan', orgId, 'project', projectId], read.revenuePlan);
        qc.setQueryData(['revenue-plan', orgId, 'daily-target', 'project', projectId], read.dailyTarget);
      }
      return read;
    },
    // Only a caller whose work-order plan panel reads is served here. A caller with just the revenue-plan right keeps its
    // own two reads: bundling them would add a request without replacing any, which is a read more, not fewer (#3249).
    enabled: Boolean(orgId && projectId) && (flags.cost || flags.discipline),
    retry: false,
  };
}

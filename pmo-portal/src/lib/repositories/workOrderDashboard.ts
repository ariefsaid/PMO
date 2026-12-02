/**
 * repositories/workOrderDashboard.ts (#2805) — the seam over the work-order dashboard's org-wide reads (ADR-0017).
 * Standalone module, like `workOrderFinance.ts`. Errors keep their Postgres code via `wrap`.
 */
import { getWorkOrderBoardProgress } from '@/src/lib/db/workOrderDashboard';
import { listAllWorkOrderBilling } from '@/src/lib/db/workOrderBilling';
import { wrap } from './repositoryErrors';
import { readProjectOrdersTable } from '@/src/lib/db/projectOrdersTable';

export const workOrderDashboardRepository = {
  project: (projectId: string, billing: boolean, cost: boolean) => wrap(() => readProjectOrdersTable(projectId, billing, cost)),
  progress: () => wrap(() => getWorkOrderBoardProgress()),
  billing: () => wrap(() => listAllWorkOrderBilling()),
};

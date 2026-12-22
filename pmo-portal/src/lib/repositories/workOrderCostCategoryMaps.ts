/**
 * Repository for the cost type mapping and the work order category rollup (MP3.12, migration 3043).
 * Standalone seam over the DAL (same shape as workOrderCostCategories): errors keep their Postgres code.
 */
import {
  listWorkOrderCostCategoryMaps,
  setWorkOrderCostCategoryMap,
  getWorkOrderCategoryRollup,
  type CostType,
  type WorkOrderCostCategoryMap,
  type WorkOrderCategoryRollup,
} from '@/src/lib/db/workOrderCostCategoryMaps';
import { wrap } from './repositoryErrors';

export type { CostType, WorkOrderCostCategoryMap, WorkOrderCategoryRollup };
export { FROM_THE_START, costTypeKey, mappingInForce, nextMappingChange } from '@/src/lib/db/workOrderCostCategoryMaps';

export const workOrderCostCategoryMapRepository = {
  list: (): Promise<WorkOrderCostCategoryMap[]> => wrap(() => listWorkOrderCostCategoryMaps()),
  set: (type: CostType, categoryId: string | null, effectiveFrom: string | null): Promise<WorkOrderCostCategoryMap> =>
    wrap(() => setWorkOrderCostCategoryMap(type, categoryId, effectiveFrom)),
  rollup: (workOrderId: string): Promise<WorkOrderCategoryRollup> => wrap(() => getWorkOrderCategoryRollup(workOrderId)),
};

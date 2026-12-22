/**
 * Repositories for the org-owned work-order cost category catalogue (MP3.12, migration 3039).
 * Standalone seam over the DAL (same shape as workOrderCosts): errors keep their Postgres code.
 */
import {
  listWorkOrderCostCategories,
  createWorkOrderCostCategory,
  renameWorkOrderCostCategory,
  setWorkOrderCostCategoryArchived,
  archiveWorkOrderCostCategory,
  restoreWorkOrderCostCategory,
  type WorkOrderCostCategory,
  type WorkOrderCostCategoryInput,
  type WorkOrderCostCategoryVersion,
} from '@/src/lib/db/workOrderCostCategories';
import { wrap } from './repositoryErrors';

export type { WorkOrderCostCategory, WorkOrderCostCategoryInput, WorkOrderCostCategoryVersion };
export {
  WORK_ORDER_COST_CATEGORY_CODE_MAX,
  WORK_ORDER_COST_CATEGORY_NAME_MAX,
} from '@/src/lib/db/workOrderCostCategories';

export const workOrderCostCategoryRepository = {
  /** Live and archived rows of the caller's org (RLS-scoped), complete and stable. */
  list: (): Promise<WorkOrderCostCategory[]> => wrap(() => listWorkOrderCostCategories()),
  create: (input: WorkOrderCostCategoryInput): Promise<WorkOrderCostCategory> =>
    wrap(() => createWorkOrderCostCategory(input)),
  rename: (current: WorkOrderCostCategoryVersion, name: string): Promise<WorkOrderCostCategory> =>
    wrap(() => renameWorkOrderCostCategory(current, name)),
  archive: (current: WorkOrderCostCategoryVersion): Promise<WorkOrderCostCategory> =>
    wrap(() => archiveWorkOrderCostCategory(current)),
  restore: (current: WorkOrderCostCategoryVersion): Promise<WorkOrderCostCategory> =>
    wrap(() => restoreWorkOrderCostCategory(current)),
  setArchived: (current: WorkOrderCostCategoryVersion, archived: boolean): Promise<WorkOrderCostCategory> =>
    wrap(() => setWorkOrderCostCategoryArchived(current, archived)),
};

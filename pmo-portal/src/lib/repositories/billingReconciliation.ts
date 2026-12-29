import { getBillingReconciliation, getBillingReconciliationPage, type ReconciliationPage, type ReconciliationRow } from '@/src/lib/db/billingReconciliation';
import { wrap } from './repositoryErrors';

export interface BillingReconciliationRepository {
  reconciliation(projectId: string, workOrderId: string | null): Promise<ReconciliationRow[]>;
  reconciliationPage(projectId: string, page: number, workOrderId?: string | null, includeSharedProgress?: boolean): Promise<ReconciliationPage>;
}

/** Per-item reconciliation of scope, progress, measured and billed quantity (#2522). Read only. */
export const billingReconciliationRepository: BillingReconciliationRepository = {
  reconciliation: (projectId, workOrderId) => wrap(() => getBillingReconciliation(projectId, workOrderId)),
  reconciliationPage: (projectId, page, workOrderId, includeSharedProgress) => wrap(() => getBillingReconciliationPage(projectId, page, workOrderId, includeSharedProgress)),
};

/** Billing (#2522, #1572, #2680-#2682): one namespace over one module for each concern (#2993). Each module holds its own methods and types. */
import type { BillingOverviewRepository } from '../billingOverview';
import type { BillingPlanRepository } from '../billingPlan';
import type { ClaimBillingRepository } from '../claimBilling';
import type { BillingReconciliationRepository } from '../billingReconciliation';
import type { BillingStepsRepository } from '../billingSteps';
import type { WorkOrderBillingStepsRepository } from '../workOrderBillingSteps';

export interface BillingStagesRepository extends
  BillingOverviewRepository, BillingPlanRepository, ClaimBillingRepository, BillingReconciliationRepository, BillingStepsRepository, WorkOrderBillingStepsRepository {}

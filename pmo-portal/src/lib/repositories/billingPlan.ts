import {
  getPlanCandidates, getPlanSettings, getUnacceptedProgressCandidates, saveMonthTarget, savePlanReminder, savePlanSettings,
  type PlanCandidatesResult, type PlanSettings, type UnacceptedProgressResult,
} from '@/src/lib/db/billingPlan';
import { wrap } from './repositoryErrors';

export interface BillingPlanRepository {
  /** #2682: accepted-not-yet-claimed candidates for the monthly billing plan (read only; never raises a claim). */
  readPlanCandidates(projectId: string | null, workOrderId?: string): Promise<PlanCandidatesResult>;
  readUnacceptedProgress(projectId: string | null): Promise<UnacceptedProgressResult>;
  /** #2682: the plan's target, its currency, the month overrides and the done-not-claimed reminder switch (off by default). */
  getPlanSettings(): Promise<PlanSettings>;
  savePlanSettings(input: { monthlyTarget: number | null; targetCurrency: string | null; reminderOn: boolean }): Promise<void>;
  /** #2675: the done-not-claimed reminder switch and its day limit (null = none). Admin/Finance, DB enforced. */
  savePlanReminder(input: { reminderOn: boolean; afterDays: number | null }): Promise<void>;
  saveMonthTarget(month: string, target: number | null): Promise<void>;
}

/** The monthly billing plan (#2682, #2675): its candidates, target and reminder. It never raises a claim. */
export const billingPlanRepository: BillingPlanRepository = {
  readPlanCandidates: (projectId, workOrderId) => wrap(() => getPlanCandidates(projectId, workOrderId)),
  readUnacceptedProgress: (projectId) => wrap(() => getUnacceptedProgressCandidates(projectId)),
  getPlanSettings: () => wrap(() => getPlanSettings()),
  savePlanSettings: (input) => wrap(() => savePlanSettings(input)),
  savePlanReminder: (input) => wrap(() => savePlanReminder(input)),
  saveMonthTarget: (month, target) => wrap(() => saveMonthTarget(month, target)),
};

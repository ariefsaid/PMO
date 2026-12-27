import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { useOrgId } from '@/src/hooks/useOrgId';
import { billingPlanCandidatesQuery, billingPlanSettingsQuery } from '@/src/lib/routeQueries/financeReads';

/** #2682 — the billing plan's candidates. Key carries org_id; `projectId` null = every project the viewer can see. */
export function useBillingPlanCandidates(projectId: string | null, enabled = true, workOrderId?: string) {
  const orgId = useOrgId();
  return useQuery({ ...billingPlanCandidatesQuery(orgId, projectId, workOrderId), enabled: enabled && Boolean(orgId) });
}

/** Assessed but not yet client-accepted quantities, shown in a separate billing-plan group. */
export function useBillingUnacceptedProgress(projectId: string | null, enabled = true) {
  return useOrgQuery(['billing-unaccepted-progress', projectId], () => repositories.billingStages.readUnacceptedProgress(projectId), { enabled });
}

/** The plan's settings (target, currency, month overrides, reminder switch). #2675 reuses this hook for the reminder. */
export function useBillingPlanSettings(enabled = true) {
  const orgId = useOrgId();
  return useQuery({ ...billingPlanSettingsQuery(orgId), enabled: enabled && Boolean(orgId) });
}

export function useSaveBillingPlanSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { monthlyTarget: number | null; targetCurrency: string | null; reminderOn: boolean; afterDays?: number | null; month?: { month: string; target: number | null } }) => {
      await repositories.billingStages.savePlanSettings({ monthlyTarget: input.monthlyTarget, targetCurrency: input.targetCurrency, reminderOn: input.reminderOn });
      if (input.afterDays !== undefined) await repositories.billingStages.savePlanReminder({ reminderOn: input.reminderOn, afterDays: input.afterDays });
      if (input.month) await repositories.billingStages.saveMonthTarget(input.month.month, input.month.target);
    },
    // The Billing plan link reads "is a plan set?" from the entry-links read (2880), so it refreshes with the settings.
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['billing-plan-settings'] }), qc.invalidateQueries({ queryKey: ['billing-entry-links'] })]),
  });
}

/** #2675: the done-not-claimed reminder switch and its day limit, saved on their own (#2746: the Billing extras module card shows them too; Finance keeps the plan modal). */
export function useSaveDoneNotClaimedReminder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { reminderOn: boolean; afterDays: number | null }) => repositories.billingStages.savePlanReminder(input),
    // The Billing plan link reads "is a plan set?" from the entry-links read (2880), so it refreshes with the settings.
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['billing-plan-settings'] }), qc.invalidateQueries({ queryKey: ['billing-entry-links'] })]),
  });
}

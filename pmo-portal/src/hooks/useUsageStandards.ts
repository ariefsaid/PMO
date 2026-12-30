import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usageStandardRepository as repo } from '@/src/lib/repositories/usageStandards';
import type { ConsumablePlan, UsageStandardFilter, UsageStandardInput } from '@/src/lib/repositories/usageStandards';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { MATERIAL_REQUEST_QUERY_ROOT } from '@/src/hooks/useMaterialRequests';
import { USAGE_STANDARD_QUERY_ROOT, usageStandardMatchCountsQuery, usageStandardsListQuery } from '@/src/lib/routeQueries/siteReads';

/** Usage standards and the consumable plan (#2577) over the repository seam (ADR-0017). Keys carry org_id (tenant scope). */
export { USAGE_STANDARD_QUERY_ROOT };

export function useUsageStandards(filter: UsageStandardFilter) {
  const orgId = useOrgId();
  return useQuery({ ...usageStandardsListQuery(orgId, filter), enabled: Boolean(orgId), placeholderData: (prev) => prev });
}

export function useStandardMatchCounts() {
  const orgId = useOrgId();
  return useQuery({ ...usageStandardMatchCountsQuery(orgId), enabled: Boolean(orgId) });
}

export function useUsageStandardMutations() {
  const qc = useQueryClient();
  const orgId = useOrgId();
  const opts = { onSuccess: () => qc.invalidateQueries({ queryKey: [USAGE_STANDARD_QUERY_ROOT, orgId] }) };
  return {
    create: useMutation({ mutationFn: (i: UsageStandardInput) => repo.create(i), ...opts }),
    update: useMutation({ mutationFn: (a: { id: string; input: UsageStandardInput }) => repo.update(a.id, a.input), ...opts }),
    archive: useMutation({ mutationFn: (a: { id: string; archived: boolean }) => repo.setArchived(a.id, a.archived), ...opts }),
  };
}

export function useConsumablePlan(workOrderId: string | undefined) {
  return useOrgQuery([USAGE_STANDARD_QUERY_ROOT, 'plan', workOrderId], () => repo.plan(workOrderId as string), { enabled: Boolean(workOrderId) });
}
/** The inputs a regeneration would use, for the preview diff (FR-CUS-007). Fetched only when the user asks to regenerate. */
export function usePlanInputs(workOrderId: string | undefined, enabled: boolean) {
  const orgId = useOrgId();
  return useQuery({ queryKey: [USAGE_STANDARD_QUERY_ROOT, orgId, 'inputs', workOrderId], queryFn: () => repo.planInputs(workOrderId as string), enabled: enabled && Boolean(orgId) && Boolean(workOrderId), gcTime: 0 });
}

export function useConsumablePlanMutations(workOrderId: string) {
  const qc = useQueryClient();
  const orgId = useOrgId();
  // A plan change moves the figure a request form shows, so the request plan reads are refreshed too (never the snapshots).
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: [USAGE_STANDARD_QUERY_ROOT, orgId] }),
      qc.invalidateQueries({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'plans'] }),
    ]);
  };
  const opts = { onSuccess: refresh };
  return {
    generate: useMutation({ mutationFn: () => repo.generate(workOrderId), ...opts }),
    adjust: useMutation({ mutationFn: (a: { itemId: string; adjustedQty: string | null; reason: string | null }) => repo.adjust({ workOrderId, ...a }), ...opts }),
    approve: useMutation({ mutationFn: () => repo.approve(workOrderId), ...opts }),
    /** The plan as it stands after a change: `refresh` has read it again by the time the change resolves. Undefined when that read failed. */
    latestPlan: () => {
      const state = qc.getQueryState<ConsumablePlan>([USAGE_STANDARD_QUERY_ROOT, orgId, 'plan', workOrderId]);
      return state?.status === 'success' && !state.isInvalidated ? state.data : undefined;
    },
  };
}

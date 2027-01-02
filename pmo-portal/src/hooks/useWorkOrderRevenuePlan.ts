import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { workOrderRevenuePlanRepository as repo } from '@/src/lib/repositories/workOrderRevenuePlan';
import { getHoursOfWorkingDay, setWorkWeekdays } from '@/src/lib/db/workOrderRevenuePlan';
import { wrap } from '@/src/lib/repositories/repositoryErrors';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { useEnabledOffWhenModuleOff } from '@/src/hooks/moduleGate';

/** #2671: the organisation's revenue-plan switch (off by default). Keys carry org_id (tenant scope). */
export function useRevenuePlanSettings(enabled = true) {
  return useEnabledOffWhenModuleOff('moduleBillingExtras', useOrgQuery(['revenue-plan-settings'], () => repo.settings(), { enabled }), enabled);
}

/** The reads that count working days or turn days into hours: the plan, and the daily profit of the organisation. */
export function useRefreshCalendarReads() {
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  return () => Promise.all(['revenue-plan', 'daily-profit'].map((root) => qc.invalidateQueries({ queryKey: [root, currentUser?.org_id] })));
}

/** The working weekdays of the organisation. The switch of the revenue plan keeps its value. */
export function useSetWorkWeekdays() {
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const refresh = useRefreshCalendarReads();
  return useMutation({
    networkMode: 'always',
    mutationFn: (weekdays: number[]) => wrap(() => setWorkWeekdays(weekdays)),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['revenue-plan-settings', currentUser?.org_id] }), refresh()]),
  });
}

/** The key sits under `equipment-availability`, which the write of these hours (`useEquipmentWorkingHours`) refreshes. */
export function useHoursOfWorkingDay(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useOrgQuery(['equipment-availability', 'hours-of-day'], () => wrap(() => getHoursOfWorkingDay(orgId!)), { enabled });
}

export function useWorkOrderRevenuePlan(workOrderId: string, enabled = true) {
  return useOrgQuery(['revenue-plan', 'work-order', workOrderId], () => repo.forWorkOrder(workOrderId), { enabled: enabled && Boolean(workOrderId) });
}

export function useProjectRevenuePlan(projectId: string, enabled = true) {
  return useOrgQuery(['revenue-plan', 'project', projectId], () => repo.forProject(projectId), { enabled: enabled && Boolean(projectId) });
}

/** Every plan write refreshes both reads (the work-order page and the project roll-up show the same figures, AC-WRP-013). */
export function useRevenuePlanMutations() {
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const invalidate = () => qc.invalidateQueries({ queryKey: ['revenue-plan', currentUser?.org_id] });
  return {
    setDay: useMutation({ mutationFn: (v: { workOrderId: string; date: string; amount: string }) => repo.setDay(v.workOrderId, v.date, v.amount), onSuccess: invalidate }),
    setMonth: useMutation({ mutationFn: (v: { workOrderId: string; month: string; amount: string; keepEdited: boolean }) => repo.setMonth(v.workOrderId, v.month, v.amount, v.keepEdited), onSuccess: invalidate }),
    clear: useMutation({ mutationFn: (v: { workOrderId: string; from: string; to: string }) => repo.clear(v.workOrderId, v.from, v.to), onSuccess: invalidate }),
  };
}

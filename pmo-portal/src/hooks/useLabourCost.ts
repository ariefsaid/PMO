import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { labourCostRepository, type LabourClassAssignmentInput, type LabourPersonKey, type LabourRateInput } from '@/src/lib/repositories/labourCost';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { invalidateAfterOrgCostSetting } from '@/src/lib/invalidateOrgSettings';

/** #2670: labour cost setup. Keys carry org_id (tenant scope). Money reads invalidate plan versus actual. */
const root = (orgId: string | undefined) => ['labour-cost', orgId] as const;

export function useLabourCostEnabled(enabled = true) {
  return useOrgQuery(['labour-cost', 'enabled'], labourCostRepository.enabled, { enabled, staleness: 'live' });
}
export function useLabourClasses(enabled = true) {
  return useOrgQuery(['labour-cost', 'classes'], labourCostRepository.classes, { enabled, staleness: 'live' });
}
export function useLabourRates(enabled = true) {
  return useOrgQuery(['labour-cost', 'rates'], labourCostRepository.rates, { enabled });
}
/** Everyone PMO can price, with the rate of today: the first read of Administration › Labour cost. */
export function useLabourRatePeople(enabled = true) {
  return useOrgQuery(['labour-cost', 'rate-people'], labourCostRepository.people, { enabled, staleness: 'live' });
}
export function useLabourPersonRates(key: LabourPersonKey | null) {
  return useOrgQuery(['labour-cost', 'person-rates', key?.workerId ?? null, key?.profileId ?? null],
    () => labourCostRepository.personRates(key ?? { workerId: null, profileId: null }), { enabled: key !== null, staleness: 'live' });
}

export function useLabourClassAssignments(enabled = true) {
  return useOrgQuery(['labour-cost', 'assignments'], labourCostRepository.assignments, { enabled });
}
/** People in the register with no login: the picker for a labour class assignment. */
export function usePeopleWithoutLogin(enabled = true) {
  return useOrgQuery(['labour-cost', 'people-without-login'], labourCostRepository.peopleWithoutLogin, { enabled });
}

/** A rate can change every project figure while labour is in project cost. The save waits only for the labour lists on screen. */
export function refreshAfterLabourCost(qc: QueryClient, orgId: string | undefined): Promise<void> {
  void invalidateAfterOrgCostSetting(qc);
  return qc.refetchQueries({ queryKey: root(orgId), type: 'active' }, { cancelRefetch: false });
}

export function useLabourCostMutations() {
  const qc = useQueryClient();
  const orgId = useOrgId();
  const refresh = () => refreshAfterLabourCost(qc, orgId);
  const refreshConflict = async (error: unknown) => {
    if (error && typeof error === 'object' && 'code' in error && error.code === '40001') await refresh();
  };
  return {
    applyInterval: useMutation({ mutationFn: labourCostRepository.applyInterval, onSuccess: refresh, onError: refreshConflict }),
    applyIfCurrent: useMutation({ mutationFn: labourCostRepository.applyIfCurrent, onSuccess: refresh, onError: refreshConflict }),
    setEnabled: useMutation({ mutationFn: (on: boolean) => labourCostRepository.setEnabled(on), onSuccess: refresh }),
    addClass: useMutation({ mutationFn: (v: { code: string; name: string }) => labourCostRepository.addClass(v.code, v.name), onSuccess: refresh }),
    renameClass: useMutation({ mutationFn: (v: { id: string; name: string }) => labourCostRepository.renameClass(v.id, v.name), onSuccess: refresh }),
    archiveClass: useMutation({ mutationFn: (v: { id: string; archived: boolean }) => labourCostRepository.archiveClass(v.id, v.archived), onSuccess: refresh }),
    saveRate: useMutation({ mutationFn: (v: LabourRateInput) => labourCostRepository.saveRate(v), onSuccess: refresh }),
    savePersonRate: useMutation({ mutationFn: (v: { input: LabourRateInput; version: string; rateId?: string }) => labourCostRepository.savePersonRate(v.input, v.version, v.rateId), onSuccess: refresh, onError: refreshConflict }),
    endRate: useMutation({ mutationFn: (v: { id: string; endDate: string }) => labourCostRepository.endRate(v.id, v.endDate), onSuccess: refresh }),
    archiveRate: useMutation({ mutationFn: (id: string) => labourCostRepository.archiveRate(id), onSuccess: refresh }),
    saveAssignment: useMutation({ mutationFn: (v: LabourClassAssignmentInput) => labourCostRepository.saveAssignment(v), onSuccess: refresh }),
    endAssignment: useMutation({ mutationFn: (v: { id: string; endDate: string }) => labourCostRepository.endAssignment(v.id, v.endDate), onSuccess: refresh }),
    archiveAssignment: useMutation({ mutationFn: (id: string) => labourCostRepository.archiveAssignment(id), onSuccess: refresh }),
  };
}

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import type { CertificateFilters, SetRateInput, RecordBackchargeInput, BillCertificateInput, OpenBackchargeScope } from '@/src/lib/db/subcontractCertificates';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';

export { useSubcontractPoById, useSubcontractPoSearch } from './useSubcontractPoSearch';

/**
 * Subcontractor progress certificates (#2584) over the repository seam (ADR-0017). Keys carry org_id (tenant scope).
 * Every write invalidates every certificate read: a transition changes the list, the view and the PO position.
 */
const ROOT = 'subcontract-certificates';

export function useCertificates(filters: CertificateFilters) {
  return useOrgQuery([ROOT, 'list', filters.status ?? '', filters.offset ?? 0, ...(filters.pageSize ? [filters.pageSize] : [])], () => repositories.subcontractCertificates.list(filters));
}

export function useCertificateView(id: string | undefined) {
  return useOrgQuery([ROOT, 'view', id], () => repositories.subcontractCertificates.view(id as string), { enabled: Boolean(id) });
}

export function useSubcontractPos() {
  return useOrgQuery([ROOT, 'pos'], () => repositories.subcontractCertificates.subcontractPos());
}

export function useOpenBackcharges(scope?: OpenBackchargeScope) {
  return useOrgQuery(
    [ROOT, 'backcharges', scope],
    () => scope ? repositories.subcontractCertificates.openBackcharges(scope) : Promise.resolve([]),
    { enabled: Boolean(scope) },
  );
}

export function useRateLines(vendorId?: string) {
  return useOrgQuery([ROOT, 'rates', vendorId ?? ''], () => repositories.subcontractCertificates.rateLines(vendorId));
}

export function useCertificateMutations() {
  const qc = useQueryClient();
  const repo = repositories.subcontractCertificates;
  const invalidate = () => qc.invalidateQueries({ queryKey: [ROOT] });
  const useWrite = <V, R>(fn: (v: V) => Promise<R>) => useMutation({ mutationFn: fn, onSuccess: invalidate });
  return {
    prepare: useWrite((v: { poId: string; periodStart: string }) => repo.prepare(v.poId, v.periodStart)),
    submit: useWrite((id: string) => repo.submit(id)),
    returnToPreparer: useWrite((v: { id: string; reason: string }) => repo.returnToPreparer(v.id, v.reason)),
    approve: useWrite((id: string) => repo.approve(id)),
    cancel: useWrite((v: { id: string; reason: string }) => repo.cancel(v.id, v.reason)),
    bill: useWrite((v: BillCertificateInput) => repo.bill(v)),
    setDeselection: useWrite((v: Parameters<typeof repo.setDeselection>[0]) => repo.setDeselection(v)),
    prepareAcceptance: useWrite((id: string) => repo.prepareAcceptance(id)),
    recordBackcharge: useWrite((v: RecordBackchargeInput) => repo.recordBackcharge(v)),
    setBackcharge: useWrite((v: { certificateId: string; backchargeId: string; include: boolean }) => repo.setBackcharge(v.certificateId, v.backchargeId, v.include)),
    setRate: useWrite((v: SetRateInput) => repo.setRate(v)),
  };
}

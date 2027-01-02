import { useMutation, useQuery, useQueryClient, type Query, type QueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import type { EquipmentStatus } from '@/src/lib/equipmentMetrics';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { useOrgId } from '@/src/hooks/useOrgId';
import { rentalTermHistoryQuery } from '@/src/lib/routeQueries/equipmentReads';

/** Equipment availability (#2526) over the repository seam (ADR-0017). Keys carry org_id (tenant scope). */
const KEY = 'equipment-availability';

/**
 * A save waits for the status, record and proof reads the next step shows. The month metrics cover up to 200 machines
 * in a card below the list, so they refresh on their own. A key is `[KEY, orgId, name, ...]`.
 */
function refreshAvailability(qc: QueryClient) {
  const isMetrics = (query: Query) => query.queryKey[2] === 'metrics';
  void qc.invalidateQueries({ queryKey: [KEY], predicate: isMetrics });
  return qc.invalidateQueries({ queryKey: [KEY], predicate: (query) => !isMetrics(query) });
}

export function useSavedRentalChecks(assetId?: string, procurementId?: string) {
  return useOrgQuery([KEY, 'saved-checks', assetId, procurementId], () => repositories.equipmentAvailability.savedRentalChecks(assetId, procurementId), { enabled: Boolean(assetId || procurementId) });
}
export function useRentalInvoiceChoices(assetId: string) {
  return useOrgQuery([KEY, 'invoice-choices', assetId], () => repositories.equipmentAvailability.rentalInvoiceChoices(assetId), { enabled: Boolean(assetId) });
}
export function useRefreshRentalChecks() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: [KEY] });
}

export function useLatestStatusDays(assetIds: string[], asOf: string) {
  return useOrgQuery([KEY, 'latest', assetIds, asOf], () => repositories.equipmentAvailability.listLatestStatusDays(assetIds, asOf), { enabled: assetIds.length > 0 });
}
export function useEquipmentProofs(assetIds: string[], date: string) {
  return useOrgQuery([KEY, 'proofs', assetIds, date], () => repositories.equipmentAvailability.listEquipmentProofs(assetIds, date), { enabled: Boolean(date) && assetIds.length > 0 });
}
export function useDowntimeFlags() {
  return useOrgQuery([KEY, 'flags'], () => repositories.equipmentAvailability.listDowntimeFlags());
}
export function useEquipmentMetrics(assetIds: string[], from: string, to: string, grain: 'day' | 'week' | 'month', enabled: boolean) {
  return useOrgQuery(
    [KEY, 'metrics', assetIds, from, to, grain],
    () => repositories.equipmentAvailability.getMetrics(assetIds, from, to, grain),
    { enabled: enabled && assetIds.length > 0 },
  );
}
export function useSetStatusBulk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { date: string; items: { asset_id: string; status: EquipmentStatus; note?: string }[] }) =>
      repositories.equipmentAvailability.setStatusBulk(v.date, v.items),
    onSuccess: () => refreshAvailability(qc),
  });
}
export function useAttachProof() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { assetId: string; date: string; file: File; note?: string }) => {
      const { path } = await repositories.equipmentAvailability.addProof(v.assetId, v.date, v.file.name, v.note);
      await repositories.equipmentAvailability.uploadProof(path, v.file);
    },
    onSuccess: () => refreshAvailability(qc),
  });
}
export function useRentalTermHistory(assetId: string, enabled: boolean) {
  const orgId = useOrgId();
  return useQuery({ ...rentalTermHistoryQuery(orgId, assetId), enabled: Boolean(orgId) && Boolean(assetId) && enabled });
}
export function useRentalTerms() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: repositories.equipmentAvailability.saveRentalTerm,
    onSuccess: async () => { await Promise.all([refreshAvailability(qc), qc.invalidateQueries({ queryKey: ['equipment-assets'] })]); } });
}

export function useEndRentalTerm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ termId, date }: { termId: string; date: string }) =>
      repositories.equipmentAvailability.endRentalTerm(termId, date),
    onSuccess: () => refreshAvailability(qc),
  });
}

export function useEquipmentOwnership() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (v: { assetId: string; ownership: 'owned' | 'rented'; inServiceOn: string | null }) => repositories.equipmentAvailability.setOwnership(v.assetId, v.ownership, v.inServiceOn),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['equipment-assets'] }) });
}
export function useChangeRentalRate() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (v: { assetId: string; date: string; rate: string }) => repositories.equipmentAvailability.changeRentalRate(v.assetId, v.date, v.rate),
    onSuccess: () => refreshAvailability(qc) });
}

export function useEquipmentWorkingHours() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: repositories.equipmentAvailability.setWorkingHours, networkMode: 'always', onSuccess: () => refreshAvailability(qc) });
}

export function useRentalCheck() {
  return useMutation({ mutationFn: (v: { assetId: string; from: string; to: string; invoice?: string; reason?: string }) =>
    repositories.equipmentAvailability.rentalCheck(v.assetId, v.from, v.to, v.invoice || null, v.reason || null) });
}

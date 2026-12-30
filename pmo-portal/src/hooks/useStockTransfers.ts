import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { stockTransfersRepository as repo, type TransferStatus } from '@/src/lib/repositories/stockTransfers';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { proofStatusQuery, stockTransferQuery, stockTransfersQuery, transferSettingsQuery } from '@/src/lib/routeQueries/siteReads';

/** The organisation's transfer mode and proof timing (#2690). While it has not loaded, screens behave as one-step: nothing new shows. */
export function useTransferSettings(enabled = true) {
  const orgId = useOrgId();
  return useQuery({ ...transferSettingsQuery(orgId), enabled: enabled && Boolean(orgId), retry: false });
}
/** The default receiver for a transfer to this location: the supervisor of its work order (#3103). Unknown or ambiguous = no default. */
export function useDestinationSupervisor(warehouseId: string) {
  const orgId = useOrgId();
  return useQuery({ queryKey: ['stock-site-supervisor', orgId, warehouseId], queryFn: () => repo.siteSupervisorOf(warehouseId), enabled: Boolean(orgId && warehouseId), staleTime: 60_000, retry: false });
}
export const useIsTwoStep = (enabled = true): boolean => useTransferSettings(enabled).data?.mode === 'two_step';

export function useStockTransfers(status?: TransferStatus, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ ...stockTransfersQuery(orgId, status), enabled: enabled && Boolean(orgId) });
}
export function useStockTransfer(id: string | undefined) {
  const orgId = useOrgId();
  return useQuery({ ...stockTransferQuery(orgId, id), enabled: Boolean(id) && Boolean(orgId) });
}
/** Letters and other documents a transfer can name, searched on the server while the picker is open. */
export function useReferenceDocuments(search: string, enabled: boolean) {
  return useOrgQuery(['stock-reference-documents', search], () => repo.referenceDocuments(search), { enabled });
}
export function useTransferConfirmations(id: string | undefined) {
  return useOrgQuery(['stock-transfer-confirmations', id], () => repo.confirmations(id!), { enabled: Boolean(id) });
}
/** A short-lived link to one handover photo; no link while it loads or if the file cannot be read. */
export function useHandoverPhotoUrl(path: string | null) {
  return useQuery({ queryKey: ['stock-handover-photo', path], queryFn: () => repo.photos.url(path!), enabled: Boolean(path), staleTime: 240_000, retry: false });
}
export function useProofStatus(status?: 'outstanding' | 'complete', enabled = true) {
  // react-query refetches on window focus by default; the explicit true below was that default restated.
  const orgId = useOrgId();
  return useQuery({ ...proofStatusQuery(orgId, status), enabled: enabled && Boolean(orgId) });
}
/** The proof status of one transfer: its own page needs no other row (#3757). */
export function useTransferProofStatus(transferId: string | undefined) {
  return useOrgQuery(['stock-proof-status', 'one', transferId], async () => (await repo.proofStatus({ movementId: transferId }))[0] ?? null, { enabled: Boolean(transferId) });
}
/** After any transfer write the transfers, on-hand and proof reads are stale. */
export function useTransferRefresh() {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ['stock-transfers'] }), qc.invalidateQueries({ queryKey: ['stock-transfer'] }),
    qc.invalidateQueries({ queryKey: ['stock-transfer-confirmations'] }), qc.invalidateQueries({ queryKey: ['stock-proof-status'] }),
    qc.invalidateQueries({ queryKey: ['stock-on-hand'] }), qc.invalidateQueries({ queryKey: ['stock-transfer-settings'] }),
  ]);
}
export { useMutation };

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { stockReservationsRepository as repo } from '@/src/lib/repositories/stockReservations';
import { useOptionalOrgId as useOrgId } from '@/src/hooks/useOrgId';
import { useModuleOn } from '@/src/hooks/useOrgSwitch';
import { useStockOwnedByErp } from '@/src/hooks/useStockOwnedByErp';


/** The organisation's reservation settings (#2693), off by default. While unread or failed they read as off: nothing new shows. */
export function useReservationSettings() {
  const orgId = useOrgId();
  return useQuery({ queryKey: ['stock-reservation-settings', orgId], queryFn: () => repo.settings(), enabled: Boolean(orgId), staleTime: 60_000, retry: false });
}
export function useReservationsEnabled(): boolean {
  return useReservationsRead().on;
}
/** The setting's own read beside the answer: `applies` is false where the module is off or an ERP owns the stock, so no part waits on a read it would not use. */
export function useReservationsRead() {
  const moduleOn = useModuleOn('moduleStock');
  const erpOwnsStock = useStockOwnedByErp();
  const settings = useReservationSettings();
  return { settings, applies: moduleOn && !erpOwnsStock, on: settings.data?.enabled === true && moduleOn && !erpOwnsStock };
}
/** Free and reserved for the item-and-location pairs that hold a reservation (every other pair is all free: `withUnreservedFigures`); fetched only while reservations are on. */
export function useFreeReserved(enabled: boolean, warehouseId?: string) {
  const orgId = useOrgId();
  return useQuery({ queryKey: ['stock-free-reserved', orgId, warehouseId ?? 'all'], queryFn: () => repo.freeReserved(warehouseId, undefined, true), enabled: Boolean(orgId) && enabled, retry: false });
}
export function useWorkOrderReservations(workOrderId: string | undefined, enabled: boolean) {
  const orgId = useOrgId();
  return useQuery({ queryKey: ['wo-reservations', orgId, workOrderId], queryFn: () => repo.forWorkOrder(workOrderId!), enabled: Boolean(orgId) && Boolean(workOrderId) && enabled, retry: false });
}
/** After a reserve, release or setting change the figures are stale. */
export function useReservationRefresh() {
  const qc = useQueryClient();
  return () => Promise.all(['stock-reservation-settings', 'stock-free-reserved', 'wo-reservations'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}
import { can, type Role } from '@/src/auth/policy';

/** Who may reserve in the screen (UX only; the database decides): the location's keeper, a planner (master-data rank) or an Admin; never while viewing as another role. */
export function mayReserve(realRole: string | null | undefined, viewOnly: boolean, isKeeper: boolean): boolean {
  return can('manage', 'stockReservation', {
    realRole: (realRole as Role) ?? null,
    record: { viewOnly, isKeeper },
  });
}

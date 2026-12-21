import { useContext } from 'react';
import { QueryClient, QueryClientContext, useMutation, useQuery } from '@tanstack/react-query';
import { AuthContext } from '@/src/auth/AuthContext';
import * as dal from '@/src/lib/db/dsrStockIssue';
import { invalidateWorkOrderRecord } from '@/src/lib/routeQueries/useWorkOrderRecord';

/** #2676 hooks. Keys are org-scoped; the setting read never throws (a failed read means off). */
/** A screen rendered without a query client (a bare unit test of an older screen) reads nothing and shows no new control. */
const IDLE = new QueryClient();
const useClient = () => useContext(QueryClientContext) ?? IDLE;
const useOrg = () => useContext(AuthContext)?.currentUser?.org_id;
const key = (orgId: string | undefined, ...rest: unknown[]) => ['dsr-stock-issue', orgId, ...rest] as const;

export function useDsrStockSettings(enabled = true, strict = false) {
  const orgId = useOrg();
  const qc = useClient();
  return useQuery({ queryKey: key(orgId, strict ? 'settings-strict' : 'settings'), queryFn: strict ? dal.getDsrStockSettingsStrict : dal.getDsrStockSettings, enabled: Boolean(orgId) && enabled, staleTime: 60_000, retry: false }, qc);
}
export function useDsrStockStatus(reportId: string, enabled: boolean) {
  const orgId = useOrg();
  const qc = useClient();
  return useQuery({ queryKey: key(orgId, 'status', reportId), queryFn: () => dal.getDsrStockStatus(reportId), enabled: Boolean(orgId) && enabled, retry: false }, qc);
}
export function useDsrStockFlags(reportIds: string[], enabled: boolean) {
  const orgId = useOrg();
  const qc = useClient();
  return useQuery({ queryKey: key(orgId, 'flags', reportIds), queryFn: () => dal.listDsrStockFlags(reportIds), enabled: Boolean(orgId) && enabled && reportIds.length > 0, retry: false }, qc);
}
export function useSiteLocations(projectId: string, enabled: boolean) {
  const orgId = useOrg();
  const qc = useClient();
  return useQuery({ queryKey: key(orgId, 'locations', projectId), queryFn: () => dal.listSiteLocations(projectId), enabled: Boolean(orgId) && enabled, retry: false }, qc);
}
export function useConsumableFlags(enabled: boolean) {
  const orgId = useOrg();
  const qc = useClient();
  return useQuery({ queryKey: key(orgId, 'consumable-flags'), queryFn: dal.listConsumableFlags, enabled: Boolean(orgId) && enabled, retry: false }, qc);
}
/** Pre-validation preview facts: read-only and org-scoped; the query runs only while the validation-area preview is shown. */
export function useDsrStockPreviewFacts(input: { projectId: string; workOrderId: string; itemIds: string[] }, enabled: boolean) {
  const orgId = useOrg();
  const qc = useClient();
  const itemIds = [...new Set(input.itemIds)].sort();
  return useQuery({
    queryKey: key(orgId, 'preview-facts', input.projectId, input.workOrderId, itemIds),
    queryFn: () => dal.getDsrStockPreviewFacts({ projectId: input.projectId, workOrderId: input.workOrderId, itemIds }),
    enabled: Boolean(orgId) && enabled && Boolean(input.projectId) && Boolean(input.workOrderId),
    staleTime: 30_000,
    retry: false,
  }, qc);
}
export function useDsrStockMutations() {
  const qc = useClient();
  const orgId = useOrg();
  const refresh = () => qc.invalidateQueries({ queryKey: ['dsr-stock-issue'] });
  return {
    setSettings: useMutation({ mutationFn: (v: { enabled: boolean; items: dal.DsrStockItems }) => dal.setDsrStockSettings(v.enabled, v.items), onSuccess: refresh }, qc),
    // The location is the order record's `site_warehouse_id` (#3249), so the save also refreshes the record read —
    // otherwise the select snaps back to the previous value until the stale cache expires.
    setLocation: useMutation({ mutationFn: (v: { workOrderId: string; warehouseId: string | null }) => dal.setWorkOrderSiteLocation(v.workOrderId, v.warehouseId), onSuccess: () => { refresh(); invalidateWorkOrderRecord(qc, orgId); } }, qc),
    setConsumable: useMutation({ mutationFn: (v: { itemId: string; consumable: boolean }) => dal.setItemConsumable(v.itemId, v.consumable), onSuccess: refresh }, qc),
  };
}

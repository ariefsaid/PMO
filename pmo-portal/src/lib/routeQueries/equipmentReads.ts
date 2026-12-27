import { repositories } from '../repositories';

/** The equipment pages' first reads, shared by the pages' hooks and the early route read. */
export const equipmentAssetPagesQuery = (orgId: string | undefined) => ({
  queryKey: ['equipment-assets', orgId, 'pages'] as const,
  queryFn: ({ pageParam }: { pageParam: number }) => repositories.equipment.listAssets(pageParam),
  initialPageParam: 0,
});
export const equipmentAssetQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['equipment-assets', orgId, 'one', id ?? ''] as const,
  queryFn: () => repositories.equipment.getAsset(id as string),
});
export const equipmentUsageTotalsQuery = (orgId: string | undefined, q: { projectId?: string; assetId?: string; from: string; to: string }) => ({
  queryKey: ['equipment-usage-totals', orgId, q] as const,
  queryFn: () => repositories.equipment.listUsageTotals(q),
});
export const equipmentCostingQuery = (orgId: string | undefined, includeHistory = false, assetId?: string) => ({
  queryKey: ['equipment-costing', orgId, includeHistory, ...(assetId ? [assetId] : [])] as const,
  queryFn: () => assetId ? repositories.equipment.listCosting(includeHistory, assetId) : repositories.equipment.listCosting(includeHistory),
});
export const equipmentAllocationsQuery = (orgId: string | undefined, q: { assetId?: string; projectId?: string; from: string; to: string }) => ({
  queryKey: ['equipment-allocations', orgId, q] as const,
  queryFn: () => repositories.equipment.listAllocations(q),
});
export const rentalTermHistoryQuery = (orgId: string | undefined, assetId: string) => ({
  queryKey: ['equipment-availability', orgId, 'terms', assetId] as const,
  queryFn: () => repositories.equipmentAvailability.listRentalTerms(assetId),
});

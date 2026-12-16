import { useQuery } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useOrgId } from '@/src/hooks/useOrgId';
import type { AssetIdentity } from '@/src/lib/db/equipment';

/**
 * The name of just the machine a closed asset picker points at (ux3551). One cache entry per org and id, so two pickers
 * that name the same machine share one read. `null` means the read succeeded and the machine is not readable (confirmed
 * missing); an error stays an error, never "no machine".
 */
export function useEquipmentAssetIdentityById(id: string | undefined, enabled = true) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['equipment-assets', orgId, 'asset-identity-one', id ?? ''],
    queryFn: async (): Promise<AssetIdentity | null> =>
      (await repositories.equipment.identitiesByIds([id as string]))[0] ?? null,
    enabled: Boolean(orgId && id) && enabled,
  });
}

import { useQuery } from '@tanstack/react-query';
import { useOrgId } from '@/src/hooks/useOrgId';
import { orgSettingStatusRepository, type OrgSettingStatusKey } from '@/src/lib/repositories/orgSettingStatus';
import type { OrgSettingKey } from '@/src/lib/orgSettingsCatalogue';

/**
 * On/off for the settings that are not on the switch module (#2746, #2990). `undefined` means not read yet or not readable, and the
 * row then shows no state. A setting with no entry here has no cheap boolean read (a mode, a number, a list) and the page shows only
 * its link; one that is on for every organisation is not read at all. Nothing is kept after the page closes, so a change made on
 * the setting's own page shows on the next visit.
 */
const statusHook = (key: OrgSettingStatusKey) => function useSettingStatus(): boolean | undefined {
  const orgId = useOrgId();
  const q = useQuery({ queryKey: ['org-setting-status', orgId, key], queryFn: () => orgSettingStatusRepository.isOn(key), enabled: Boolean(orgId), gcTime: 0 });
  return q.isError ? undefined : q.data;
};

export const STATUS_HOOKS = {
  dsrStockIssue: statusHook('dsrStockIssue'),
  threeWayMatch: statusHook('threeWayMatch'),
  labourCost: statusHook('labourCost'),
  equipmentPlan: statusHook('equipmentPlan'),
} satisfies Partial<Record<OrgSettingKey, () => boolean | undefined>>;

export type StatusKey = keyof typeof STATUS_HOOKS;

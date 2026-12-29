import { SERVER_SESSION_QUERY_OPTIONS } from '../queryPolicies';
import { orgSwitch, orgSwitchRepository, type OrgSwitchKey } from '../repositories/orgSwitches';

export const orgSwitchKey = (orgId: string | undefined, key: OrgSwitchKey): readonly unknown[] => {
  const root = orgSwitch(key).cacheRoot;
  return root ? [root, orgId] : ['org-setting', orgId, key];
};

export const orgSwitchQuery = (orgId: string | undefined, key: OrgSwitchKey, enabled = true) => ({
  queryKey: orgSwitchKey(orgId, key),
  queryFn: () => orgSwitchRepository.read(key),
  enabled: enabled && Boolean(orgId),
  ...(orgSwitch(key).retry === false ? { retry: false } : {}),
  ...SERVER_SESSION_QUERY_OPTIONS,
});

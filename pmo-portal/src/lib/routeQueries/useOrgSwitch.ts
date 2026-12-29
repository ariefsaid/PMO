import { SERVER_SESSION_QUERY_OPTIONS } from '../queryPolicies';
import { orgSwitchRepository, type OrgSwitchKey } from '../repositories/orgSwitches';

/** The query root a feature's own hook already keeps the same boolean under, so both share one cached read (#2990). */
const FEATURE_ROOT: Partial<Record<OrgSwitchKey, string>> = { hidePrices: 'org-hide-prices-enabled', orderNeededBy: 'org-po-needed-by-required' };

export const orgSwitchKey = (orgId: string | undefined, key: OrgSwitchKey): readonly unknown[] => {
  const root = FEATURE_ROOT[key];
  return root ? [root, orgId] : ['org-setting', orgId, key];
};

export const orgSwitchQuery = (orgId: string | undefined, key: OrgSwitchKey, enabled = true) => ({
  queryKey: orgSwitchKey(orgId, key),
  queryFn: () => orgSwitchRepository.read(key),
  enabled: enabled && Boolean(orgId),
  // The price shield closes on the first failed read, as its own hook does, not after the retries.
  ...(key === 'hidePrices' ? { retry: false } : {}),
  ...SERVER_SESSION_QUERY_OPTIONS,
});

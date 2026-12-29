import { useMemo } from 'react';
import { useOrderJobRoles } from './useOrderJobRoles';
import { useBuiltInRoleName } from './useOrgRoleNames';
import { useStoredOrgSwitch } from './useOrgSwitch';

/**
 * The names of the roles that may order an approved purchase (#3568), as `actor_may_order_purchases()` resolves them: the stored list,
 * else Buyer while built-in roles are on, else none. Undefined until both answers are known. Pass false when no purchase is on show.
 */
export function useOrderRoleNames(enabled: boolean): string[] | undefined {
  const { data: stored } = useOrderJobRoles(enabled);
  const { data: builtInOn } = useStoredOrgSwitch('builtInRoles', enabled);
  const roleName = useBuiltInRoleName();
  return useMemo(() => {
    if (stored === undefined) return undefined;
    if (stored !== null) return stored.map(roleName);
    return builtInOn === undefined ? undefined : builtInOn ? [roleName('buyer')] : [];
  }, [stored, builtInOn, roleName]);
}

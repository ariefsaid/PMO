/**
 * The list pages the reader may open (#3448): the navigation entries the rail would offer them,
 * so a source chip never links to a door the rail hides. Deny by default while anything loads.
 */
import { useMemo } from 'react';
import type { UserRole } from '@/types';
import { useOptionalRealRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgFeatures } from '@/src/hooks/useOrgFeatures';
import { FEATURE_ENV_DEFAULT, type OrgFeatureKey } from '@/src/lib/features';
import { visibleNavItems } from '@/src/components/shell/navVisibility';

export function useListPathAccess(): ReadonlySet<string> {
  const role = useOptionalRealRole() as UserRole | null;
  const may = usePermission();
  const { data: orgFeatures } = useOrgFeatures();
  return useMemo(() => {
    if (!role) return new Set<string>();
    const featureEnabled = (key: OrgFeatureKey): boolean => orgFeatures?.[key] ?? FEATURE_ENV_DEFAULT[key];
    return new Set(
      visibleNavItems({
        role, realRole: role, featureEnabled, canViewStatements: false, userViewsEnabled: false,
        hasEligibleTimesheets: false, may,
      }).map((item) => item.to.split('?')[0]),
    );
  }, [role, may, orgFeatures]);
}

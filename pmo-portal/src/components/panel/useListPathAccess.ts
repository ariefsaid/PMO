/**
 * The list pages the reader may open (#3448): the navigation entries the menu offers them, computed
 * from the same inputs the menu passes, so a source chip never links to a door the menu hides.
 * Deny by default while anything loads.
 */
import { useMemo } from 'react';
import type { UserRole } from '@/types';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useMenuPermission } from '@/src/auth/viewAsJobRoles';
import { useFeature } from '@/src/auth/useFeature';
import { useOrgFeatures } from '@/src/hooks/useOrgFeatures';
import { useLeaveEnabled } from '@/src/hooks/useLeaveEnabled';
import { useClearanceMenuOn } from '@/src/hooks/useClearanceMenuOn';
import { useMenuSwitchOn } from '@/src/hooks/useMenuSwitchOn';
import { useSafetyMenuOn } from '@/src/hooks/useSafetyMenuOn';
import { useMayOrderPurchases } from '@/src/hooks/useOrderJobRoles';
import { FEATURE_ENV_DEFAULT, type OrgFeatureKey } from '@/src/lib/features';
import { visibleNavItems } from '@/src/components/shell/navVisibility';

export function useListPathAccess(): ReadonlySet<string> {
  const { effectiveRole, realRole } = useEffectiveRole();
  const may = useMenuPermission();
  const { data: orgFeatures } = useOrgFeatures();
  const userViewsEnabled = useFeature('user_views');
  const leaveEnabled = useLeaveEnabled();
  const clearanceEnabled = useClearanceMenuOn();
  const safetyEnabled = useSafetyMenuOn();
  const paymentRequestsEnabled = useMenuSwitchOn('paymentRequests');
  const mayOrderPurchases = useMayOrderPurchases();
  const canViewStatements = may('view', 'financialStatements');
  return useMemo(() => {
    if (!effectiveRole) return new Set<string>();
    const featureEnabled = (key: OrgFeatureKey): boolean => orgFeatures?.[key] ?? FEATURE_ENV_DEFAULT[key];
    return new Set(
      visibleNavItems({
        role: effectiveRole as UserRole, realRole: (realRole as UserRole | null) ?? null, featureEnabled, canViewStatements,
        userViewsEnabled, hasEligibleTimesheets: false, leaveEnabled, clearanceEnabled, safetyEnabled, paymentRequestsEnabled, mayOrderPurchases, may,
      }).map((item) => item.to.split('?')[0]),
    );
  }, [effectiveRole, realRole, may, orgFeatures, canViewStatements, userViewsEnabled, leaveEnabled, clearanceEnabled, safetyEnabled, paymentRequestsEnabled, mayOrderPurchases]);
}

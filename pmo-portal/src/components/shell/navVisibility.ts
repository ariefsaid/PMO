import { UserRole } from '@/types';
import type { IconName } from '@/src/components/blocks/Icon';
import type { OrgFeatureKey } from '@/src/lib/features';
import type { Action, Entity } from '@/src/auth/policy';
import type { NavigationGroup } from './navigationOrder';
import { NAV_REGISTRY, audienceRoles } from './navRegistry';

// The rail's destinations and the gate that decides which a person sees. A leaf, so the phone bar
// can import it without loading the rail (#3534).

export interface NavItem {
  to: string;
  text: string;
  icon: IconName;
  roles: UserRole[];
  /** Missing for the three unheaded destinations above the grouped sections. */
  group?: NavigationGroup;
  /**
   * Optional per-org entitlement gate (ops-admin-surface S6, FR-ENT-005). When set, the item
   * renders only if the org's `org_features` row (or the env default when absent) resolves the
   * key to true. An Operator may toggle these for an org (Admin › Features); core modules
   * (projects/dashboard/approvals/administration) are NEVER gated and stay ungated here.
   */
  feature?: OrgFeatureKey;
  /** Show only when this entitlement is OFF (the item's job is done elsewhere when it is on). */
  unlessFeature?: OrgFeatureKey;
  /** Finance destinations require both the signed-in role and the selected preview role. */
  realRoleOnly?: boolean;
}

/**
 * The rail's destinations, derived from the one navigation registry (#2986): every entry except the
 * Administration foot, in registry order. Role, feature and real-role gates only remove entries.
 */
export const ALL_ITEMS: NavItem[] = NAV_REGISTRY.filter(({ placement }) => placement !== 'foot').map((entry) => ({
  to: entry.path,
  text: entry.label,
  icon: entry.icon,
  roles: [...audienceRoles(entry.audience)],
  ...(entry.placement !== 'top' && entry.placement !== 'foot' ? { group: entry.placement } : {}),
  ...(entry.feature ? { feature: entry.feature } : {}),
  ...(entry.unlessFeature ? { unlessFeature: entry.unlessFeature } : {}),
  ...(entry.realRoleOnly ? { realRoleOnly: true } : {}),
}));

/**
 * Walk G9: a menu entry whose page refuses by policy is offered only when `can()` admits the reader to that page, so the
 * menu never shows a door the role is then refused at. The page's own gate, named once in the registry.
 */
const NAV_PERMISSION = new Map(NAV_REGISTRY.flatMap(({ path, permission }) => (permission ? [[path, permission] as const] : [])));

export interface NavVisibility {
  role: UserRole;
  realRole: UserRole | null;
  featureEnabled: (key: OrgFeatureKey) => boolean;
  canViewStatements: boolean;
  userViewsEnabled: boolean;
  hasEligibleTimesheets: boolean;
  /** #2708: the organisation switched leave requests on. Absent means off, so the entry stays out. */
  leaveEnabled?: boolean;
  /** #3275: the organisation switched the clearance checklist on. Absent means off, so the entry stays out. */
  clearanceEnabled?: boolean;
  /** roles-that-decide FR-RTD-009: the person orders by built-in role (the database gate), so Procurement is theirs too. */
  mayOrderPurchases?: boolean;
  /** The organisation switched the safety module on. Absent means off, so the entry stays out. */
  safetyEnabled?: boolean;
  /** The organisation switched payment requests on. Absent means off, so both entries stay out. */
  paymentRequestsEnabled?: boolean;
  /** The reader's `can()`; when given, an entry whose page gates by policy shows only if that gate admits them. */
  may?: (action: Action, entity: Entity) => boolean;
}

/**
 * The destinations this person can open, in registry order. Shared by the rail and the phone bar
 * so the two never disagree about what a role may reach.
 */
export function visibleNavItems({ role, realRole, featureEnabled, canViewStatements, userViewsEnabled, hasEligibleTimesheets, leaveEnabled, clearanceEnabled, safetyEnabled, paymentRequestsEnabled, mayOrderPurchases, may }: NavVisibility): NavItem[] {
  return ALL_ITEMS.filter(
    (i) => (i.realRoleOnly
      ? (realRole ? i.roles.includes(role) && i.roles.includes(realRole) : false)
      : (i.roles.includes(role) || (i.to === '/approvals' && hasEligibleTimesheets)
         || (i.to === '/procurement' && mayOrderPurchases === true && role === realRole))) && (!i.feature || featureEnabled(i.feature)) && (!i.unlessFeature || !featureEnabled(i.unlessFeature)) && (i.to !== '/finance/statements' || canViewStatements),
  ).filter((i) => i.to !== '/views' || userViewsEnabled).filter((i) => i.to !== '/leave' || leaveEnabled === true).filter((i) => i.to !== '/clearance' || clearanceEnabled === true).filter((i) => i.to !== '/safety' || safetyEnabled === true)
    .filter((i) => (i.to !== '/payment-requests' && i.to !== '/finance/payment-lists') || paymentRequestsEnabled === true)
    .filter((i) => { const gate = NAV_PERMISSION.get(i.to); return !may || !gate || may(gate[0], gate[1]); })
    .map((item) => item.to === '/imprest' && (role === UserRole.Finance || role === UserRole.Executive) ? { ...item, group: 'Finance' as const } : item);
}

import { RailDrawerContext } from './railDrawerContext';
import { useAfterFirstData } from './afterFirstDataContext';
import React, { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useIsOperator } from '@/src/auth/useIsOperator';
import { UserRole } from '@/types';
import { cn } from '@/src/components/ui/cn';
import { Icon, type IconName } from '@/src/components/ui/icons';
import { useLeaveEnabled } from '@/src/hooks/useLeave';
import { useClearanceMenuOn } from '@/src/hooks/useClearance';
import { useSafetyMenuOn } from '@/src/hooks/useSafetyDays';
import { useTerms } from '@/src/lib/i18n/terms';
import { useBuiltInRoleKey, usePermission } from '@/src/auth/usePermission';
import { roleHasCapability } from '@/src/auth/builtInRoles';
import { useMayOrderPurchases } from '@/src/hooks/useOrderJobRoles';
import { useOverdueInvoiceCount } from '@/src/hooks/useOverdueInvoiceCount';
import { useApprovalsEntryOffered } from '@/src/hooks/useWaitingForYou';
import { AuthContext } from '@/src/auth/AuthContext';
import { useFeature } from '@/src/auth/useFeature';
import { AppVersion } from '@/src/components/AppVersion';
import { ApprovalsNavCount } from './ApprovalsNavCount';
import {
  FEATURE_ENV_DEFAULT,
  type OrgFeatureKey,
} from '@/src/lib/features';
import { useOrgFeatures } from '@/src/hooks/useOrgFeatures';
import { useUserViews } from '@/src/hooks/useUserViews';
import { MODULES, railParentForPath } from './routeMatch';
import { functionItemRank, groupOrderForRole, type NavigationGroup } from './navigationOrder';
import { BUILT_IN_ROLES } from '@/src/auth/builtInRoles';
import type { Action, Entity } from '@/src/auth/policy';

// Map profiles.role string → UserRole enum explicitly (preserved from Sidebar.tsx).
// A future enum rename is a compile error here rather than a silent nav bug.
const ROLE_MAP: Record<string, UserRole> = {
  [UserRole.Executive]: UserRole.Executive,
  [UserRole.ProjectManager]: UserRole.ProjectManager,
  [UserRole.Finance]: UserRole.Finance,
  [UserRole.Engineer]: UserRole.Engineer,
  [UserRole.Admin]: UserRole.Admin,
};

function toUserRole(role: string | null): UserRole | null {
  if (!role) return null;
  return ROLE_MAP[role] ?? null;
}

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

// This is the one ordered navigation registry. Role, feature and real-role gates only remove
// entries from this sequence; the order never changes for the current role. The `ALL_ITEMS` name
// is load-bearing: scripts/check-module-completeness.mjs parses this block by it.
/** Roles that always have the Approvals entry; any other role has it when it can decide something (`useApprovalsEntryOffered`). */
const APPROVALS_ROLES: UserRole[] = [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin];

// eslint-disable-next-line react-refresh/only-export-components -- registry constant co-located with its rail; HMR-only lint concern
export const ALL_ITEMS: NavItem[] = [
  { to: '/approvals', text: 'Approvals', icon: 'approvals', roles: APPROVALS_ROLES },
  { to: '/', text: 'Dashboard', icon: 'dashboard', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  { to: '/sales', text: 'Sales Pipeline', icon: 'funnel', group: 'Sales', feature: 'sales_pipeline', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin] },
  { to: '/companies', text: 'Companies', icon: 'companies', group: 'Sales', feature: 'crm', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin] },
  { to: '/contacts', text: 'Contacts', icon: 'contacts', group: 'Sales', feature: 'crm', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin] },
  { to: '/projects', text: 'Projects', icon: 'projects', group: 'Delivery', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // The work orders the reader may see, across projects (a front door; the project's contract card stays the other path).
  { to: '/work-orders', text: 'Work orders', icon: 'doc', group: 'Delivery', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  { to: '/procurement', text: 'Procurement', icon: 'procurement', group: 'Delivery', feature: 'procurement', roles: [UserRole.Engineer, UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin] },
  { to: '/stock', text: 'Stock', icon: 'inbox', group: 'Delivery', feature: 'stock', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #1519: every member logs equipment usage; the Assets and approvals views gate by role inside the page.
  { to: '/equipment', text: 'Equipment', icon: 'equipment', group: 'Delivery', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // The asset register (machines, vehicles, tools). Reads are RLS-scoped, so every role gets the doorway.
  { to: '/equipment/assets', text: 'Equipment assets', icon: 'folder', group: 'Delivery', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // Safety: the monthly summary, only where the organisation switched the safety module on (`safetyEnabled`).
  { to: '/safety', text: 'Safety summary', icon: 'circle-check', group: 'Delivery', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #1522: every member reads site reports; entry and validation gate by role inside the pages.
  { to: '/site-reports', text: 'Site reports', icon: 'reports', group: 'Delivery', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #2528: crews, roster and attendance — every member reads; writes gate by role (and field controller) inside the page.
  // #3275: the HR group. People is the register itself, formerly buried in Administration (#2542).
  { to: '/people', text: 'People', icon: 'user', group: 'HR', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  { to: '/crews', text: 'Crews', icon: 'grid', group: 'HR', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #2708: leave and sick requests — only where the organisation switched them on (`leaveEnabled`).
  { to: '/leave', text: 'Leave', icon: 'clock', group: 'HR', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #2707/#3275: the cleared-for-site checklist, shown only where the organisation switched clearance on
  // (the org switch is applied in `visibleNavItems`, like Leave and Safety).
  { to: '/clearance', text: 'Clearance', icon: 'lock', group: 'HR', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #2527: documents for people and equipment expiring in the next 30 days (and what already has).
  { to: '/expiring-documents', text: 'Expiring documents', icon: 'bell', group: 'HR', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // Without CRM, PM and Finance keep their supplier doorway in the Delivery group.
  { to: '/companies?type=Vendor', text: 'Suppliers', icon: 'companies', group: 'Delivery', unlessFeature: 'crm', roles: [UserRole.ProjectManager, UserRole.Finance, UserRole.Admin] },
  // Incidents is visible to EVERY role — any member may file an incident (rbac-visibility.md §A/§G).
  // Gated behind the `incidents` feature flag (UI-hide-first); currently hidden (features.ts).
  { to: '/incidents', text: 'Incidents', icon: 'alert', group: 'Delivery', feature: 'incidents', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #526: Meetings — EVERY role may minute a meeting (OD-MTG-1, Engineer included); reads are RLS-scoped.
  { to: '/meetings', text: 'Meetings', icon: 'meetings', group: 'Delivery', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #1982: Calendar — what is due across projects. Reads are RLS-scoped, so every role gets it.
  { to: '/calendar', text: 'Calendar', icon: 'cal', group: 'Delivery', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // Finance section — gated by the relevant org entitlements. OD-NAR-2 (owner,
  // 2026-10-07, #784; supersedes DD-NAR-14 for navigation): with NO explicit org_features row the
  // entitlement follows revenue ownership — ON when no ERP owns revenue (PMO-native invoicing is
  // the default), OFF once an ERP owns it; an explicit row still wins, so an Operator can turn it
  // off. Resolution lives in useOrgFeatures (one place). Shown to Finance, Executive and Admin.
  { to: '/finance', text: 'Finance', icon: 'dollar', group: 'Finance', realRoleOnly: true, roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin] },
  // The claims board: every open claim by step and age (needs the revenue module).
  { to: '/finance/billing-board', text: 'Billing board', icon: 'cols', group: 'Finance', feature: 'revenue', realRoleOnly: true, roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin] },
  // 2875: the Project Control Manager and Lead Engineer (Project Manager / Engineer accounts) open the billing plan; `can()` below admits only a holder.
  { to: '/finance/billing-plan', text: 'Billing plan', icon: 'cols', group: 'Finance', feature: 'revenue', roles: [UserRole.ProjectManager, UserRole.Engineer] },
  { to: '/finance/receivables', text: 'Receivables', icon: 'invoices', group: 'Finance', feature: 'revenue', realRoleOnly: true, roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin] },
  { to: '/finance/payables', text: 'Payables', icon: 'payments', group: 'Finance', feature: 'procurement', realRoleOnly: true, roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin] },
  { to: '/finance/reports', text: 'Reports', icon: 'chart-column', group: 'Finance', feature: 'management_pack', realRoleOnly: true, roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin] },
  { to: '/finance/statements', text: 'Statements', icon: 'statements', group: 'Finance', feature: 'financial_statements', realRoleOnly: true, roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin] },
  // #895 manual journals: the Finance desk, role-gated (policy journal.view = Admin·Executive·Finance), no entitlement.
  { to: '/journals', text: 'Journals', icon: 'table', group: 'Finance', realRoleOnly: true, roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin] },
  { to: '/timesheets', text: 'Timesheets', icon: 'clock', group: 'My work', feature: 'timesheets', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Engineer, UserRole.Admin] },
  // #775: every member files their own claims; RLS scopes reads to own ∪ approval rank.
  { to: '/expenses', text: 'Expenses', icon: 'expenses', group: 'My work', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #1515: floats are visible to approval rank (policy imprestFloat.view = master-data roles); Engineers see none.
  { to: '/imprest', text: 'Site cash', icon: 'site-cash', group: 'My work', feature: 'imprest', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin] },
  // #2524: every member raises a request (policy materialRequest.create = ALL); RLS scopes reads.
  { to: '/material-requests', text: 'Material requests', icon: 'file', group: 'My work', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  { to: '/my-tasks', text: 'My Tasks', icon: 'clipboard-check', group: 'My work', roles: [UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  { to: '/views', text: 'My Views', icon: 'views', group: undefined, feature: 'user_views', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
];

/**
 * Walk G9: a menu entry whose page refuses by policy is offered only when `can()` admits the reader to that page, so the
 * menu never shows a door the role is then refused at. The page's own gate, named once here.
 */
const NAV_PERMISSION: Partial<Record<string, [Action, Entity]>> = {
  '/finance': ['view', 'finance'],
  '/finance/billing-board': ['view', 'billingWork'],
  '/finance/billing-plan': ['view', 'billingPlan'],
  '/finance/receivables': ['view', 'finance'],
  '/finance/payables': ['view', 'finance'],
  '/finance/reports': ['view', 'finance'],
  '/finance/statements': ['view', 'financialStatements'],
  '/journals': ['view', 'journal'],
  '/imprest': ['view', 'imprestFloat'],
  '/clearance': ['view', 'personClearance'],
};

const NAV_GROUPS: NavigationGroup[] = [...new Set(ALL_ITEMS.flatMap(({ group }) => group ? [group] : []))];
const NAV_GROUPS_STORAGE_KEY = 'shell.navigation.collapsedGroups';
const NAV_GROUPS_CHANGED_EVENT = 'navigationgroupschange';

function readCollapsedGroups(): Set<NavigationGroup> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(NAV_GROUPS_STORAGE_KEY) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is NavigationGroup => NAV_GROUPS.includes(value as NavigationGroup)));
  } catch {
    return new Set();
  }
}

function saveCollapsedGroups(groups: Set<NavigationGroup>): void {
  try {
    window.localStorage.setItem(NAV_GROUPS_STORAGE_KEY, JSON.stringify([...groups]));
  } catch {
    // The in-memory state still applies when storage is unavailable.
  }
  window.dispatchEvent(new Event(NAV_GROUPS_CHANGED_EVENT));
}

/** Whether `pathname` is inside the rail item `to` (query ignored; `/` and Finance match exactly). */
const pathInItem = (pathname: string, to: string): boolean => {
  const base = to.split('?')[0];
  if (base === '/' || base.startsWith('/finance')) return pathname === base;
  return pathname === base || pathname.startsWith(`${base}/`);
};

/** Maximum number of user-view entries displayed in the rail (OD-7, FR-VR-065). */
const MAX_NAV_VIEWS = 8;

/** Base classes shared by every nav anchor (primary items + Administration foot). */
const NAV_LINK_BASE =
  'touch-target flex h-[var(--control-height)] w-full items-center gap-3 rounded-md px-2.5 text-control font-medium [&_svg]:size-5 [&_svg]:shrink-0';

/** The two items that get stage-aware active-state overrides on `/projects/:id`. */
const STAGE_AWARE_PATHS = new Set(['/projects', '/sales']);

/**
 * G2: the Finance destination carries its overdue-invoice count again (a plain number badge,
 * named "N overdue invoices"). Sourced from the existing lean overdue read — no new query.
 * Rail unit harnesses can render without an AuthProvider; in the application the provider is
 * always present. Keep the data query behind that boundary so such shell-only renders stay pure.
 */
const FinanceOverdueCount: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const auth = useContext(AuthContext);
  if (!auth) return null;
  return <FinanceOverdueCountValue enabled={enabled} />;
};

const FinanceOverdueCountValue: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const { t } = useTranslation();
  const { data: count, isPending, isError } = useOverdueInvoiceCount(enabled);
  // Unknown is not zero: while the read is pending or failed there is no badge at all, and a
  // genuine zero prints nothing rather than a "0" that would read like work waiting.
  if (isPending || isError || count === undefined || count <= 0) return null;
  return (
    <span className="ml-auto inline-flex shrink-0 items-center gap-1.5">
      <span aria-hidden="true" className="sr-only">{count}</span>
      {/* Same shape as the Approvals count: the link reads "Finance, 3 overdue invoices". */}
      <span className="sr-only">
        , {t('financeHub:hub.overdueCount', '{{count}} overdue invoices', { count })}
      </span>
    </span>
  );
};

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
  /** The reader's `can()`; when given, an entry whose page gates by policy shows only if that gate admits them. */
  may?: (action: Action, entity: Entity) => boolean;
}

/**
 * The destinations this person can open, in registry order. Shared by the rail and the phone bar
 * so the two never disagree about what a role may reach.
 */
// eslint-disable-next-line react-refresh/only-export-components -- pure gate shared with the phone bar
export function visibleNavItems({ role, realRole, featureEnabled, canViewStatements, userViewsEnabled, hasEligibleTimesheets, leaveEnabled, clearanceEnabled, safetyEnabled, mayOrderPurchases, may }: NavVisibility): NavItem[] {
  return ALL_ITEMS.filter(
    (i) => (i.realRoleOnly
      ? realRole !== null && i.roles.includes(role) && i.roles.includes(realRole)
      : (i.roles.includes(role) || (i.to === '/approvals' && hasEligibleTimesheets)
         || (i.to === '/procurement' && mayOrderPurchases === true && role === realRole))) && (!i.feature || featureEnabled(i.feature)) && (!i.unlessFeature || !featureEnabled(i.unlessFeature)) && (i.to !== '/finance/statements' || canViewStatements),
  ).filter((i) => i.to !== '/views' || userViewsEnabled).filter((i) => i.to !== '/leave' || leaveEnabled === true).filter((i) => i.to !== '/clearance' || clearanceEnabled === true).filter((i) => i.to !== '/safety' || safetyEnabled === true)
    .filter((i) => { const gate = NAV_PERMISSION[i.to]; return !may || !gate || may(gate[0], gate[1]); })
    .map((item) => item.to === '/imprest' && (role === UserRole.Finance || role === UserRole.Executive) ? { ...item, group: 'Finance' as const } : item);
}

export interface RailProps {
  onNavigate?: () => void;
  /** Membership check unavailable for a role that has no ordinary Administration entry. */
  operatorAccessError?: boolean;
  /**
   * Stage-aware active-item override for `/projects/:id` detail routes (Option A, Task D).
   *
   * When non-null, the "Projects" (/projects) and "Sales Pipeline" (/sales) items switch
   * their active class from NavLink's URL-based `isActive` to this override:
   *   'salesPipeline' → Sales Pipeline active, Projects inactive
   *   'projects'      → Projects active, Sales Pipeline inactive
   *   null            → both items fall back to NavLink URL-based behaviour (unchanged)
   */
  railActiveOverride?: 'salesPipeline' | 'projects' | null;
  /**
   * Callback fired when the flag-gated "Assistant" toggle button is clicked (FR-AP-005).
   * Only rendered when the deployment flag AND the org's `agent_assistant` entitlement hold; absent otherwise.
   */
  onOpenAssistant?: () => void;
  /**
   * Whether the AssistantPanel is currently open. Used for aria-pressed on the
   * toggle button (WCAG 4.1.2 name/role/value; D-A2-1, Blocker 5/9).
   * Defaults to false when not provided.
   */
  assistantPanelOpen?: boolean;
  /**
   * #1834: fired with a rail link's `href` on hover, focus and pointerdown, so
   * the destination's code starts downloading before the click. The app wires
   * this to `preloadForPath`; absent, the rail never preloads (tests, storybook).
   */
  onPreloadHref?: (href: string) => void;
}

export const Rail: React.FC<RailProps> = React.memo(function Rail(props) {
  const auth = useContext(AuthContext);
  const { effectiveRole } = useEffectiveRole();
  // Any login whose role is not on the Approvals list may still decide something (a chain step, a delegation, a team); ask once.
  return auth && !APPROVALS_ROLES.includes(effectiveRole as UserRole) ? <RailWithDecisionStanding {...props} /> : <RailContent {...props} />;
});

const RailWithDecisionStanding: React.FC<RailProps> = (props) => {
  const offered = useApprovalsEntryOffered(useAfterFirstData());
  return <RailContent {...props} hasEligibleTimesheets={offered} />;
};

const RailContent: React.FC<RailProps & { hasEligibleTimesheets?: boolean }> = ({ onNavigate, railActiveOverride, onOpenAssistant, assistantPanelOpen, operatorAccessError = false, hasEligibleTimesheets = false, onPreloadHref }) => {
  const { t } = useTranslation();
  const location = useLocation();
  const [financeHovered, setFinanceHovered] = useState(false);
  const [financeFocused, setFinanceFocused] = useState(false);
  const financeCountEnabled = location.pathname.startsWith('/finance') || financeHovered || financeFocused;
  const inDrawer = useContext(RailDrawerContext);
  const { effectiveRole, realRole } = useEffectiveRole();
  const role = toUserRole(effectiveRole);
  const realRoleValue = toUserRole(realRole);
  const may = usePermission();
  const canViewStatements = may('view', 'financialStatements');

  // Must call hooks unconditionally BEFORE early returns (rules-of-hooks).
  // ops-admin-surface S6: resolve per-org entitlements ONCE. `data` is undefined while loading;
  // each gated item then falls back to its FEATURE_ENV_DEFAULT (the rail resolves gracefully on
  // first paint — an always-on module is never hidden by a loading state).
  const { data: orgFeatures } = useOrgFeatures();
  const featureEnabled = (key: OrgFeatureKey): boolean =>
    orgFeatures?.[key] ?? FEATURE_ENV_DEFAULT[key];
  // The two deployment-gated keys resolve through useFeature so their ENV KILL SWITCH stays an
  // additional AND over the entitlement (S3 constraint): an Operator cannot re-enable a capability
  // the deployment turned off, and flipping the env var still hides the surface for every org.
  const userViewsEnabled = useFeature('user_views');
  // Saved views are below the main navigation. Read them when that part of the rail is shown,
  // or immediately on a saved-view route where its label is needed for wayfinding.
  const afterFirstData = useAfterFirstData();
  const [viewsVisible, setViewsVisible] = useState(() => typeof IntersectionObserver === 'undefined');
  const viewsAnchorRef = useRef<HTMLDivElement>(null);
  const { data: userViews } = useUserViews(userViewsEnabled && afterFirstData && (viewsVisible || location.pathname.startsWith('/views')));
  const agentAssistantEnabled = useFeature('agent_assistant');
  const leaveEnabled = useLeaveEnabled(afterFirstData);
  const safetyEnabled = useSafetyMenuOn(afterFirstData);
  // #3275: clearance joins the rail only where the organisation switched its checklist on.
  const clearanceEnabled = useClearanceMenuOn(afterFirstData);
  const terms = useTerms();
  // The person's function (HR, safety, stock…) orders the menu by what they do daily; absent for a legacy account.
  const authCtx = useContext(AuthContext);
  const functionKey = BUILT_IN_ROLES.find((r) => r.key === authCtx?.currentUser?.built_in_role)?.functionKey ?? null;

  // AC-ADMIA-002: a REAL server-confirmed platform Operator (any base role) can reach
  // /administration by URL, so the rail's Administration footer must be discoverable for them.
  // Sourced from the settled `useIsOperator()` projection — never the effective/preview role — so
  // a plain Engineer stays hidden while a genuine Operator gains the entry. Fail-closed (false).
  const isOperator = useIsOperator();
  // The people-documents capability reaches the People register (the person list and their documents) from an officer level too.
  const holdsPersonDocuments = roleHasCapability(useBuiltInRoleKey(), 'people_documents_view');
  const mayOrderPurchases = useMayOrderPurchases(afterFirstData);
  const railId = useId().replaceAll(':', '');
  const [collapsedGroups, setCollapsedGroups] = useState(readCollapsedGroups);
  const scrollRegionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (viewsVisible || !userViewsEnabled || !role || typeof IntersectionObserver === 'undefined') return undefined;
    const target = viewsAnchorRef.current;
    if (!target) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setViewsVisible(true); observer.disconnect(); }
    }, { root: scrollRegionRef.current, rootMargin: '0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [viewsVisible, userViewsEnabled, role]);
  const [hasScrollCue, setHasScrollCue] = useState(false);
  const listExists = Boolean(role);
  useEffect(() => {
    const region = scrollRegionRef.current;
    if (!region || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        const whole = entry.intersectionRatio >= 0.99;
        element.style.opacity = whole ? '' : '0';
        element.style.pointerEvents = whole ? '' : 'none';
        // Clipping blocks pointer hits only: Tab must still reach and reveal this destination.
      }
    }, { root: region, threshold: [0, 0.99, 1] });
    const observeLinks = (root: ParentNode) => root.querySelectorAll('a, button').forEach(element => observer.observe(element));
    observeLinks(region);
    // Only maintain intersection targets when entitlement/view links arrive or leave.
    // Badge text and aria-current changes must never schedule active-link geometry work.
    const mutations = new MutationObserver(entries => {
      for (const entry of entries) for (const node of entry.removedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches('a, button')) observer.unobserve(node);
        node.querySelectorAll('a, button').forEach(element => observer.unobserve(element));
      }
      for (const entry of entries) for (const node of entry.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches('a, button')) observer.observe(node);
        observeLinks(node);
      }
    });
    mutations.observe(region, { childList: true, subtree: true });
    return () => { observer.disconnect(); mutations.disconnect(); };
  }, [listExists]);

  const railFeatureShape = JSON.stringify(orgFeatures);
  useLayoutEffect(() => {
    const region = scrollRegionRef.current;
    if (!region) return;
    const reveal = () => {
      // Late entitlement reads re-run this effect: never pull the scroll away from a destination the keyboard is on.
      const focused = document.activeElement;
      const active = focused instanceof HTMLElement && focused !== region && region.contains(focused)
        ? focused
        : region.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!active) return;
      // #3392: a link already inside the rail needs no scroll. An element with no layout box
      // (unmounted/display: none, or a test DOM without layout) has no geometry to compare, so
      // fall through to the reveal rather than treating the empty rect as "already visible".
      const link = active.getBoundingClientRect();
      const box = region.getBoundingClientRect();
      if ((link.width > 0 || link.height > 0) && link.top >= box.top && link.bottom <= box.bottom) return;
      active.scrollIntoView?.({ block: 'nearest' });
    };
    // After paint, so the scroll (which forces layout) never sits between navigation and the
    // page's first reads.
    const frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
  }, [location.pathname, location.search, role, userViews?.length, safetyEnabled, leaveEnabled, clearanceEnabled, railFeatureShape, collapsedGroups, railActiveOverride, mayOrderPurchases, canViewStatements, hasEligibleTimesheets, functionKey]);
  useLayoutEffect(() => {
    const region = scrollRegionRef.current;
    if (!region) return;
    const updateCue = () => setHasScrollCue(region.scrollHeight > region.clientHeight + 1);
    updateCue();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateCue);
    observer.observe(region);
    return () => observer.disconnect();
  }, [role, userViews?.length, collapsedGroups, orgFeatures]);
  useEffect(() => {
    const onChange = () => setCollapsedGroups(readCollapsedGroups());
    const onStorage = (event: StorageEvent) => {
      if (event.key === NAV_GROUPS_STORAGE_KEY) onChange();
    };
    window.addEventListener(NAV_GROUPS_CHANGED_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(NAV_GROUPS_CHANGED_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  if (!role) return null;

  const items = visibleNavItems({ role, realRole: realRoleValue, featureEnabled, canViewStatements, userViewsEnabled, hasEligibleTimesheets, leaveEnabled, clearanceEnabled, safetyEnabled, mayOrderPurchases, may });
  const currentGroup = items.find((item) =>
    item.group && (pathInItem(location.pathname, item.to) || railParentForPath(location.pathname) === item.to),
  )?.group;
  const toggleGroup = (group: NavigationGroup) => {
    if (group === currentGroup) return;
    const next = new Set(collapsedGroups);
    if (next.has(group)) next.delete(group);
    else next.add(group);
    setCollapsedGroups(next);
    saveCollapsedGroups(next);
  };
  // My Views group + the Assistant toggle follow BOTH the entitlement and their deployment kill
  // switch (resolved inside useFeature), not the env flag alone.
  const myViewsItems = (userViews ?? []).slice(0, MAX_NAV_VIEWS);

  // Display labels for the nav, keyed by the SAME route/group values `ALL_ITEMS` already carries.
  // Written as literal `t(key, default)` calls rather than a field on `ALL_ITEMS` for one reason:
  // `i18next-parser` extracts literal keys only, so a `t(item.labelKey, item.text)` call site would
  // be invisible to the en-side completeness gate (FR-L10N-042a) and the key would read as orphaned.
  // `ALL_ITEMS` stays untouched data; its `text` remains the English source and the fallback for a
  // route added here without a label.
  const staticNavLabels: Record<string, string> = {
    // Literal translation calls keep catalogue extraction complete. Module metadata supplies
    // each shared key; these localized values are the parser-visible fallbacks for that key.
    '/': t('shell.nav.dashboard', 'Dashboard'),
    '/projects': t('shell.nav.projects', 'Projects'),
    '/sales': t('shell.nav.sales', 'Sales Pipeline'),
    '/procurement': t('shell.nav.procurement', 'Procurement'),
    '/stock': t('shell.nav.stock', 'Stock'),
    '/timesheets': t('shell.nav.timesheets', 'Timesheets'),
    '/expenses': t('shell.nav.expenses', 'Expenses'),
    '/imprest': t('imprest:nav.siteCash', 'Site cash'),
    '/material-requests': t('materialRequests:nav.materialRequests', 'Material requests'),
    '/equipment': t('equipment:nav.equipment', 'Equipment'),
    '/equipment/assets': t('equipment:nav.assets', 'Equipment assets'),
    '/work-orders': terms.clientWorkOrder,
    '/safety': t('safety:summary.title', 'Safety summary'),
    '/finance/billing-board': t('finance:billingBoard.title', 'Billing board'),
    '/finance/billing-plan': t('finance:billingPlan.title', 'Billing plan'),
    '/site-reports': t('siteReport:nav', 'Site reports'),
    '/people': t('administration:people.navLabel', 'People'),
    '/crews': t('crews:nav.crews', 'Crews'),
    '/leave': t('crews:leave.title', 'Leave'),
    '/clearance': t('administration:clearance.navLabel', 'Clearance'),
    '/expiring-documents': t('equipment:nav.expiring', 'Expiring documents'),
    '/finance': t('financeHub:nav.finance', 'Finance'),
    '/finance/receivables': t('financeHub:hub.receivables', 'Receivables'),
    '/finance/payables': t('financeHub:hub.payables', 'Payables'),
    '/finance/reports': t('financeHub:hub.reports', 'Reports'),
    '/finance/statements': t('financeHub:hub.statements', 'Statements'),
    '/journals': t('journals:nav.journals', 'Journals'),
    '/approvals': t('shell.nav.approvals', 'Approvals'),
    '/companies': t('shell.nav.companies', 'Companies'),
    // No rail item any more (FIN-S9), but the breadcrumb and command palette share this key.
    '/companies?type=Vendor': t('shell.nav.vendors', 'Suppliers'),
    '/contacts': t('shell.nav.contacts', 'Contacts'),
    '/incidents': t('shell.nav.incidents', 'Incidents'),
    '/meetings': t('shell.nav.meetings', 'Meetings'),
    '/calendar': t('shell.nav.calendar', 'Calendar'),
    '/my-tasks': t('shell.nav.myTasks', 'My Tasks'),
    '/views': t('shell.rail.myViews', 'My Views'),
    '/sales-invoices': t('shell.nav.salesInvoices', 'Sales Invoices'),
    '/incoming-payments': t('shell.nav.incomingPayments', 'Incoming Payments'),
    '/revenue-by-project': t('shell.nav.revenueByProject', 'Revenue by Project'),
    '/financial-statements': t('shell.nav.financialStatements', 'Financial statements'),
    '/reports': t('shell.nav.managementPack', 'Reports'),
  };
  const navLabels: Record<string, string> = Object.fromEntries(
    items.map((item) => {
      const route = MODULES.find((module) => module.path === item.to);
      return [
        item.to,
        route?.labelKey
          ? t(route.labelKey, staticNavLabels[item.to] ?? route.label)
          : staticNavLabels[item.to] ?? item.text,
      ];
    }),
  );
  const groupLabels: Record<NavigationGroup, string> = {
    'My work': t('shell.rail.group.workforce', 'My work'),
    Delivery: t('shell.rail.group.delivery', 'Delivery'),
    Sales: t('shell.rail.group.crm', 'Sales'),
    Finance: t('shell.rail.group.finance', 'Finance'),
    HR: t('administration:people.navGroup', 'HR'),
  };
  const renderLabel = (item: NavItem) => {
    const label = navLabels[item.to] ?? item.text;
    if (item.to === '/approvals') {
      return (
        <>
          <span>{label}</span>
          <ApprovalsNavCount />
        </>
      );
    }
    if (item.to === '/finance') return <><span>{label}</span><FinanceOverdueCount enabled={financeCountEnabled} /></>;
    return <span>{label}</span>;
  };

  const renderItem = (item: NavItem) => {
    // For the two stage-aware items, when an override is set, drive active from
    // the override instead of NavLink's built-in URL-prefix matching.
    const isStageAware = railActiveOverride != null && STAGE_AWARE_PATHS.has(item.to);
    const isCompanyDirectoryLink = item.to === '/companies';
    const isEquipmentLink = item.to === '/equipment';
    const onFinanceHover = item.to === '/finance' ? () => setFinanceHovered(true) : undefined;
    const onFinanceLeave = item.to === '/finance' ? () => setFinanceHovered(false) : undefined;
    const onFinanceFocus = item.to === '/finance' ? () => setFinanceFocused(true) : undefined;
    const onFinanceBlur = item.to === '/finance' ? () => setFinanceFocused(false) : undefined;

    if (isCompanyDirectoryLink || isEquipmentLink) {
      // A company record lives under Companies, so its page keeps Companies lit like its breadcrumb.
      // Assets is its own rail item under /equipment/assets (#3269): Equipment is current everywhere else under /equipment.
      const active = isEquipmentLink
        ? pathInItem(location.pathname, '/equipment') && !pathInItem(location.pathname, '/equipment/assets')
        : pathInItem(location.pathname, '/companies');
      return (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
          className={cn(
            NAV_LINK_BASE,
            active ? 'bg-nav-selected-surface font-semibold text-nav-active-text' : 'text-foreground hover:bg-surface-hover',
          )}
        >
          <Icon name={item.icon} />
          {renderLabel(item)}
        </Link>
      );
    }

    if (isStageAware) {
      const overrideActive =
        (item.to === '/projects' && railActiveOverride === 'projects') ||
        (item.to === '/sales' && railActiveOverride === 'salesPipeline');
      return (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          aria-current={overrideActive ? 'page' : undefined}
          className={cn(
            NAV_LINK_BASE,
            overrideActive
              ? 'bg-nav-selected-surface font-semibold text-nav-active-text'
              : 'text-foreground hover:bg-surface-hover',
          )}
        >
          <Icon name={item.icon} />
          {renderLabel(item)}
        </Link>
      );
    }

    // Child routes outside the parent's URL (e.g. /erp-purchases under Procurement)
    // use the parent decision for both the selected treatment and its accessible state.
    if (railParentForPath(location.pathname) === item.to) {
      return (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          onMouseEnter={onFinanceHover}
          onMouseLeave={onFinanceLeave}
          onFocus={onFinanceFocus}
          onBlur={onFinanceBlur}
          aria-current="page"
          className={cn(NAV_LINK_BASE, 'bg-nav-selected-surface font-semibold text-nav-active-text')}
        >
          <Icon name={item.icon} />
          {renderLabel(item)}
        </Link>
      );
    }

    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === '/' || item.to.includes('?') || item.to.startsWith('/finance')}
        onClick={onNavigate}
        onMouseEnter={onFinanceHover}
        onMouseLeave={onFinanceLeave}
        onFocus={onFinanceFocus}
        onBlur={onFinanceBlur}
        className={({ isActive }: { isActive: boolean }) => {
          // A child page outside the module's URL (e.g. /erp-purchases under Procurement) lights its parent.
          const active = isActive || railParentForPath(location.pathname) === item.to;
          return cn(
            NAV_LINK_BASE,
            active
              ? 'bg-nav-selected-surface font-semibold text-nav-active-text'
              : 'text-foreground hover:bg-surface-hover',
          );
        }}
      >
        <Icon name={item.icon} />
        {renderLabel(item)}
      </NavLink>
    );
  };

  // #1834: hovering, focusing or pressing a rail link starts the destination's
  // route chunk downloading BEFORE the click, so navigation pays only for the
  // data. Container-level (focus via capture) covers every link variant —
  // NavLink, Link, views, administration — without touching each one.
  const preloadFromEvent = (event: React.PointerEvent<HTMLElement> | React.FocusEvent<HTMLElement>) => {
    const href = (event.target as HTMLElement).closest('a')?.getAttribute('href');
    if (href) onPreloadHref?.(href);
  };

  return (
    <aside
      className="flex min-h-0 flex-col border-r border-border bg-[hsl(var(--surface-panel))]"
      style={{ gridArea: 'rail' }}
    >
      <div
        className="flex flex-shrink-0 items-center gap-2.5 border-b border-border px-4"
        style={{ height: 'var(--header-h)' }}
      >
        <span
          className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-primary text-sm font-bold text-primary-foreground"
          aria-hidden
        >
          P
        </span>
        <span className="text-group font-bold tracking-[-0.01em]">PMO Portal{/* i18n-exempt: PMO brand name stays verbatim */}</span>
        {inDrawer && onNavigate && (
          <button
            type="button"
            aria-label={t('shell.drawer.close', 'Close navigation menu')}
            onClick={onNavigate}
            className="touch-target ml-auto grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground [&_svg]:size-[17px]"
          >
            <Icon name="x" />
          </button>
        )}
      </div>

      <nav
        aria-label={t('shell.rail.primaryNavigation', 'Primary navigation')}
        className="flex min-h-0 flex-1 flex-col"
        onPointerOver={preloadFromEvent}
        onPointerDown={preloadFromEvent}
        onFocusCapture={preloadFromEvent}
      >
        {items.filter((item) => item.to === '/approvals').map((item) => (
          <div key={item.to} data-rail-pinned-approvals className={cn('shrink-0 border-b border-border p-2.5', inDrawer && 'pt-4')}>
            {renderItem(item)}
          </div>
        ))}
        <div className="relative min-h-0 flex-1">
          <div ref={scrollRegionRef} data-rail-scroll-region onFocusCapture={event => event.target.scrollIntoView?.({ block: "nearest" })} className={cn('min-h-0 h-full overflow-y-auto p-2.5', inDrawer && 'pt-4')}>
            {items.filter((item) => item.to === '/').map(renderItem)}
            {/* #3275: the people register is a real HR destination now (People in the HR group), not a
                shortcut pinned above the groups. */}
            {groupOrderForRole(role, functionKey).map((group) => {
              const groupItems = items.filter((i) => i.group === group)
                .sort((a, b) => functionItemRank(functionKey, a.to) - functionItemRank(functionKey, b.to));
              if (groupItems.length === 0) return null;
              const expanded = group === currentGroup || !collapsedGroups.has(group);
              const groupId = `${railId}-group-${group.toLowerCase().replaceAll(' ', '-')}`;
              return (
                <div key={group} role="group" aria-label={groupLabels[group]}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-disabled={group === currentGroup || undefined}
                    aria-controls={groupId}
                    onClick={() => toggleGroup(group)}
                    className={cn(
                      'touch-target sticky top-0 z-10 flex min-h-11 w-full items-center gap-2 rounded-md bg-card px-2.5 text-left text-control font-normal text-muted-foreground hover:bg-surface-hover',
                      'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-disabled:hover:bg-transparent',
                    )}
                  >
                    <Icon name="chev" className={cn('transition-transform', expanded && 'rotate-90')} />
                    <span>{groupLabels[group]}</span>
                  </button>
                  <div id={groupId} hidden={!expanded}>
                    {groupItems.map(renderItem)}
                  </div>
                </div>
              );
            })}
            <div ref={viewsAnchorRef} data-rail-user-views>
            {items.filter((item) => item.to === '/views').map((item) => (
              <React.Fragment key={item.to}>
                {renderItem(item)}
                {myViewsItems.length > 0 && (
                  <div role="group" className="mb-2 border-l border-border pl-8" aria-label={t('shell.rail.myViews', 'My Views')}>
                    {myViewsItems.map((view) => (
                      <NavLink
                        key={view.id}
                        to={`/views/${view.id}`}
                        onClick={onNavigate}
                        className={({ isActive }: { isActive: boolean }) =>
                          cn(
                            'touch-target flex min-h-11 w-full items-center rounded-md px-2 text-control',
                            isActive ? 'bg-nav-selected-surface font-semibold text-nav-active-text' : 'text-foreground hover:bg-surface-hover',
                          )
                        }
                      >
                        <span className="break-words">{view.name}</span>
                      </NavLink>
                    ))}
                  </div>
                )}
              </React.Fragment>
            ))}
            </div>
          </div>
          {hasScrollCue && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-border" />
          )}
        </div>
      </nav>

      {/* FR-AP-005 / AC-AP-004: "Assistant" toggle — flag-gated, visible to ALL roles.
          Not a NavLink (routes nowhere) — a <button> with aria-pressed (toggle
          semantics). Placed above the Administration footer. */}
      {agentAssistantEnabled && (
        <div className="flex-shrink-0 border-t border-border p-2.5">
          <button
            type="button"
            aria-pressed={assistantPanelOpen ?? false}
            onClick={() => {
              onOpenAssistant?.();
              onNavigate?.();
            }}
            className={cn(NAV_LINK_BASE, 'w-full text-foreground hover:bg-surface-hover aria-pressed:bg-nav-selected-surface aria-pressed:text-nav-active-text')}
          >
            <Icon name="message" />
            <span>{t('shell.rail.assistant', 'Assistant')}</span>
          </button>
        </div>
      )}

      {(role === UserRole.Executive || role === UserRole.Finance || role === UserRole.Admin || role === UserRole.ProjectManager || holdsPersonDocuments || isOperator) && (
        <div className="flex-shrink-0 border-t border-border p-2.5">
          <NavLink
            to={role === UserRole.Finance ? '/administration/exchange-rates' : role === UserRole.ProjectManager || (holdsPersonDocuments && role === UserRole.Engineer) ? '/administration/people' : '/administration'}
            onClick={onNavigate}
            className={({ isActive }: { isActive: boolean }) =>
              cn(
                NAV_LINK_BASE,
                (isActive || location.pathname.startsWith('/master-data/'))
                  ? 'bg-nav-selected-surface font-semibold text-nav-active-text'
                  : 'text-foreground hover:bg-surface-hover',
              )
            }
          >
            <Icon name="admin" />
            <span>{t('shell.nav.administration', 'Administration')}</span>
          </NavLink>
        </div>
      )}
      {operatorAccessError && role !== UserRole.Executive && role !== UserRole.Admin && !isOperator && (
        <div className="flex-shrink-0 border-t border-border p-2.5">
          <NavLink
            to="/administration/users"
            onClick={onNavigate}
            className="touch-target flex min-h-11 items-center gap-3 rounded-md px-2.5 text-control text-foreground hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-5"
          >
            <Icon name="admin" aria-hidden="true" />
            <span>{t('admin.access.checkEntry', 'Check Administration access')}</span>
          </NavLink>
        </div>
      )}

      {/* Build version — a quiet sidebar footer. Moved here from a fixed bottom-left
          corner overlay that collided with this very nav; in normal flow it sits cleanly
          at the sidebar foot. Always visible, incl. prod (ADR-0042 §4). */}
      <div className="flex-shrink-0 border-t border-border px-4 py-2">
        <AppVersion />
      </div>
    </aside>
  );
};

export default Rail;

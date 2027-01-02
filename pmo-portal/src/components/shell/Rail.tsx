import { RailDrawerContext } from './railDrawerContext';
import { useAfterFirstData } from './afterFirstDataContext';
import React, { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useIsOperator } from '@/src/auth/useIsOperator';
import { UserRole } from '@/types';
import { cn } from '@/src/lib/ui/cn';
import { Icon } from '@/src/components/blocks/Icon';
import { useLeaveEnabled } from '@/src/hooks/useLeaveEnabled';
import { useClearanceMenuOn, useMenuSwitchOn } from '@/src/hooks/useClearanceMenuOn';
import { useSafetyMenuOn } from '@/src/hooks/useSafetyMenuOn';
import { useTerms } from '@/src/lib/i18n/terms';
import { useBuiltInRoleKey, usePermission } from '@/src/auth/usePermission';
import { useMenuPermission } from '@/src/auth/viewAsJobRoles';
import { roleHasCapability } from '@/src/auth/builtInRoles';
import { useMayOrderPurchases } from '@/src/hooks/useOrderJobRoles';
import { useOverdueInvoiceCount } from '@/src/hooks/useOverdueInvoiceCount';
import { useApprovalsEntryOffered } from '@/src/hooks/useWaitingForYou';
import { AuthContext } from '@/src/auth/AuthContext';
import { useFeature } from '@/src/auth/useFeature';
import { AppVersion } from '@/src/components/AppVersion';
import { ApprovalsNavCount } from './ApprovalsNavCount';
import { DeferredAccountMenu } from './DeferredAccountMenu';
import {
  FEATURE_ENV_DEFAULT,
  type OrgFeatureKey,
} from '@/src/lib/features';
import { useOrgFeatures } from '@/src/hooks/useOrgFeatures';
import { useUserViews } from '@/src/hooks/useUserViews';
import { MODULES, railParentForPath } from './routeMatch';
import { functionItemRank, groupOrderForRole, type NavigationGroup } from './navigationOrder';
import { BUILT_IN_ROLES } from '@/src/auth/builtInRoles';
import { ALL_ITEMS, visibleNavItems, type NavItem, type NavVisibility } from './navVisibility';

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

// The rail's callers import these from here; the definitions sit in the leaf so the phone bar skips the rail.
// eslint-disable-next-line react-refresh/only-export-components -- re-export of the shared destination data
export { ALL_ITEMS, visibleNavItems, type NavItem, type NavVisibility };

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
  'touch-target flex h-8 w-full items-center gap-2 rounded-lg px-2 text-control font-normal [&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-muted-foreground';
/** The current item: a neutral grey pill, never the brand colour (DESIGN.md, Sidebar). */
const NAV_ACTIVE = 'bg-accent text-foreground';
const NAV_IDLE = 'text-foreground hover:bg-surface-hover';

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
    // Storage is blocked or full: the event below still carries the choice to every mounted rail.
  }
  window.dispatchEvent(new CustomEvent(NAV_GROUPS_CHANGED_EVENT, { detail: groups }));
}

/** The group the person last landed in, kept for this browser tab: the drawer mounts a new rail each time it opens. */
const LANDED_GROUP_STORAGE_KEY = 'shell.navigation.landedGroup';

/** Records the landing and says whether it is a new one. */
function landedInNewGroup(group: NavigationGroup | undefined): boolean {
  try {
    if (window.sessionStorage.getItem(LANDED_GROUP_STORAGE_KEY) === (group ?? '')) return false;
    window.sessionStorage.setItem(LANDED_GROUP_STORAGE_KEY, group ?? '');
  } catch {
    // Storage is blocked: each mounted rail opens the current group once.
  }
  return true;
}

/** Height the "More below" button can cover at the foot of the list (44px on touch screens). The list's `scroll-pb-11` is the same length. */
const MORE_BELOW_CLEARANCE = 44;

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
        , {t('shell.nav.overdueCount', '{{count}} overdue invoices', { count })}
      </span>
    </span>
  );
};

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
  return auth && !ALL_ITEMS.some((item) => item.to === '/approvals' && item.roles.includes(effectiveRole as UserRole)) ? <RailWithDecisionStanding {...props} /> : <RailContent {...props} />;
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
  const financeCountEnabled = useAfterFirstData() && (location.pathname.startsWith('/finance') || financeHovered || financeFocused);
  const inDrawer = useContext(RailDrawerContext);
  const { effectiveRole, realRole, effectiveJobRole } = useEffectiveRole();
  const role = toUserRole(effectiveRole);
  const realRoleValue = toUserRole(realRole);
  const may = usePermission();
  const mayMenu = useMenuPermission();
  const canViewStatements = mayMenu('view', 'financialStatements');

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
  const paymentRequestsEnabled = useMenuSwitchOn('paymentRequests', afterFirstData);
  const terms = useTerms();
  // The person's function (HR, safety, stock…) orders the menu by what they do daily; absent for a legacy account.
  const authCtx = useContext(AuthContext);
  // #2794: a viewed job role orders the menu as it does for the person who holds it.
  const functionKey = BUILT_IN_ROLES.find((r) => r.key === (effectiveJobRole ?? authCtx?.currentUser?.built_in_role))?.functionKey ?? null;

  // AC-ADMIA-002: a REAL server-confirmed platform Operator (any base role) can reach
  // /administration by URL, so the rail's Administration footer must be discoverable for them.
  // Sourced from the settled `useIsOperator()` projection — never the effective/preview role — so
  // a plain Engineer stays hidden while a genuine Operator gains the entry. Fail-closed (false).
  const isOperator = useIsOperator();
  // The people-documents capability reaches the People register (the person list and their documents) from an officer level too.
  const ownRoleKey = useBuiltInRoleKey();
  const holdsPersonDocuments = roleHasCapability(effectiveJobRole ?? ownRoleKey, 'people_documents_view');
  // A Project Administrator manages scheduled reports and no other Administration section.
  const managesReportsOnly = role === UserRole.Engineer && may('manage', 'scheduledReport', { record: { viewOnly: realRole !== effectiveRole } });
  const mayOrderPurchases = useMayOrderPurchases(afterFirstData);
  const railId = useId().replaceAll(':', '');
  const [collapsedGroups, setCollapsedGroups] = useState(readCollapsedGroups);
  const scrollRegionRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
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
  // True while the list continues below the visible part: the "More below" button shows only then.
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const listExists = Boolean(role);
  // The drawer opens before this module has arrived (#3534). On arrival the first destination takes focus,
  // unless the person has already moved it: the drawer's own mark says focus is still where the shell put it.
  useEffect(() => {
    const dialog = inDrawer ? scrollRegionRef.current?.closest<HTMLElement>('[role="dialog"]') : null;
    if (!dialog) return;
    const active = document.activeElement;
    if (dialog.dataset.autoFocus !== 'pending' && active !== dialog && active !== document.body) return;
    scrollRegionRef.current?.closest('nav')?.querySelector<HTMLElement>('a[href]:not([aria-disabled="true"])')?.focus();
  }, [inDrawer, listExists]);
  useEffect(() => {
    const onChange = (event: Event) => setCollapsedGroups((event as CustomEvent<Set<NavigationGroup>>).detail);
    const onStorage = (event: StorageEvent) => {
      if (event.key === NAV_GROUPS_STORAGE_KEY) setCollapsedGroups(readCollapsedGroups());
    };
    window.addEventListener(NAV_GROUPS_CHANGED_EVENT, onChange);
    // Another rail can open the landing group before this one listens: take the saved choice once on mount.
    setCollapsedGroups((shown) => {
      const saved = readCollapsedGroups();
      return saved.size === shown.size && [...saved].every((group) => shown.has(group)) ? shown : saved;
    });
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(NAV_GROUPS_CHANGED_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const items = role ? visibleNavItems({ role, realRole: realRoleValue, featureEnabled, canViewStatements, userViewsEnabled, hasEligibleTimesheets, leaveEnabled, clearanceEnabled, safetyEnabled, paymentRequestsEnabled, mayOrderPurchases, may: mayMenu }) : [];
  // An item can arrive after its entitlement read, so a page's group falls back to the full list: a late item is not a new landing.
  const holdsPage = (item: NavItem) =>
    item.group && (pathInItem(location.pathname, item.to) || railParentForPath(location.pathname) === item.to);
  const currentGroup = (items.find(holdsPage) ?? ALL_ITEMS.find(holdsPage))?.group;
  // Landing on a page inside a closed group opens that group once. After that every heading toggles,
  // the current page's group included, so the arrow always does what it shows.
  useLayoutEffect(() => {
    if (!landedInNewGroup(currentGroup) || !currentGroup) return;
    const stored = readCollapsedGroups();
    if (!stored.delete(currentGroup)) return;
    setCollapsedGroups(stored);
    saveCollapsedGroups(stored);
  }, [currentGroup]);
  const itemKey = JSON.stringify([items.map((item) => item.to), (userViews ?? []).slice(0, MAX_NAV_VIEWS).map((view) => view.id), functionKey, isOperator, holdsPersonDocuments]);
  // Where the menu stood after the last landing. A person who has scrolled since then keeps their place.
  const landingRef = useRef<{ page: string; scrollTop: number } | null>(null);
  useLayoutEffect(() => {
    const region = scrollRegionRef.current;
    if (!region) return;
    const page = `${location.pathname}${location.search}|${railActiveOverride ?? ''}`;
    const reveal = () => {
      const landing = landingRef.current;
      if (landing?.page === page && Math.abs(region.scrollTop - landing.scrollTop) > 1) return;
      showCurrent();
      landingRef.current = { page, scrollTop: region.scrollTop };
    };
    const showCurrent = () => {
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
      if ((link.width > 0 || link.height > 0) && link.top >= box.top && link.bottom <= box.bottom - MORE_BELOW_CLEARANCE) return;
      active.scrollIntoView?.({ block: 'nearest' });
    };
    // After paint, so the scroll (which forces layout) never sits between navigation and the
    // page's first reads.
    const frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
  }, [location.pathname, location.search, itemKey, railActiveOverride]);
  useLayoutEffect(() => {
    const region = scrollRegionRef.current;
    if (!region) return;
    const updateCue = () => {
      const more = region.scrollHeight - region.scrollTop - region.clientHeight > 1;
      // The button disappears at the end of the list: keyboard focus moves to the last destination, not to the page.
      if (!more && moreRef.current && document.activeElement === moreRef.current) {
        const links = [...region.querySelectorAll<HTMLElement>('a[href]')].filter((link) => !link.closest('[hidden]'));
        links[links.length - 1]?.focus({ preventScroll: true });
      }
      setHasMoreBelow(more);
    };
    region.addEventListener('scroll', updateCue, { passive: true });
    if (typeof ResizeObserver === 'undefined') {
      updateCue();
      return () => region.removeEventListener('scroll', updateCue);
    }
    // The observer reports once when it starts, after the browser's own layout: measuring here would force a second one.
    // It watches the list's box and its content, so opening or closing a group measures again.
    const observer = new ResizeObserver(updateCue);
    observer.observe(region);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => { observer.disconnect(); region.removeEventListener('scroll', updateCue); };
  }, [itemKey]);
  if (!role) return null;

  const toggleGroup = (group: NavigationGroup) => {
    const next = new Set(collapsedGroups);
    if (next.has(group)) next.delete(group);
    else next.add(group);
    setCollapsedGroups(next);
    saveCollapsedGroups(next);
  };
  const scrollDown = () => {
    const region = scrollRegionRef.current;
    if (!region) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    region.scrollBy?.({ top: Math.max(region.clientHeight - 64, 32), behavior: reduced ? 'auto' : 'smooth' });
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
    '/payment-requests': t('shell.nav.paymentRequests', 'Payment requests'),
    '/imprest': t('shell.nav.siteCash', 'Site cash'),
    '/material-requests': t('shell.nav.materialRequests', 'Material requests'),
    '/equipment': t('shell.nav.equipment', 'Equipment'),
    '/equipment/assets': t('shell.nav.equipmentAssets', 'Assets'),
    '/work-orders': terms.clientWorkOrder,
    '/safety': t('shell.nav.safety', 'Safety summary'),
    '/finance/billing-board': t('shell.nav.billingBoard', 'Billing board'),
    '/finance/billing-plan': t('shell.nav.billingPlan', 'Billing plan'),
    '/site-reports': t('shell.nav.siteReports', 'Site reports'),
    '/daily-sales': t('shell.nav.dailySales', 'Daily sales'),
    '/daily-profit': t('shell.nav.dailyProfit', 'Daily profit'),
    '/people': t('shell.nav.people', 'People'),
    '/crews': t('shell.nav.crews', 'Crews'),
    '/leave': t('shell.nav.leave', 'Leave'),
    '/clearance': t('shell.nav.clearance', 'Clearance'),
    '/expiring-documents': t('shell.nav.expiringDocuments', 'Expiring documents'),
    '/finance': t('shell.nav.finance', 'Finance'),
    '/finance/receivables': t('shell.nav.receivables', 'Receivables'),
    '/finance/payables': t('shell.nav.payables', 'Payables'),
    '/finance/payment-lists': t('shell.nav.paymentLists', 'Payment lists'),
    '/finance/reports': t('shell.nav.financeReports', 'Reports'),
    '/finance/statements': t('shell.nav.statements', 'Statements'),
    '/journals': t('shell.nav.journals', 'Journals'),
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
    HR: t('shell.rail.group.hr', 'HR'),
  };
  const administrationPath = role === UserRole.Finance ? '/administration/exchange-rates' : role === UserRole.ProjectManager || (holdsPersonDocuments && role === UserRole.Engineer) ? '/administration/people' : managesReportsOnly && !isOperator ? '/administration/scheduled-reports' : '/administration';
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
    const routeOwner = railParentForPath(location.pathname);
    const onFinanceHover = item.to === '/finance' ? () => setFinanceHovered(true) : undefined;
    const onFinanceLeave = item.to === '/finance' ? () => setFinanceHovered(false) : undefined;
    const onFinanceFocus = item.to === '/finance' ? () => setFinanceFocused(true) : undefined;
    const onFinanceBlur = item.to === '/finance' ? () => setFinanceFocused(false) : undefined;

    if (isCompanyDirectoryLink || isEquipmentLink) {
      // A company record lives under Companies, so its page keeps Companies lit like its breadcrumb.
      // Assets is its own rail item under /equipment/assets (#3269): Equipment is current everywhere else under /equipment.
      const active = isEquipmentLink
        ? routeOwner ? routeOwner === item.to : pathInItem(location.pathname, '/equipment') && !pathInItem(location.pathname, '/equipment/assets')
        : pathInItem(location.pathname, '/companies');
      return (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
          className={cn(
            NAV_LINK_BASE,
            active ? NAV_ACTIVE : NAV_IDLE,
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
              ? NAV_ACTIVE
              : NAV_IDLE,
          )}
        >
          <Icon name={item.icon} />
          {renderLabel(item)}
        </Link>
      );
    }

    // Child routes outside the parent's URL (e.g. /erp-purchases under Procurement)
    // use the parent decision for both the selected treatment and its accessible state.
    if (routeOwner) {
      const active = routeOwner === item.to;
      return (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          onMouseEnter={onFinanceHover}
          onMouseLeave={onFinanceLeave}
          onFocus={onFinanceFocus}
          onBlur={onFinanceBlur}
          aria-current={active ? 'page' : undefined}
          className={cn(NAV_LINK_BASE, active ? NAV_ACTIVE : NAV_IDLE)}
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
              ? NAV_ACTIVE
              : NAV_IDLE,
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
      className={cn(
        'flex min-h-0 flex-col bg-[hsl(var(--surface-panel))]',
        // A panel on the canvas on the desktop; inside the phone drawer it is the drawer's own surface.
        !inDrawer && 'overflow-hidden rounded-[var(--shell-radius)] border border-border',
      )}
      style={{ gridArea: 'rail' }}
    >
      <div
        className="flex flex-shrink-0 items-center gap-2.5 px-4"
        style={{ height: 'var(--header-h)' }}
      >
        <span
          className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-primary text-sm font-bold text-primary-foreground"
          aria-hidden
        >
          P
        </span>
        <span translate="no" className="text-group font-bold tracking-[-0.01em]">PMO Portal{/* i18n-exempt: PMO brand name stays verbatim */}</span>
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
          <div key={item.to} data-rail-pinned-approvals className={cn('shrink-0 px-2 pt-1', inDrawer && 'pt-2')}>
            {renderItem(item)}
          </div>
        ))}
        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollRegionRef}
            data-rail-scroll-region
            // Keyboard focus only: a mouse press also focuses the link, and a scroll between press and release loses the click.
            onFocusCapture={event => { if (event.target.matches(':focus-visible')) event.target.scrollIntoView?.({ block: "nearest" }); }}
            // The "More below" button covers the foot: a focused or current link scrolls clear of it.
            className="min-h-0 h-full overflow-y-auto scroll-pb-11 px-2 pb-2 pt-1"
          >
          <div ref={contentRef}>
            {items.filter((item) => item.to === '/').map(renderItem)}
            {/* #3275: the people register is a real HR destination now (People in the HR group), not a
                shortcut pinned above the groups. */}
            {groupOrderForRole(role, functionKey).map((group) => {
              const groupItems = items.filter((i) => i.group === group)
                .sort((a, b) => functionItemRank(functionKey, a.to) - functionItemRank(functionKey, b.to));
              if (groupItems.length === 0) return null;
              const expanded = !collapsedGroups.has(group);
              const groupId = `${railId}-group-${group.toLowerCase().replaceAll(' ', '-')}`;
              // A closed group that holds the current page keeps the current-item grey, so the place is never lost.
              const holdsCurrent = !expanded && currentGroup === group;
              return (
                <div key={group} role="group" aria-label={groupLabels[group]}>
                  <button
                    type="button"
                    data-rail-group-label
                    aria-expanded={expanded}
                    aria-controls={groupId}
                    aria-describedby={holdsCurrent ? `${groupId}-here` : undefined}
                    onClick={() => toggleGroup(group)}
                    className={cn(
                      'touch-target flex h-8 w-full items-center rounded-lg px-2 text-left text-control font-semibold text-foreground',
                      'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                      expanded && 'mt-2',
                      holdsCurrent ? 'bg-accent' : 'hover:bg-surface-hover',
                    )}
                  >
                    <span>{groupLabels[group]}</span>
                    <Icon
                      name="chev"
                      className={cn('ml-auto !size-4 shrink-0 text-foreground transition-transform motion-reduce:transition-none', expanded && 'rotate-90')}
                    />
                  </button>
                  {holdsCurrent && (
                    <span id={`${groupId}-here`} className="sr-only">{t('shell.rail.groupHoldsCurrent', 'Contains the current page')}</span>
                  )}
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
                            isActive ? NAV_ACTIVE : NAV_IDLE,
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
          </div>
          {hasMoreBelow && (
            <button
              ref={moreRef}
              type="button"
              onClick={scrollDown}
              // `!absolute`: on a touch screen `.touch-target` sets `position: relative`, which would drop the button onto the Assistant entry below.
              // It is 44px high there, so its touch area ends at its own edge.
              className="touch-target !absolute inset-x-0 bottom-0 flex h-8 pointer-coarse:h-11 items-center justify-center gap-1.5 border-t border-border bg-surface-panel text-control font-medium text-foreground hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <span>{t('shell.rail.moreBelow', 'More below')}</span>
              <Icon name="chev" className="!size-4 rotate-90" />
            </button>
          )}
        </div>
      </nav>

      {/* FR-AP-005 / AC-AP-004: "Assistant" toggle — flag-gated, visible to ALL roles.
          Not a NavLink (routes nowhere) — a <button> with aria-pressed (toggle
          semantics). Placed above the Administration footer. */}
      {agentAssistantEnabled && (
        <div className="flex-shrink-0 px-2 pb-1">
          <button
            type="button"
            aria-pressed={assistantPanelOpen ?? false}
            onClick={() => {
              onOpenAssistant?.();
              onNavigate?.();
            }}
            className={cn(NAV_LINK_BASE, 'w-full text-foreground hover:bg-surface-hover aria-pressed:bg-accent')}
          >
            <Icon name="message" />
            <span>{t('shell.rail.assistant', 'Assistant')}</span>
          </button>
        </div>
      )}

      {(role === UserRole.Executive || role === UserRole.Finance || role === UserRole.Admin || role === UserRole.ProjectManager || holdsPersonDocuments || managesReportsOnly || isOperator) && (
        <div className="flex-shrink-0 px-2 pb-1">
          <Link
            to={administrationPath}
            onClick={onNavigate}
            aria-current={railParentForPath(location.pathname) === '/administration' ? 'page' : undefined}
            className={cn(NAV_LINK_BASE,
              railParentForPath(location.pathname) === '/administration'
                ? NAV_ACTIVE
                : NAV_IDLE)}
          >
            <Icon name="admin" />
            <span>{t('shell.nav.administration', 'Administration')}</span>
          </Link>
        </div>
      )}
      {operatorAccessError && role !== UserRole.Executive && role !== UserRole.Admin && !isOperator && (
        <div className="flex-shrink-0 px-2 pb-1">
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

      {/* The foot of the sidebar: the signed-in person, then the build version as its last quiet
          line, on the same left edge as the menu icons. In the phone drawer the drawer's own account
          row does the person's job, so only the version renders. Always visible, incl. prod
          (ADR-0042 §4). */}
      {!inDrawer && authCtx ? (
        <div className="flex-shrink-0 border-t border-border p-2">
          <DeferredAccountMenu placement="rail" />
          <div className="px-2 pt-1.5 pb-0.5">
            <AppVersion />
          </div>
        </div>
      ) : (
        <div className="flex-shrink-0 px-4 py-1">
          <AppVersion />
        </div>
      )}
    </aside>
  );
};

export default Rail;

import { shippedTerm } from '@/src/lib/i18n/orgTerms';
import { matchPath } from 'react-router';
import type { IconName } from '@/src/components/ui/icons';
import type { Action, Entity } from '@/src/auth/policy';
import type { BreadcrumbPart } from './Breadcrumb';
import { projectStatusGroup, type ProjectStatusGroup } from '@/src/lib/db/projectTransitions';
import type { RunContext } from '@/src/lib/agent/runtime/port';
import type { ListReturnNavigation } from '@/src/lib/listReturnContext';
import { UserRole } from '../../../types';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { OrgFeatureKey } from '@/src/lib/features';
import { compareNavigationOrder } from './navigationOrder';

export interface ModuleDef {
  module: string;
  icon: IconName;
  label: string;
  /** Canonical route destination, including any query selector for a filtered doorway. */
  path: string;
  /** Detail route pattern (record drill) + the param name carrying the id. */
  detail?: { pattern: string; param: string };
  /**
   * Roles that may navigate to this module (mirrors Rail.tsx ALL_ITEMS.roles).
   * Undefined = visible to all authenticated users (e.g. Dashboard).
   * AC-W3-N3: used by `modulesForRole` to filter the ⌘K Navigate group so it
   * matches the rail — a denied role never sees a Navigate item for a hidden module.
   */
  roles?: UserRole[];
  /** The page's own `can()` gate (the rail's NAV_PERMISSION entry); the palette offers the module only when it admits the reader. */
  permission?: [Action, Entity];
  /** Canonical shell copy key shared by rail, palette, and breadcrumbs. */
  labelKey?: string;
  /** Optional organization entitlement needed to expose this destination in navigation. */
  feature?: OrgFeatureKey;
  /** Show this destination only while the entitlement is OFF (e.g. the Suppliers doorway). */
  unlessFeature?: OrgFeatureKey;
}

/** The module IA — the index + detail routes the rail and ⌘K palette read. */
export const MODULES: ModuleDef[] = [
  // Dashboard: every authenticated role (no roles restriction = all).
  { module: 'dashboard', icon: 'dashboard', label: 'Dashboard', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.dashboard', path: '/' },
  {
    module: 'sales',
    icon: 'funnel',
    label: 'Sales Pipeline', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.sales',
    path: '/sales',
    detail: { pattern: '/sales/:opportunityId', param: 'opportunityId' },
    // Mirror Rail: Exec·PM·Finance·Admin (Engineer has no Sales nav — rbac-visibility §C).
    roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin],
    feature: 'sales_pipeline',
  },
  {
    module: 'procurement',
    icon: 'procurement',
    label: 'Procurement', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.procurement',
    path: '/procurement',
    detail: { pattern: '/procurement/:procurementId', param: 'procurementId' },
    // Mirror Rail, including requesters opening their own purchases.
    roles: [UserRole.Engineer, UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin],
    feature: 'procurement',
  },
  {
    module: 'projects',
    icon: 'projects',
    label: 'Projects', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.projects',
    path: '/projects',
    detail: { pattern: '/projects/:projectId', param: 'projectId' },
    // Projects: all roles (every role has the Projects nav item — rbac-visibility §B).
  },
  {
    module: 'stock',
    icon: 'inbox',
    label: 'Stock', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.stock',
    path: '/stock',
    detail: { pattern: '/stock/documents/:documentId', param: 'documentId' },
    // Mirror Rail: every role (quantities are visible to all active members; the Engineer is the interim storekeeper).
    feature: 'stock',
  },
  {
    module: 'timesheets',
    icon: 'clock',
    label: 'Timesheets', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.timesheets',
    path: '/timesheets',
    // Mirror Rail: Exec·PM·Engineer·Admin (Finance excluded from Workforce surface).
    roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Engineer, UserRole.Admin],
    feature: 'timesheets',
  },
  // B-7 (AC-W2-IA-002): Companies + Incidents are full CRUD pages — promoted to MODULES so the
  // breadcrumb resolves via the module path and ⌘K Navigate includes them.
  {
    module: 'companies',
    icon: 'companies',
    label: 'Companies', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.companies',
    path: '/companies',
    // CW-4b: /companies/:id is a routable detail page (retires the drawer-as-record) — the detail
    // pattern makes the breadcrumb drill [Companies > <record>] and lets ⌘K open one.
    detail: { pattern: '/companies/:companyId', param: 'companyId' },
    // Mirror Rail: Exec·PM·Finance·Admin (Engineer has no Companies nav — rbac-visibility §D).
    roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin],
    feature: 'crm',
  },
  {
    module: 'vendors',
    icon: 'companies',
    label: 'Suppliers', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.vendors',
    path: '/companies?type=Vendor',
    roles: [UserRole.ProjectManager, UserRole.Finance, UserRole.Admin],
    // Mirror Rail: the Suppliers doorway shows only while CRM is OFF (its job is done by the
    // Companies directory once CRM ships — parity guard, navigationRegistryParity.test).
    unlessFeature: 'crm',
  },
  {
    module: 'contacts',
    icon: 'contacts',
    label: 'Contacts', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.contacts',
    path: '/contacts',
    // CW-4b: /contacts/:id is a routable detail page (retires the drawer-as-record) — the detail
    // pattern makes the breadcrumb drill [Contacts > <record>] and lets ⌘K open one.
    detail: { pattern: '/contacts/:contactId', param: 'contactId' },
    // Mirror Rail: Exec·PM·Finance·Admin (Engineer has no CRM nav — master-data, like Companies).
    roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin],
    feature: 'crm',
  },
  {
    module: 'incidents',
    icon: 'alert',
    label: 'Incidents', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.incidents',
    path: '/incidents',
    // CW-4a: /incidents/:id is a routable detail page (fixes the Incidents dead-end) — the
    // detail pattern makes the breadcrumb drill [Incidents > <record>] and lets ⌘K open one.
    detail: { pattern: '/incidents/:incidentId', param: 'incidentId' },
    // Incidents: visible to every role (any member may file — rbac-visibility §A/§G).
    feature: 'incidents',
  },
  // #526: Meetings — visible to EVERY role (any member may minute a meeting, OD-MTG-1; reads are
  // RLS-scoped to attendance ∪ author ∪ grant ∪ Admin, so the nav item is safe for all).
  {
    module: 'meetings',
    icon: 'meetings',
    label: 'Meetings', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.meetings',
    path: '/meetings',
    detail: { pattern: '/meetings/:meetingId', param: 'meetingId' },
  },
  // #775: Expenses — every role (own claims); RLS scopes reads.
  { module: 'expenses', icon: 'expenses', label: 'Expenses', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.expenses', path: '/expenses', detail: { pattern: '/expenses/:claimId', param: 'claimId' } },
  // #1515: Site cash — floats visible to approval rank (RLS); the rail hides it from Engineers,
  // so the palette Navigate group must too (parity guard: mirror Rail's role gate).
  { module: 'imprest', icon: 'site-cash', label: 'Site cash', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'imprest:nav.siteCash', path: '/imprest', detail: { pattern: '/imprest/:floatId', param: 'floatId' },
    feature: 'imprest', roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin] },
  // #2524: Material requests — every role raises one; RLS scopes reads.
  { module: 'materialRequests', icon: 'file', label: 'Material requests', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'materialRequests:nav.materialRequests', path: '/material-requests', detail: { pattern: '/material-requests/:requestId', param: 'requestId' } },
  // #1519: Equipment usage — every role logs; the Approvals view and amounts gate inside the pages.
  { module: 'equipment', icon: 'equipment', label: 'Equipment', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'equipment:nav.equipment', path: '/equipment', detail: { pattern: '/equipment/assets/:assetId', param: 'assetId' } },
  // Work orders across projects: a front door for every role (reads are RLS-scoped); the rail mirrors it.
  { module: 'work-orders', icon: 'doc', label: 'Orders', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'terms.clientWorkOrder', path: '/work-orders', detail: { pattern: '/work-orders/:id', param: 'id' } },
  // The asset register; the rail mirrors it.
  { module: 'equipment-assets', icon: 'folder', label: 'Equipment assets', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'equipment:nav.assets', path: '/equipment/assets', detail: { pattern: '/equipment/assets/:assetId', param: 'assetId' } },
  // Safety summary: every role reads; the rail shows it only where the organisation switched the module on.
  { module: 'safety', icon: 'circle-check', label: 'Safety summary', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'safety:summary.title', path: '/safety' },
  // #1522: daily site reports — every role reads; entry and validation gate inside the pages.
  { module: 'site-reports', icon: 'reports', label: 'Site reports', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'siteReport:nav', path: '/site-reports', detail: { pattern: '/site-reports/:reportId', param: 'reportId' } },
  // #2528: Crews — every role reads; the tick and the manage actions gate inside the page.
  // #3275: the HR group. People is the register itself, formerly a section of Administration.
  { module: 'people', icon: 'user', label: 'People', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'administration:people.navLabel', path: '/people' },
  { module: 'crews', icon: 'grid', label: 'Crews', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'crews:nav.crews', path: '/crews' },
  // #2708: Leave — every role reads its own; the decide actions gate on the database's answer.
  { module: 'leave', icon: 'clock', label: 'Leave', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'crews:leave.title', path: '/leave' },
  // #3275: clearance — the items and the people cleared for site; the org switch decides whether it is offered.
  { module: 'clearance', icon: 'lock', label: 'Clearance', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'administration:clearance.navLabel', path: '/clearance',
    // Mirror Rail: all roles; the policy's `personClearance.view` decides who sees the entry.
    roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  // #3275: expiring documents for people and equipment, out of Equipment and into HR.
  { module: 'expiring-documents', icon: 'bell', label: 'Expiring documents', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'equipment:nav.expiring', path: '/expiring-documents' },
  // UXS-007: My Tasks is the assignee-scoped personal doorway for PMs, Finance, Engineers and Admins
  // (Finance works assigned tasks like an Engineer, owner 2026-10-23).
  // Project-level Tasks remain available for oversight; Executive navigation is unchanged.
  {
    module: 'my-tasks',
    icon: 'clipboard-check',
    label: 'My Tasks', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.myTasks',
    path: '/my-tasks',
    roles: [UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin],
  },
  // #1982: Calendar — every role (reads are RLS-scoped); mirrors the rail item.
  {
    module: 'calendar',
    icon: 'cal',
    label: 'Calendar', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.calendar',
    path: '/calendar',
  },
  // Fix #7 (AC-FIX7-CMDK-*): Approvals — promoted from PLACEHOLDER_TITLES to MODULES
  // so it appears in the ⌘K Navigate group for roles that can approve (mirrors Rail).
  // Finance approves procurement; Exec·PM·Admin approve timesheets. Engineer stays OUT.
  {
    module: 'approvals',
    icon: 'approvals',
    label: 'Approvals', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.approvals',
    path: '/approvals',
    roles: [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin],
  },
  {
    module: 'views',
    icon: 'views',
    label: 'My Views', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.rail.myViews',
    path: '/views',
    feature: 'user_views',
  },
  {
    module: 'finance',
    icon: 'dollar',
    label: 'Finance', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'financeHub:hub.title',
    path: '/finance',
    roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin],
  },
  {
    module: 'finance-billing-board', icon: 'cols', label: 'Billing board', // i18n-exempt: translated at render via labelKey
    labelKey: 'finance:billingBoard.title', feature: 'revenue',
    path: '/finance/billing-board', roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin],
  },
  {
    // 2875: the Project Control Manager and Lead Engineer open the billing plan; `permission` admits only a holder.
    module: 'finance-billing-plan', icon: 'cols', label: 'Billing plan', // i18n-exempt: translated at render via labelKey
    labelKey: 'finance:billingPlan.title', feature: 'revenue', permission: ['view', 'billingPlan'],
    path: '/finance/billing-plan', roles: [UserRole.ProjectManager, UserRole.Engineer],
  },
  {
    module: 'finance-receivables', icon: 'invoices', label: 'Receivables', // i18n-exempt: translated at render via labelKey
    labelKey: 'financeHub:hub.receivables', feature: 'revenue',
    path: '/finance/receivables', roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin],
  },
  {
    module: 'finance-payables', icon: 'payments', label: 'Payables', // i18n-exempt: translated at render via labelKey
    labelKey: 'financeHub:hub.payables', feature: 'procurement',
    path: '/finance/payables', roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin],
  },
  {
    module: 'finance-reports', icon: 'chart-column', label: 'Reports', // i18n-exempt: translated at render via labelKey
    labelKey: 'financeHub:hub.reports', feature: 'management_pack',
    path: '/finance/reports', roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin],
  },
  {
    module: 'finance-statements', icon: 'statements', label: 'Statements', // i18n-exempt: translated at render via labelKey
    labelKey: 'financeHub:hub.statements', feature: 'financial_statements',
    path: '/finance/statements', roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin],
  },
  {
    module: 'journals', icon: 'table', label: 'Journals', // i18n-exempt: translated at render via labelKey
    labelKey: 'journals:nav.journals',
    path: '/journals', roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin],
  },
  // Administration: Exec·Admin (shown in Rail's foot section for those roles only).
  {
    module: 'administration',
    icon: 'admin',
    label: 'Administration', // i18n-exempt: translated at render from labelKey by Breadcrumb and navigation
    labelKey: 'shell.nav.administration',
    path: '/administration',
    roles: [UserRole.Executive, UserRole.Finance, UserRole.Admin, UserRole.ProjectManager],
  },
];

MODULES.sort((left, right) => compareNavigationOrder(left.path, right.path));

/**
 * Returns the subset of MODULES visible to the given role (AC-W3-N3 + AC-W3-N4).
 *
 * Modules with no `roles` array are visible to all authenticated users (e.g. Dashboard,
 * Projects, Incidents). Modules with a `roles` array are visible only to roles in that list.
 *
 * Used by the ⌘K palette's Navigate group so its items match the rail — a denied role
 * never sees a Navigate item for a module the rail hides from them.
 */
export function modulesForRole(role: UserRole): ModuleDef[] {
  const visible = MODULES.filter((m) => !m.roles || m.roles.includes(role));
  if (role === UserRole.ProjectManager) return visible.map((module) => module.module === 'administration' ? { ...module, path: '/administration/people' } : module);
  if (role !== UserRole.Finance) return visible;
  return visible.map((module) =>
    module.module === 'administration'
      ? { ...module, path: '/administration/exchange-rates' }
      : module,
  );
}

/**
 * Like `modulesForRole`, but additionally exposes the Administration module to a REAL platform
 * Operator regardless of their base role (AC-ADMIA-002).
 *
 * An authenticated Engineer who is a server-confirmed Operator can open `/administration` by URL
 * but could not discover it in the ⌘K Navigate group. `isOperator` MUST be the settled
 * `useIsOperator()` projection — never an effective/preview role — so a plain non-Operator
 * Engineer still never sees it, and a role already granted Administration (Executive/Admin) is
 * not duplicated. Keeps ⌘K aligned with the rail's real-Operator Administration footer.
 */
export function modulesForRoleWithOperator(role: UserRole, isOperator: boolean): ModuleDef[] {
  const base = modulesForRole(role);
  if (!isOperator || base.some((m) => m.module === 'administration')) return base;
  const administration = MODULES.find((m) => m.module === 'administration');
  return administration ? [...base, administration] : base;
}

/**
 * C5 — placeholder route titles. These routes are intentionally NOT registered
 * as modules (they have no rail entry / ⌘K target yet), so a URL-derived
 * breadcrumb has no module to resolve and would otherwise fall back to
 * "Dashboard". This map is the single source of their page title, kept in sync
 * with the placeholder `<Route>` titles in App.tsx.
 */
export const PLACEHOLDER_TITLES: Record<string, string> = {
  '/quantity-changes': 'Quantity change requests', // i18n-exempt: resolved from quantityChanges:title below
  // Profile & preferences is a directly-routable personal page (account menu entry); keep its
  // route breadcrumb registered here (AC-ACCT-001).
  '/settings/profile': 'Profile & preferences',
  // /tasks + /work-orders routes removed — see App.tsx (Tasks live in the project tab).
  // /companies + /incidents promoted to MODULES (B-7, AC-W2-IA-002) — no longer placeholders.
  // /approvals promoted to MODULES (fix #7) — breadcrumb now resolves via the module, not here.
  // B-10 (AC-W2-IA-005): /reports stays a route (deep-links resolve) but is not a rail item.
  '/reports': 'Reports',
  '/administration': 'Administration',
  // My Tasks page (B-1) has its own nav item but no detail route — register so the breadcrumb
  // resolves "My Tasks" on direct deep-link (not "Dashboard").
  '/my-tasks': 'My Tasks',
  // /views index (OD-4, I4) now ships as MyViewsPage but is not a rail module, so its breadcrumb
  // must resolve here — otherwise it falls through to the "Not found" label (owner report 2026-07-14).
  '/views': 'My Views',
  // M365 connection-model (D2): the personal-connect surface. Not a rail MODULE (no detail route,
  // no ⌘K record drill) but it HAS a rail entry, so register the title here so the breadcrumb
  // resolves "My integrations" on direct deep-link rather than falling through to "Not found".
  // The label agrees with the rail + H1 (AC-ADMIA-006) and stays distinct from the ORGANIZATION
  // surface, whose label is ADMINISTRATION_SECTION_LABELS.integrations ("Organization integrations").
  '/integrations': 'My integrations',
  // #781 (AC-FIN-002): the three Finance lists are routable pages (deep-links resolve) but not
  // shell modules — register each title so the breadcrumb resolves it instead of falling through
  // to "Not found". The i18n keys (shell.nav.*) already ship and mirror the rail labels.
  '/sales-invoices': 'Sales Invoices',
  '/incoming-payments': 'Incoming Payments',
  '/revenue-by-project': 'Revenue by Project',
  // #2061: the phone Home (my queue) is a composition of already-modular surfaces, not a module
  // of its own — register its title so the breadcrumb reads "Home", never "Not found".
  '/home': 'Home',
  // #2596: the monthly safety summary is a routable page behind the organisation setting, not a rail module.
  '/safety': 'Safety summary',
};

/**
 * Routes that belong to a rail module without living under its URL. The rail highlights the parent
 * item, and the breadcrumb reads `<parent> > <page>` instead of falling through to "Not found".
 */
export const RAIL_PARENT_FOR_PATH: Record<string, string> = {
  // FR-PFE-041: the org-wide list of ERPNext documents not yet in a purchase is part of Procurement.
  '/erp-purchases': '/procurement',
  // #1512: Stock's sub-pages read [Stock > <page>] and keep the Stock rail item lit.
  '/stock/documents': '/stock',
  // #3275: the material master list is Stock's item list, not a rail entry of its own.
  '/stock/materials': '/stock',
  '/stock/ledger': '/stock',
  '/stock/reorder': '/stock',
  '/stock/at-risk': '/stock',
  '/stock/opening': '/stock',
  '/stock/usage-standards': '/stock',
  '/stock/setup': '/stock',
  '/stock/transfers': '/stock',
  '/stock/transfers/new': '/stock',
  '/stock/work-order-transfer': '/stock',
  '/stock/new/receive': '/stock',
  '/stock/new/transfer': '/stock',
  '/stock/new/issue': '/stock',
  '/stock/new/return': '/stock',
  '/stock/new/count': '/stock',
  '/stock/new/adjustment': '/stock',
  // #1519: the asset reference list is part of Equipment.
  '/equipment/assets': '/equipment',
  '/equipment/expiring': '/equipment',
  '/equipment/availability': '/equipment',
  // #2700: the monthly equipment plan is reached from Procurement (its Back bar names it).
  '/equipment-plans': '/procurement',
  '/equipment-plans/settings': '/procurement',
  '/purchase-types/settings': '/procurement',
  // #2681, #2682: the billing board and the billing plan are pages of the Receivables area, not rail modules.
  '/finance/billing-board': '/finance/receivables',
  '/finance/billing-plan': '/finance/receivables',
  // 1124d-rolescreens: HR Officer read-only timesheet review list sits under Timesheets.
  '/timesheets/review': '/timesheets',
  // M8: Work in hand under Projects highlights Projects in the rail.
  '/projects/work-in-hand': '/projects',
  // #2584: progress certificates are reached from Procurement and belong to it.
  '/subcontract-certificates': '/procurement',
};

/** Finance record routes remain addressable while their list parent is the Receivables area. */
export function railParentForPath(pathname: string): string | undefined {
  if (/^\/(sales-invoices|incoming-payments)\/[^/]+$/.test(pathname)) return '/finance/receivables';
  // A work order's page (and its area tabs), and a safety day (which belongs to its work order), light Work orders only (#2518, #2596, #3282).
  if (/^\/work-orders\/[^/]+(\/[^/]+)?$/.test(pathname) || /^\/safety-days\/[^/]+$/.test(pathname)) return '/work-orders';
  if (/^\/subcontract-certificates\/[^/]+$/.test(pathname)) return '/procurement';
  if (/^\/stock\/transfers\/[^/]+(\/print)?$/.test(pathname)) return '/stock';
  // #3275: a person's clearance checklist stays inside the Clearance list.
  if (/^\/clearance\/[^/]+$/.test(pathname)) return '/clearance';
  return RAIL_PARENT_FOR_PATH[pathname];
}

export const CHILD_PAGE_CRUMB: Record<string, { label: string; i18nKey: string }> = {
  '/purchase-types/settings': { label: 'Purchase types', i18nKey: 'purchaseTypes:settings.title' }, // i18n-exempt: translated at render
  '/erp-purchases': { label: 'ERPNext documents not in a purchase', i18nKey: 'finance:erpLinks.orphansTitle' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/documents': { label: 'Documents', i18nKey: 'stock:tabs.documents' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/materials': { label: 'Materials', i18nKey: 'stock:tabs.materials' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/ledger': { label: 'Ledger', i18nKey: 'stock:tabs.ledger' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/reorder': { label: 'Reorder', i18nKey: 'stock:tabs.reorder' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/setup': { label: 'Setup', i18nKey: 'stock:tabs.setup' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/at-risk': { label: 'At risk', i18nKey: 'stock:tabs.atRisk' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/opening': { label: 'Opening stock', i18nKey: 'stock:opening.title' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/usage-standards': { label: 'Usage standards', i18nKey: 'stock:tabs.usageStandards' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/transfers': { label: 'Transfers', i18nKey: 'stock:tabs.transfers' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/transfers/new': { label: 'Send transfer', i18nKey: 'stock:transfers.sendTitle' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/work-order-transfer': { label: 'Move leftover', i18nKey: 'stock:workOrderTransfer.title' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/new/receive': { label: 'Receive', i18nKey: 'stock:kinds.receive' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/new/transfer': { label: 'Transfer', i18nKey: 'stock:kinds.transfer' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/new/issue': { label: 'Issue to project', i18nKey: 'stock:kinds.issue' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/new/return': { label: 'Return from project', i18nKey: 'stock:kinds.return' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/new/count': { label: 'Stock count', i18nKey: 'stock:kinds.count' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/stock/new/adjustment': { label: 'Adjustment', i18nKey: 'stock:kinds.adjustment' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/equipment/availability': { label: 'Availability', i18nKey: 'equipment:availability.title' }, // i18n-exempt: translated at render
  '/equipment/assets': { label: 'Assets', i18nKey: 'equipment:nav.assets' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/equipment/expiring': { label: 'Expiring documents', i18nKey: 'equipment:nav.expiring' }, // i18n-exempt: fallback label is replaced from i18nKey at render
  '/equipment-plans': { label: 'Monthly equipment plan', i18nKey: 'equipmentPlans:title' }, // i18n-exempt: translated at render
  '/equipment-plans/settings': { label: 'Monthly plan settings', i18nKey: 'equipmentPlans:settings.title' }, // i18n-exempt: translated at render
  '/finance/billing-board': { label: 'Billing board', i18nKey: 'finance:billingBoard.title' }, // i18n-exempt: translated at render
  '/finance/billing-plan': { label: 'Billing plan', i18nKey: 'finance:billingPlan.title' }, // i18n-exempt: translated at render
  '/timesheets/review': { label: 'Timesheet review', i18nKey: 'timesheets:review.title' }, // i18n-exempt: translated at render
  '/projects/work-in-hand': { label: 'Work in hand', i18nKey: 'workInHand:title' }, // i18n-exempt: translated at render
  '/subcontract-certificates': { label: 'Progress certificates', i18nKey: 'subcontractCertificates:title' }, // i18n-exempt: translated at render
};

/** Canonical Administration child routes and their route-derived breadcrumb labels (English source). */
export const ADMINISTRATION_SECTION_LABELS = {
  users: 'Users',
  people: 'People',
  integrations: 'Organization integrations',
  accounting: 'Accounting setup',
  projects: 'Project setup',
  'task-templates': 'Task templates',
  plan: 'Your plan',
  credits: 'Credits',
  usage: 'Usage',
  features: 'Features',
  'exchange-rates': 'Exchange rates',
  terminology: 'Terminology',
  'cost-attribution': 'Cost attribution',
  'scheduled-reports': 'Scheduled reports',
  modules: 'Modules',
  'document-types': 'Document types',
  'document-categories': 'Document categories',
  clearance: 'Clearance',
  'all-settings': 'All settings',
} as const;

/**
 * The ONE authoritative label mapping for the Administration sections, keyed to the shell's i18n
 * catalogue (`admin.nav.*`). The breadcrumb carries these keys so the rendered crumb agrees with
 * the section nav and embedded headings in every locale; `ADMINISTRATION_SECTION_LABELS` above is
 * the English source/fallback (i18next-parser convention), never a second translation.
 */
export const ADMINISTRATION_SECTION_I18N_KEY: Record<
  keyof typeof ADMINISTRATION_SECTION_LABELS,
  string
> = {
  users: 'admin.nav.users',
  people: 'administration:people.navLabel',
  integrations: 'admin.nav.integrations',
  accounting: 'admin.nav.accounting',
  projects: 'admin.nav.projects',
  'task-templates': 'administration:taskTemplatesNav',
  plan: 'plans:yourPlan.navLabel',
  credits: 'admin.nav.credits',
  usage: 'admin.nav.usage',
  features: 'admin.nav.features',
  'exchange-rates': 'admin.nav.exchangeRates',
  terminology: 'administration:terminology.nav',
  'cost-attribution': 'costAttribution:title',
  'scheduled-reports': 'emailNotifications:scheduled.title',
  modules: 'administration:admin.modulesNav',
  'document-types': 'administration:documentTypesNav',
  'document-categories': 'administration:documentCategories.nav',
  clearance: 'administration:clearance.navLabel',
  'all-settings': 'allSettings.title',
};

const administrationBreadcrumbForPath = (
  pathname: string,
  navigate?: (path: string) => void,
): BreadcrumbPart[] | undefined => {
  const prefix = '/administration/';
  if (!pathname.startsWith(prefix)) return undefined;

  const section = pathname.slice(prefix.length);
  const label =
    ADMINISTRATION_SECTION_LABELS[section as keyof typeof ADMINISTRATION_SECTION_LABELS];
  const parentLabel = 'Administration';
  const sectionLabel = label ?? 'Users';
  const sectionKey =
    ADMINISTRATION_SECTION_I18N_KEY[section as keyof typeof ADMINISTRATION_SECTION_I18N_KEY] ??
    ADMINISTRATION_SECTION_I18N_KEY.users;
  const parentPath = section === 'exchange-rates' || section === 'cost-attribution' ? '/administration/exchange-rates' : '/administration/users';
  return [
    {
      label: parentLabel,
      i18nKey: 'shell.nav.administration',
      href: parentPath,
      onClick: () => navigate?.(parentPath),
    },
    { label: sectionLabel, i18nKey: sectionKey },
  ];
};

/**
 * Route-derived top-bar breadcrumb (URL is the single source of truth — the
 * existing invariant, preserved without the tab-state machine).
 *
 * - Module index route (`/projects`)  → a single current crumb `[Projects]`
 *   (AC-NAV-003).
 * - Detail route (`/projects/:id`, incl. the `/budget` deep-link variant)
 *   → `[Projects (link) > <record>]`, where the module segment navigates to its
 *   index via the passed-in `navigate` fn so the helper stays pure (AC-NAV-004).
 *   The record segment uses `recordLabel` once the cached list resolves it; on a
 *   cold deep-link while the list is still loading it shows a neutral "Loading…"
 *   — never the raw URL id (fixes the M3/M4 UUID leak). Once the list has
 *   RESOLVED but the record is still absent (a genuine not-found, e.g. a bad id),
 *   it resolves to a friendly "Not found" label instead of a perpetual
 *   "Loading…" (item I) — driven by the `recordResolved` flag.
 * - Placeholder route (`/companies`, `/tasks`, …) → its own page label, not
 *   "Dashboard" (AC-NAV-005), via the `PLACEHOLDER_TITLES` map.
 * - Unknown route → a single Dashboard crumb (the `*` route renders the
 *   dashboard).
 *
 * `navigate` is optional so the helper is testable in isolation; when omitted
 * the module-segment crumb carries a safe no-op `onClick` so it still renders as
 * a link. `recordResolved` defaults to false (still loading) so callers that
 * don't pass it keep the prior cold-deep-link "Loading…" behavior.
 *
 * Model B (ADR-0020, AC-IXD-PROJ-005, FIX-2): `/projects/:id` is the ONE canonical detail route for
 * every project/opportunity, so its breadcrumb ancestry is ALWAYS the module's own "Projects"
 * ancestry — a pipeline/lost record reads `Projects > <name>` exactly like an onHand/internal
 * one. The stage group is deliberately NOT an input: the rail's stage-aware highlight is
 * derived separately (`recordStatusGroupForPath` + `deriveRailActiveOverride` in App.tsx).
 */
export interface TaskTrailContext {
  projectId?: string | null;
  workOrderId?: string | null;
  workOrder?: { id: string; label?: string };
  meetingId?: string | null;
  meeting?: { id: string; title: string };
}

export function breadcrumbForPath(
  pathname: string,
  recordLabel?: string,
  navigate?: (target: string | ListReturnNavigation) => void,
  recordResolved = false,
  /** Same-owner return descriptor, minted only by `contextualListReturnNavigation`. */
  contextualParent?: ListReturnNavigation,
  routeSearch = '',
  workOrderProject?: { id: string; name: string },
  /** `/safety-days/:id`: the day's work order, once cached (its number names the parent crumb). */
  safetyDayWorkOrder?: { id: string; label?: string },
  /** `/tasks/:id`: task parent chain (project, SPK, or meeting) once cached (#3281). */
  taskTrail?: TaskTrailContext,
): BreadcrumbPart[] {
  const administrationBreadcrumb = administrationBreadcrumbForPath(pathname, navigate);
  if (administrationBreadcrumb) return administrationBreadcrumb;

  if (pathname === '/finance') {
    return [{ label: 'Finance', // i18n-exempt: translated from i18nKey by Breadcrumb
      i18nKey: 'financeHub:hub.title' }];
  }
  const invoiceRecord = /^\/sales-invoices\/[^/]+$/.test(pathname);
  const paymentRecord = /^\/incoming-payments\/[^/]+$/.test(pathname);
  if (invoiceRecord || paymentRecord) {
    return [
      { label: 'Finance', // i18n-exempt: translated from i18nKey by Breadcrumb
        i18nKey: 'financeHub:hub.title', href: '/finance', onClick: () => navigate?.('/finance') },
      { label: 'Receivables', // i18n-exempt: translated from i18nKey by Breadcrumb
        i18nKey: 'financeHub:hub.receivables', href: paymentRecord ? '/finance/receivables?view=payments' : '/finance/receivables', onClick: () => navigate?.(paymentRecord ? '/finance/receivables?view=payments' : '/finance/receivables') },
      { label: paymentRecord ? 'Payment record' : 'Invoice record', i18nKey: paymentRecord ? 'financeHub:nav.paymentRecord' : 'shell.nav.invoiceRecord' },
    ];
  }
  if (pathname === '/finance/work-in-hand') {
    return [
      { label: 'Finance', // i18n-exempt: translated from i18nKey by Breadcrumb
        i18nKey: 'financeHub:hub.title', href: '/finance', onClick: () => navigate?.('/finance') },
      { label: 'Work in hand', // i18n-exempt: translated from i18nKey by Breadcrumb
        i18nKey: 'workInHand:title' },
    ];
  }
  const financeArea = pathname.match(/^\/finance\/(receivables|payables|reports|statements)$/)?.[1];
  if (financeArea) {
    const labels: Record<string, string> = {
      receivables: 'Receivables',
      payables: 'Payables',
      reports: 'Reports',
      statements: 'Statements',
    };
    return [
      {
        label: 'Finance', // i18n-exempt: translated from i18nKey by Breadcrumb
        i18nKey: 'financeHub:hub.title',
        href: '/finance',
        onClick: () => navigate?.('/finance'),
      },
      { label: labels[financeArea], i18nKey: `financeHub:hub.${financeArea}` },
    ];
  }

  if (/^\/master-data\/[^/]+$/.test(pathname)) {
    // Reached from the Odoo card on Organization integrations, so the trail is its parent trail.
    return [
      { label: 'Administration', i18nKey: 'shell.nav.administration', href: '/administration/users', onClick: () => navigate?.('/administration/users') }, // i18n-exempt: translated from i18nKey by Breadcrumb
      { label: ADMINISTRATION_SECTION_LABELS.integrations, i18nKey: ADMINISTRATION_SECTION_I18N_KEY.integrations, href: '/administration/integrations', onClick: () => navigate?.('/administration/integrations') },
      { label: 'Odoo directories', // i18n-exempt: translated from i18nKey by Breadcrumb
        i18nKey: 'administration:odoo.master.title' },
    ];
  }

  // A certificate reads as Procurement > Progress certificates; the record header names the certificate itself.
  if (/^\/subcontract-certificates\/[^/]+$/.test(pathname)) {
    const list = '/subcontract-certificates';
    const parent = MODULES.find((m) => m.path === RAIL_PARENT_FOR_PATH[list]);
    if (parent) return [
      { label: parent.label, ...(parent.labelKey ? { i18nKey: parent.labelKey } : {}), href: parent.path, onClick: () => navigate?.(parent.path) },
      { ...CHILD_PAGE_CRUMB[list], href: list, onClick: () => navigate?.(list) },
    ];
  }
  const childCrumb = CHILD_PAGE_CRUMB[pathname];
  const childParent = MODULES.find((m) => m.path === RAIL_PARENT_FOR_PATH[pathname]);
  if (childCrumb && childParent) {
    return [
      {
        label: childParent.label,
        ...(childParent.labelKey ? { i18nKey: childParent.labelKey } : {}),
        href: childParent.path,
        onClick: () => navigate?.(childParent.path),
      },
      childCrumb,
    ];
  }

  // #3275: a person's clearance checklist reads Clearance > Cleared-for-site checklist — never a stuck
  // "Loading…" (the record has no list cache to name it from).
  if (/^\/clearance\/[^/]+$/.test(pathname)) {
    const clearance = MODULES.find((m) => m.path === '/clearance');
    if (clearance) {
      return [
        { label: clearance.label, ...(clearance.labelKey ? { i18nKey: clearance.labelKey } : {}), href: clearance.path, onClick: () => navigate?.(clearance.path) },
        { label: 'Cleared-for-site checklist', // i18n-exempt: translated from i18nKey by Breadcrumb
          i18nKey: 'administration:clearance.person.heading' },
      ];
    }
  }

  // A stock transfer's page reads Stock > Transfers (the page title carries its number), never a stuck "Loading…".
  if (/^\/stock\/transfers\/[^/]+(\/print)?$/.test(pathname)) {
    const stock = MODULES.find((m) => m.path === '/stock');
    const transfers = CHILD_PAGE_CRUMB['/stock/transfers'];
    if (stock) {
      return [
        { label: stock.label, ...(stock.labelKey ? { i18nKey: stock.labelKey } : {}), href: stock.path, onClick: () => navigate?.(stock.path) },
        { ...transfers, href: '/stock/transfers', onClick: () => navigate?.('/stock/transfers') },
      ];
    }
  }

  // Placeholder routes win first — they are not tracked modules, so they would
  // otherwise fall through to the Dashboard fallback (AC-NAV-005).
  const placeholderTitle = PLACEHOLDER_TITLES[pathname];
  if (placeholderTitle) {
    // Placeholder routes that own a REAL i18n key carry it so the crumb agrees with the rail's
    // own locally-labelled entries in every locale; all other placeholder routes keep their plain
    // (pure) English crumb. #781 (AC-FIN-002): the three Finance routes map to the existing
    // `shell.nav.salesInvoices` / `shell.nav.incomingPayments` / `shell.nav.revenueByProject` keys
    // the Finance rail already uses.
    const PLACEHOLDER_I18N_KEY: Record<string, string> = {
      '/quantity-changes': 'quantityChanges:title',
      '/administration': 'shell.nav.administration',
      '/integrations': 'shell.nav.integrations',
      '/sales-invoices': 'shell.nav.salesInvoices',
      '/incoming-payments': 'shell.nav.incomingPayments',
      '/revenue-by-project': 'shell.nav.revenueByProject',
      '/my-tasks': 'shell.nav.myTasks',
      // C4 (fan-out round 1): the two personal routes are REAL pages whose titles the shell already
      // translates — the rail's "My Views" entry and the account menu's "Profile & preferences".
      // Without the key an Indonesian session read the English constant above a translated page.
      '/views': 'shell.rail.myViews',
      '/settings/profile': 'shell.nav.profileSettings',
    };
    const i18nKey = PLACEHOLDER_I18N_KEY[pathname];
    return i18nKey
      ? [{ label: placeholderTitle, i18nKey }]
      : [{ label: placeholderTitle }];
  }

  // User-view detail route → [My Views (link to /views) > <view.name>] (OD-4, FR-VR-053)
  // OD-4 follow-up: the /views index route (MyViewsPage) has shipped, so the parent crumb now
  // leads to the user's own view list instead of Dashboard, and the interim "back to Dashboard"
  // aria-label override is gone — the visible label IS the accurate accessible name.
  if (pathname.startsWith('/views/')) {
    // The pending/not-found state crumbs share the shell vocabulary keys so the
    // states localize like every other breadcrumb label (UXS-006).
    const viewCrumb = recordResolved || recordLabel
      ? { label: recordLabel || 'Not found', ...(recordLabel ? {} : { i18nKey: 'shell.breadcrumb.recordNotFound' }) }
      : { label: 'Loading…', i18nKey: 'shell.breadcrumb.recordLoading' }; // i18n-exempt: fallback label is replaced from i18nKey at render
    return [
      {
        label: 'My Views', // i18n-exempt: fallback label is replaced from i18nKey at render
        // C4 (fan-out round 1): the crumb carries the rail's own key, so a saved view's parent reads
        // "Tampilan Saya" in a Bahasa session instead of the English constant.
        i18nKey: 'shell.rail.myViews',
        href: '/views',
        onClick: () => navigate?.('/views'),
      },
      // The create route is not a record deep-link: it renders the working New View form
      // (tidy audit TA-012) — never the record Loading/Not-found crumbs.
      ...(pathname === '/views/new'
        ? [{ label: 'New View', i18nKey: 'viewBuilder.newView' }] // i18n-exempt: fallback label is replaced from i18nKey at render
        : [viewCrumb]),
    ];
  }

  // A filtered doorway can share its pathname with the canonical directory while keeping
  // its own visible vocabulary (for example Vendors is the Companies page's Vendor filter).
  const selectedIndexModule = MODULES.find(
    (module) => module.path === `${pathname}${routeSearch}`,
  );
  if (selectedIndexModule) {
    return [{ label: selectedIndexModule.label, ...(selectedIndexModule.labelKey ? { i18nKey: selectedIndexModule.labelKey } : {}) }];
  }

  // #2518, #3282: /work-orders/:id and /work-orders/:id/:area read as Projects > the work order (no work-order module of its own).
  if (/^\/work-orders\/[^/]+(\/(?!material-completion$)[^/]+)?$/.test(pathname)) {
    return [
      { label: MODULES.find((module) => module.path === '/projects')?.label ?? pathname, i18nKey: 'shell.nav.projects', href: '/projects', onClick: () => navigate?.('/projects') }, // the module's own label is translated from its shell key at render
      ...(workOrderProject ? [{ label: workOrderProject.name, href: `/projects/${workOrderProject.id}`, onClick: () => navigate?.(`/projects/${workOrderProject.id}`) }] : []),
      recordLabel
        ? { label: recordLabel }
        : recordResolved
          ? { label: 'Not found', i18nKey: 'shell.breadcrumb.recordNotFound' } // i18n-exempt: fallback label is replaced from i18nKey at render
          : { label: 'Loading…', i18nKey: 'shell.breadcrumb.recordLoading' }, // i18n-exempt: fallback label is replaced from i18nKey at render
    ];
  }

  // /safety-days/:id reads as Projects > the work order > Safety day — a record page, never "Not found" while it loads.
  if (/^\/safety-days\/[^/]+$/.test(pathname)) {
    return [
      { label: MODULES.find((module) => module.path === '/projects')?.label ?? pathname, i18nKey: 'shell.nav.projects', href: '/projects', onClick: () => navigate?.('/projects') }, // the module's own label is translated from its shell key at render
      ...(workOrderProject ? [{ label: workOrderProject.name, href: `/projects/${workOrderProject.id}`, onClick: () => navigate?.(`/projects/${workOrderProject.id}`) }] : []),
      ...(safetyDayWorkOrder?.label ? [{ label: safetyDayWorkOrder.label, href: `/work-orders/${safetyDayWorkOrder.id}`, onClick: () => navigate?.(`/work-orders/${safetyDayWorkOrder.id}`) }] : []),
      recordResolved && !safetyDayWorkOrder
        ? { label: 'Not found', i18nKey: 'shell.breadcrumb.recordNotFound' } // i18n-exempt: fallback label is replaced from i18nKey at render
        : { label: 'Safety day', i18nKey: 'safety:form.title' }, // i18n-exempt: fallback label is replaced from i18nKey at render
    ];
  }

  // /tasks/:id reads its trail from data (#3281):
  //   project task: Projects > project > [SPK] > Tasks > task
  //   project-less meeting task: Meetings > meeting > task
  //   standalone task: My Tasks > task
  if (/^\/tasks\/[^/]+$/.test(pathname)) {
    const taskCrumb: BreadcrumbPart = recordLabel
      ? { label: recordLabel }
      : recordResolved
        ? { label: 'Not found', i18nKey: 'shell.breadcrumb.recordNotFound' } // i18n-exempt: fallback label is replaced from i18nKey at render
        : { label: 'Loading…', i18nKey: 'shell.breadcrumb.recordLoading' }; // i18n-exempt: fallback label is replaced from i18nKey at render
    if (taskTrail?.projectId) {
      const wo = taskTrail.workOrder;
      const tasksHref = taskTrail.workOrderId
        ? `/work-orders/${taskTrail.workOrderId}/tasks`
        : `/projects/${taskTrail.projectId}/tasks`;
      return [
        { label: MODULES.find((module) => module.path === '/projects')?.label ?? pathname, i18nKey: 'shell.nav.projects', href: '/projects', onClick: () => navigate?.('/projects') }, // the module's own label is translated from its shell key at render
        ...(workOrderProject ? [{ label: workOrderProject.name, href: `/projects/${workOrderProject.id}`, onClick: () => navigate?.(`/projects/${workOrderProject.id}`) }] : []),
        ...(wo?.label ? [{ label: wo.label, href: `/work-orders/${wo.id}`, onClick: () => navigate?.(`/work-orders/${wo.id}`) }] : []),
        { label: 'Tasks', i18nKey: 'projectDetail.tabs.tasks', href: tasksHref, onClick: () => navigate?.(tasksHref) }, // i18n-exempt: translated at render
        taskCrumb,
      ];
    }
    if (taskTrail?.meetingId) {
      const meeting = taskTrail.meeting;
      return [
        { label: MODULES.find((module) => module.path === '/meetings')?.label ?? 'Meetings', i18nKey: 'shell.nav.meetings', href: '/meetings', onClick: () => navigate?.('/meetings') }, // i18n-exempt: translated at render
        ...(meeting ? [{ label: meeting.title, href: `/meetings/${meeting.id}`, onClick: () => navigate?.(`/meetings/${meeting.id}`) }] : []),
        taskCrumb,
      ];
    }
    return [
      { label: MODULES.find((module) => module.path === '/my-tasks')?.label ?? 'My Tasks', i18nKey: 'shell.nav.myTasks', href: '/my-tasks', onClick: () => navigate?.('/my-tasks') }, // i18n-exempt: translated at render
      taskCrumb,
    ];
  }

  for (const m of MODULES) {
    // Detail route → [module link > record]. The dashboard has no detail route.
    if (m.detail) {
      const indexMatch = matchPath({ path: m.path, end: true }, pathname);
      // A path under the module index with a further segment is a detail route
      // (covers `/projects/:id` and the `/projects/:id/budget` deep-link).
      const isDetail = !indexMatch && pathname.startsWith(`${m.path}/`);
      if (isDetail) {
        // recordLabel resolved → the record name; still loading → "Loading…";
        // resolved-but-absent (bad id / deleted) → "Not found", never a
        // perpetual "Loading…" once the error card has rendered (item I).
        // Both state crumbs share the shell vocabulary keys so the states
        // localize like every other breadcrumb label (UXS-006).
        const recordCrumb = recordLabel
          ? { label: recordLabel }
          : pathname === '/projects/new'
            ? { label: `New ${shippedTerm('en', 'project').singular.toLowerCase()}`, i18nKey: 'projectForm.title.create' } // i18n-exempt: fallback label is replaced from i18nKey at render
            // Create routes render their working forms, never a record — the crumb names the
            // form instead of a stuck "Loading…" (tidy audit TA-015/018/019).
            : pathname === '/procurement/new'
              ? { label: 'New procurement', i18nKey: 'projectDetail.procurement.newRequest' } // i18n-exempt: fallback label is replaced from i18nKey at render
              : pathname === '/meetings/new'
                ? { label: 'New meeting', i18nKey: 'meetings.form.newTitle' } // i18n-exempt: fallback label is replaced from i18nKey at render
                : pathname === '/expenses/new'
                  ? { label: 'New expense claim', i18nKey: 'expenses.form.claimTitle' } // i18n-exempt: fallback label is replaced from i18nKey at render
                  : pathname === '/material-requests/new'
                    ? { label: 'New material request', i18nKey: 'materialRequests:form.title' } // i18n-exempt: fallback label is replaced from i18nKey at render
                    : pathname === '/material-requests/settings'
                      ? { label: `${shippedTerm('en', 'materialRequest').singular} settings`, i18nKey: 'materialRequests:settings.title' } // i18n-exempt: fallback label is replaced from i18nKey at render
                      : recordResolved
                        ? { label: 'Not found', i18nKey: 'shell.breadcrumb.recordNotFound' } // i18n-exempt: fallback label is replaced from i18nKey at render
                        : { label: 'Loading…', i18nKey: 'shell.breadcrumb.recordLoading' }; // i18n-exempt: fallback label is replaced from i18nKey at render
        // FIX-2 (coherence): /projects/:id ALWAYS roots at "Projects", regardless of the
        // record's pipeline status. "Sales Pipeline" is a filter lens, not the record's home —
        // the breadcrumb and rail must agree: the rail highlights "Projects" for /projects/:id,
        // so the breadcrumb must do the same. The pipeline status cue stays on the status pill
        // and stepper, not the breadcrumb ancestry.
        const parentLabel = m.label;
        const parentPath = m.path;
        const parentKey = m.labelKey;
        return [
          {
            label: parentLabel,
            ...(parentKey ? { i18nKey: parentKey } : {}),
            // App passes a descriptor for every adopting list's detail route: the validated source
            // list URL, or the owning index when there is no usable context, with cleaned router
            // state (a one-shot scroll restore only when an offset was captured). Other modules'
            // detail routes have no descriptor and navigate to their bare index path.
            href: contextualParent?.path ?? parentPath,
            onClick: () => navigate?.(contextualParent ?? parentPath),
          },
          { label: recordCrumb.label, ...(recordCrumb.i18nKey ? { i18nKey: recordCrumb.i18nKey } : {}) },
        ];
      }
    }
    // Index route → a single current crumb.
    if (matchPath({ path: m.path, end: true }, pathname)) {
      return [{ label: m.label, ...(m.labelKey ? { i18nKey: m.labelKey } : {}) }];
    }
  }

  // Unknown route → "Not found" (C-MIN-4: the `*` route renders the 404 page, not the dashboard).
  return [{ label: 'Not found', i18nKey: 'shell.breadcrumb.recordNotFound' }]; // i18n-exempt: fallback label is replaced from i18nKey at render
}

/** Cached index lists the breadcrumb reads to resolve a detail route's name. */
export interface RecordLists {
  /** The open safety day's work order (the breadcrumb's parent crumb). */
  safetyDays?: { id: string; work_order_id: string }[];
  workOrders?: { id: string; wo_number: string | null; title: string; project_id?: string }[];
  projects?: { id: string; name: string; short_name?: string | null }[];
  opportunities?: { id: string; name: string; short_name?: string | null }[];
  procurements?: { id: string; title: string }[];
  /** CW-4a: incidents — the record "name" is its `type` (there is no title column). */
  incidents?: { id: string; type: string }[];
  /** CW-4b: companies — the record name is its `name`. */
  companies?: { id: string; name: string }[];
  /** CW-4b: contacts — the record name is its `full_name`. */
  contacts?: { id: string; full_name: string }[];
  /** #526: meetings — the record name is its `title`. */
  meetings?: { id: string; title: string }[];
  /** Expense claims resolve from the detail query cache; no additional list read. */
  expenses?: { id: string; claim_number?: string | null; title?: string | null }[];
  /** #1515: site floats resolve from the cached float list; the label is the project name. */
  imprestFloats?: { id: string; name: string }[];
  /** #1519: equipment assets resolve from the cached asset list; the label is the asset name. */
  equipmentAssets?: { id: string; name: string }[];
  /** A person's record (`/equipment/people/:id`) resolves from the page's own by-id read; the label is the name. */
  people?: { id: string; name: string }[];
  /** I3: user views — the record "name" is view.name, resolved from the useUserViews() cache. */
  userViews?: { id: string; name: string }[];
  /** #1512: stock documents resolve from the detail query cache; the label is the document number. */
  stockDocuments?: { id: string; number: string }[];
  /** #2524: material requests resolve from the detail query cache; the label is the request number. */
  materialRequests?: { id: string; number: string }[];
  /** #3281: task pages resolve from the detail query cache (`useTask`). */
  /** A daily site report resolves from the detail query cache; the label is its work order label. */
  siteReports?: { id: string; label: string }[];
  tasks?: { id: string; name: string; project_id?: string | null; work_order_id?: string | null; meeting_id?: string | null }[];
}

/** Cached lists carrying a status (for stage-aware breadcrumb ancestry, Model B). */
export interface RecordStatusLists {
  /** The active Projects partition (on-hand ∪ internal). */
  projects?: { id: string; status: string }[];
  /** The Sales Pipeline partition (pre-win + lost) — wins the lookup when ids overlap. */
  opportunities?: { id: string; status: string }[];
}

/** Extract a `/projects/:id` id (dropping any trailing `/budget`), else undefined. */
function projectIdFromPath(pathname: string): string | undefined {
  if (!pathname.startsWith('/projects/')) return undefined;
  return pathname.slice('/projects/'.length).split('/')[0] || undefined;
}

/**
 * Resolves a `/projects/:id` route's status from the cached lists (AC-IXD-PROJ-005). The
 * pipeline (opportunities) list takes precedence: under Model B the active projects list no
 * longer holds pre-win/lost rows, so a pipeline record is found ONLY in the pipeline cache, and
 * preferring it keeps the stage correct even during a brief post-win cache overlap. Returns the
 * raw status string (the caller maps it through `projectStatusGroup`), or undefined when the
 * path is not a project detail route or the id is not yet cached.
 */
export function recordStatusForPath(
  pathname: string,
  lists: RecordStatusLists,
): string | undefined {
  const id = projectIdFromPath(pathname);
  if (!id) return undefined;
  const fromPipeline = lists.opportunities?.find((o) => o.id === id)?.status;
  if (fromPipeline) return fromPipeline;
  return lists.projects?.find((p) => p.id === id)?.status;
}

/**
 * The `ProjectStatusGroup` for a `/projects/:id` route resolved from the cached lists, or
 * undefined when unresolved. A thin convenience over `recordStatusForPath` + `projectStatusGroup`
 * for App.tsx to thread into `breadcrumbForPath` (Model B, AC-IXD-PROJ-005).
 */
export function recordStatusGroupForPath(
  pathname: string,
  lists: RecordStatusLists,
): ProjectStatusGroup | undefined {
  const status = recordStatusForPath(pathname, lists);
  return status ? projectStatusGroup(status as never) : undefined;
}

/**
 * Maps a (pathname, statusGroup) pair to the rail's active-item override (Option A, Task D).
 *
 * Returns:
 *  - 'salesPipeline' when on a `/projects/:id` detail and the record is pipeline or lost
 *  - 'projects'      when on a `/projects/:id` detail and the record is onHand or internal
 *  - null            when the caches are still pending (statusGroup = undefined) OR when the
 *                    current route is not a `/projects/:id` detail — in both cases the Rail
 *                    falls back to its URL-based NavLink `isActive` logic.
 *
 * Only `/projects/<id>` (with any optional trailing `/tab`) qualifies — the index `/projects`
 * never triggers the override so the Projects nav item stays active there as usual.
 */
export function deriveRailActiveOverride(
  pathname: string,
  statusGroup: ProjectStatusGroup | undefined,
): 'salesPipeline' | 'projects' | null {
  // Must be a /projects/:id detail route (not the index).
  if (!pathname.startsWith('/projects/')) return null;
  const segment = pathname.slice('/projects/'.length).split('/')[0];
  if (!segment) return null; // bare /projects/ with no id

  // Caches still resolving → no override; let NavLink URL-matching stand.
  if (!statusGroup) return null;

  if (statusGroup === 'pipeline' || statusGroup === 'lost') return 'salesPipeline';
  return 'projects'; // onHand | internal
}

/**
 * Resolves a detail route's record name from the cached index lists (the same
 * lists the ⌘K palette indexes) — the breadcrumb's `recordLabel` source. Pure:
 * it reads the passed-in lists, never a query. Returns the human title, or
 * `undefined` when the path is not a detail route or the record is not yet
 * cached (a cold deep-link) — never the raw URL id (fixes M3/M4).
 */
export function recordLabelForPath(
  pathname: string,
  lists: RecordLists,
): string | undefined {
  const idFrom = (prefix: string): string | undefined => routeIdFrom(pathname, prefix);

  const project = projectIdentityForPath(pathname, lists);
  if (project) return projectDisplayName(project);

  const workOrderId = idFrom('/work-orders');
  if (workOrderId) {
    const order = lists.workOrders?.find((item) => item.id === workOrderId);
    return order?.wo_number ?? order?.title;
  }

  const procurementId = idFrom('/procurement');
  if (procurementId) return lists.procurements?.find((p) => p.id === procurementId)?.title;

  // CW-4a: an incident's human label is its `type` (no title column).
  const incidentId = idFrom('/incidents');
  if (incidentId) return lists.incidents?.find((i) => i.id === incidentId)?.type;

  // CW-4b: a company's label is its `name`, a contact's is its `full_name`.
  const companyId = idFrom('/companies');
  if (companyId) return lists.companies?.find((c) => c.id === companyId)?.name;

  const contactId = idFrom('/contacts');
  if (contactId) return lists.contacts?.find((c) => c.id === contactId)?.full_name;

  // #526: a meeting's label is its `title`.
  const meetingId = idFrom('/meetings');
  if (meetingId) return lists.meetings?.find((m) => m.id === meetingId)?.title;

  // Expense detail breadcrumb uses its human-facing claim number, then its title.
  const expenseId = idFrom('/expenses');
  if (expenseId) {
    const claim = lists.expenses?.find((item) => item.id === expenseId);
    return claim?.claim_number || claim?.title || undefined;
  }

  const equipmentAssetId = idFrom('/equipment/assets');
  if (equipmentAssetId) return lists.equipmentAssets?.find((a) => a.id === equipmentAssetId)?.name;

  const personId = idFrom('/equipment/people');
  if (personId) return lists.people?.find((p) => p.id === personId)?.name;

  const imprestFloatId = idFrom('/imprest');
  if (imprestFloatId) return lists.imprestFloats?.find((f) => f.id === imprestFloatId)?.name;

  // I3: user views — resolve view name from the useUserViews() cache (FR-VR-082).
  const viewId = idFrom('/views');
  if (viewId) return lists.userViews?.find((v) => v.id === viewId)?.name;

  const stockDocumentId = idFrom('/stock/documents');
  if (stockDocumentId) return lists.stockDocuments?.find((d) => d.id === stockDocumentId)?.number;

  const materialRequestId = idFrom('/material-requests');
  if (materialRequestId) return lists.materialRequests?.find((r) => r.id === materialRequestId)?.number;

  const siteReportId = idFrom('/site-reports');
  if (siteReportId) return lists.siteReports?.find((r) => r.id === siteReportId)?.label;

  const taskId = idFrom('/tasks');
  if (taskId) return lists.tasks?.find((item) => item.id === taskId)?.name;

  return undefined;
}

/** Segment after the module prefix, dropping any trailing `/budget` etc. */
function routeIdFrom(pathname: string, prefix: string): string | undefined {
  if (!pathname.startsWith(`${prefix}/`)) return undefined;
  return pathname.slice(prefix.length + 1).split('/')[0] || undefined;
}

function projectIdentityForPath(pathname: string, lists: RecordLists) {
  // Model B (ADR-0020): /projects/:id is the canonical route for EVERY stage. An on-hand /
  // internal record is in the active projects list; a pre-win / lost record is in the
  // pipeline (opportunities) list only — fall back to it so the crumb resolves either way.
  const projectId = routeIdFrom(pathname, '/projects');
  if (projectId) return lists.projects?.find((p) => p.id === projectId) ?? lists.opportunities?.find((o) => o.id === projectId);
  const salesId = routeIdFrom(pathname, '/sales');
  if (salesId) return lists.opportunities?.find((o) => o.id === salesId);
  return undefined;
}

/** Contractual project title for hover disclosure on project and pipeline detail crumbs. */
export function recordContractualNameForPath(pathname: string, lists: RecordLists): string | undefined {
  return projectIdentityForPath(pathname, lists)?.name;
}

/**
 * Resolves the agent's route entity from the same shell-level caches that make
 * the breadcrumb visible. This lets an immediate Assistant turn carry context
 * while the lazy detail-page chunk is still showing its loading fallback.
 */
export function agentEntityForPath(
  pathname: string,
  lists: RecordLists,
): RunContext['entity'] {
  const routes: Array<{ prefix: string; type: string }> = [
    { prefix: '/projects', type: 'project' },
    { prefix: '/procurement', type: 'procurement_case' },
    { prefix: '/companies', type: 'company' },
    { prefix: '/contacts', type: 'contact' },
  ];

  for (const route of routes) {
    if (!pathname.startsWith(`${route.prefix}/`)) continue;
    const id = pathname.slice(route.prefix.length + 1).split('/')[0];
    const label = recordLabelForPath(pathname, lists);
    // The route identity is synchronous and sufficient for server-side
    // caller-JWT/RLS grounding. Use the opaque id as an invisible temporary
    // label until the authorized cache supplies the human label.
    if (id) return { type: route.type, id, label: label ?? id };
  }

  return undefined;
}

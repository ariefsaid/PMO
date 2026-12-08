import { UserRole } from '@/types';
import type { ModuleDef } from './routeMatch';
import type { Action, Entity } from '@/src/auth/policy';
import type { OrgFeatureKey } from '@/src/lib/features';
import type { NavigationGroup } from './navigationOrder';

/**
 * #2986: the one navigation registry. The rail (`ALL_ITEMS`), the phone bar, the ⌘K palette
 * (`MODULES`), the breadcrumb and the canonical order (`NAVIGATION_ORDER`) are all derived from
 * this list, so a destination added here appears in every menu at once.
 *
 * The order of the list IS the navigation order. Role, feature and permission gates only remove
 * entries; they never reorder them. `scripts/check-module-completeness.mjs` parses this list by the
 * `NAV_REGISTRY` name, so keep `path`, `placement`, `feature` and `unlessFeature` as string literals.
 */

/** Where the entry sits: a rail group, `top` (the unheaded entries), or `foot` (Administration, outside the rail list). */
export type NavPlacement = NavigationGroup | 'top' | 'foot';
export const NAV_PLACEMENTS: readonly NavPlacement[] = ['top', 'Sales', 'Delivery', 'HR', 'Finance', 'My work', 'foot'];

/** Who the entry is for. `everyone` is every role, and the palette then reads it as ungated. */
export type NavAudience = 'everyone' | readonly UserRole[];

export interface NavEntry {
  path: string;
  module: string;
  icon: ModuleDef['icon'];
  /** English source; every menu translates `labelKey` at render. */
  label: string;
  labelKey: string;
  placement: NavPlacement;
  audience: NavAudience;
  /** Detail route pattern (record drill) and the param name carrying the id. */
  detail?: { pattern: string; param: string };
  /** The organisation entitlement that must be on (ops-admin-surface S6, FR-ENT-005). Core modules carry none. */
  feature?: OrgFeatureKey;
  /** Show only while this entitlement is OFF (its job is done elsewhere when it is on). */
  unlessFeature?: OrgFeatureKey;
  /** Finance destinations require both the signed-in role and the previewed role. */
  realRoleOnly?: boolean;
  /** Walk G9: the page's own `can()` gate; the rail offers the entry only when it admits the reader. */
  permission?: [Action, Entity];
  /** The palette checks `permission` too. Without this flag only the rail checks it (behaviour kept as it was before #2986). */
  paletteChecksPermission?: boolean;
}

const ALL_ROLES: readonly UserRole[] = [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin];
const MASTER_DATA: readonly UserRole[] = [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin];
const MONEY: readonly UserRole[] = [UserRole.Executive, UserRole.Finance, UserRole.Admin];

export const audienceRoles = (audience: NavAudience): readonly UserRole[] => (audience === 'everyone' ? ALL_ROLES : audience);

export const NAV_REGISTRY: readonly NavEntry[] = [
  // Exec·PM·Finance·Admin always; any other role when it can decide something (`useApprovalsEntryOffered`).
  { path: '/approvals', module: 'approvals', icon: 'approvals', label: 'Approvals', labelKey: 'shell.nav.approvals', placement: 'top', audience: MASTER_DATA },
  { path: '/', module: 'dashboard', icon: 'dashboard', label: 'Dashboard', labelKey: 'shell.nav.dashboard', placement: 'top', audience: 'everyone' },
  // Engineer has no Sales or CRM navigation (rbac-visibility §C, §D).
  { path: '/sales', module: 'sales', icon: 'funnel', label: 'Sales Pipeline', labelKey: 'shell.nav.sales', placement: 'Sales', feature: 'sales_pipeline', audience: MASTER_DATA,
    detail: { pattern: '/sales/:opportunityId', param: 'opportunityId' } },
  { path: '/companies', module: 'companies', icon: 'companies', label: 'Companies', labelKey: 'shell.nav.companies', placement: 'Sales', feature: 'crm', audience: MASTER_DATA,
    detail: { pattern: '/companies/:companyId', param: 'companyId' } },
  { path: '/contacts', module: 'contacts', icon: 'contacts', label: 'Contacts', labelKey: 'shell.nav.contacts', placement: 'Sales', feature: 'crm', audience: MASTER_DATA,
    detail: { pattern: '/contacts/:contactId', param: 'contactId' } },
  { path: '/projects', module: 'projects', icon: 'projects', label: 'Projects', labelKey: 'shell.nav.projects', placement: 'Delivery', audience: 'everyone',
    detail: { pattern: '/projects/:projectId', param: 'projectId' } },
  // The work orders the reader may see, across projects (reads are RLS-scoped).
  { path: '/work-orders', module: 'work-orders', icon: 'doc', label: 'Orders', labelKey: 'terms.clientWorkOrder', placement: 'Delivery', audience: 'everyone',
    detail: { pattern: '/work-orders/:id', param: 'id' } },
  // Requesters open their own purchases, so the Engineer has the entry too.
  { path: '/procurement', module: 'procurement', icon: 'procurement', label: 'Procurement', labelKey: 'shell.nav.procurement', placement: 'Delivery', feature: 'procurement', audience: ALL_ROLES,
    detail: { pattern: '/procurement/:procurementId', param: 'procurementId' } },
  { path: '/stock', module: 'stock', icon: 'inbox', label: 'Stock', labelKey: 'shell.nav.stock', placement: 'Delivery', feature: 'stock', audience: 'everyone',
    detail: { pattern: '/stock/documents/:documentId', param: 'documentId' } },
  // #1519: every member logs equipment usage; the Assets and approvals views gate by role inside the page.
  { path: '/equipment', module: 'equipment', icon: 'equipment', label: 'Equipment', labelKey: 'equipment:nav.equipment', placement: 'Delivery', audience: 'everyone',
    detail: { pattern: '/equipment/assets/:assetId', param: 'assetId' } },
  { path: '/equipment/assets', module: 'equipment-assets', icon: 'folder', label: 'Equipment assets', labelKey: 'equipment:nav.assets', placement: 'Delivery', audience: 'everyone',
    detail: { pattern: '/equipment/assets/:assetId', param: 'assetId' } },
  // The rail shows it only where the organisation switched the safety module on (`safetyEnabled`).
  { path: '/safety', module: 'safety', icon: 'circle-check', label: 'Safety summary', labelKey: 'safety:summary.title', placement: 'Delivery', audience: 'everyone' },
  // #1522: every member reads site reports; entry and validation gate inside the pages.
  { path: '/site-reports', module: 'site-reports', icon: 'reports', label: 'Site reports', labelKey: 'siteReport:nav', placement: 'Delivery', audience: 'everyone',
    detail: { pattern: '/site-reports/:reportId', param: 'reportId' } },
  // #3275: the HR group. Leave and Clearance show only where the organisation switched them on.
  { path: '/people', module: 'people', icon: 'user', label: 'People', labelKey: 'administration:people.navLabel', placement: 'HR', audience: 'everyone' },
  { path: '/crews', module: 'crews', icon: 'grid', label: 'Crews', labelKey: 'crews:nav.crews', placement: 'HR', audience: 'everyone' },
  { path: '/leave', module: 'leave', icon: 'clock', label: 'Leave', labelKey: 'crews:leave.title', placement: 'HR', audience: 'everyone' },
  { path: '/clearance', module: 'clearance', icon: 'lock', label: 'Clearance', labelKey: 'administration:clearance.navLabel', placement: 'HR', audience: ALL_ROLES,
    permission: ['view', 'personClearance'] },
  { path: '/expiring-documents', module: 'expiring-documents', icon: 'bell', label: 'Expiring documents', labelKey: 'equipment:nav.expiring', placement: 'HR', audience: 'everyone' },
  // Without CRM, PM and Finance keep their supplier doorway in the Delivery group.
  { path: '/companies?type=Vendor', module: 'vendors', icon: 'companies', label: 'Suppliers', labelKey: 'shell.nav.vendors', placement: 'Delivery', unlessFeature: 'crm',
    audience: [UserRole.ProjectManager, UserRole.Finance, UserRole.Admin] },
  // Any member may file an incident (rbac-visibility §A/§G).
  { path: '/incidents', module: 'incidents', icon: 'alert', label: 'Incidents', labelKey: 'shell.nav.incidents', placement: 'Delivery', feature: 'incidents', audience: 'everyone',
    detail: { pattern: '/incidents/:incidentId', param: 'incidentId' } },
  // #526: any member may minute a meeting (OD-MTG-1); reads are RLS-scoped.
  { path: '/meetings', module: 'meetings', icon: 'meetings', label: 'Meetings', labelKey: 'shell.nav.meetings', placement: 'Delivery', audience: 'everyone',
    detail: { pattern: '/meetings/:meetingId', param: 'meetingId' } },
  { path: '/calendar', module: 'calendar', icon: 'cal', label: 'Calendar', labelKey: 'shell.nav.calendar', placement: 'Delivery', audience: 'everyone' },
  // Finance: OD-NAR-2 (#784) — with no explicit org_features row the revenue entitlement follows revenue
  // ownership (resolved in useOrgFeatures).
  { path: '/finance', module: 'finance', icon: 'dollar', label: 'Finance', labelKey: 'financeHub:hub.title', placement: 'Finance', realRoleOnly: true, audience: MONEY,
    permission: ['view', 'finance'] },
  { path: '/finance/billing-board', module: 'finance-billing-board', icon: 'cols', label: 'Billing board', labelKey: 'finance:billingBoard.title', placement: 'Finance', feature: 'revenue',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'billingWork'] },
  // 2875: the Project Control Manager and Lead Engineer open the billing plan; `can()` admits only a holder.
  { path: '/finance/billing-plan', module: 'finance-billing-plan', icon: 'cols', label: 'Billing plan', labelKey: 'finance:billingPlan.title', placement: 'Finance', feature: 'revenue',
    audience: [UserRole.ProjectManager, UserRole.Engineer], permission: ['view', 'billingPlan'], paletteChecksPermission: true },
  { path: '/finance/receivables', module: 'finance-receivables', icon: 'invoices', label: 'Receivables', labelKey: 'financeHub:hub.receivables', placement: 'Finance', feature: 'revenue',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'finance'] },
  { path: '/finance/payables', module: 'finance-payables', icon: 'payments', label: 'Payables', labelKey: 'financeHub:hub.payables', placement: 'Finance', feature: 'procurement',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'finance'] },
  { path: '/finance/reports', module: 'finance-reports', icon: 'chart-column', label: 'Reports', labelKey: 'financeHub:hub.reports', placement: 'Finance', feature: 'management_pack',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'finance'] },
  { path: '/finance/statements', module: 'finance-statements', icon: 'statements', label: 'Statements', labelKey: 'financeHub:hub.statements', placement: 'Finance', feature: 'financial_statements',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'financialStatements'] },
  // #895 manual journals: the Finance desk, role-gated, no entitlement.
  { path: '/journals', module: 'journals', icon: 'table', label: 'Journals', labelKey: 'journals:nav.journals', placement: 'Finance', realRoleOnly: true, audience: MONEY,
    permission: ['view', 'journal'] },
  // Finance is left out of the timesheet desk.
  { path: '/timesheets', module: 'timesheets', icon: 'clock', label: 'Timesheets', labelKey: 'shell.nav.timesheets', placement: 'My work', feature: 'timesheets',
    audience: [UserRole.Executive, UserRole.ProjectManager, UserRole.Engineer, UserRole.Admin] },
  // #775: every member files their own claims; RLS scopes reads.
  { path: '/expenses', module: 'expenses', icon: 'expenses', label: 'Expenses', labelKey: 'shell.nav.expenses', placement: 'My work', audience: 'everyone',
    detail: { pattern: '/expenses/:claimId', param: 'claimId' } },
  // #1515: floats are visible to approval rank; Engineers see none.
  { path: '/imprest', module: 'imprest', icon: 'site-cash', label: 'Site cash', labelKey: 'imprest:nav.siteCash', placement: 'My work', feature: 'imprest', audience: MASTER_DATA,
    detail: { pattern: '/imprest/:floatId', param: 'floatId' }, permission: ['view', 'imprestFloat'] },
  // #2524: every member raises a request; RLS scopes reads.
  { path: '/material-requests', module: 'materialRequests', icon: 'file', label: 'Material requests', labelKey: 'materialRequests:nav.materialRequests', placement: 'My work', audience: 'everyone',
    detail: { pattern: '/material-requests/:requestId', param: 'requestId' } },
  // UXS-007: the assignee-scoped personal doorway; Executive navigation is unchanged.
  { path: '/my-tasks', module: 'my-tasks', icon: 'clipboard-check', label: 'My Tasks', labelKey: 'shell.nav.myTasks', placement: 'My work',
    audience: [UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  { path: '/views', module: 'views', icon: 'views', label: 'My Views', labelKey: 'shell.rail.myViews', placement: 'top', feature: 'user_views', audience: 'everyone' },
  // The rail shows Administration in its foot, not in the list.
  { path: '/administration', module: 'administration', icon: 'admin', label: 'Administration', labelKey: 'shell.nav.administration', placement: 'foot',
    audience: [UserRole.Executive, UserRole.Finance, UserRole.Admin, UserRole.ProjectManager] },
];

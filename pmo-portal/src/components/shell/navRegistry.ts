import { UserRole } from '@/types';
import type { ModuleDef } from './routeMatch';
import { APPROVER_ROLES, type Action, type Entity } from '@/src/auth/policy';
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
  /** Child destinations of the Administration item. */
  sections?: typeof ADMINISTRATION_ENTRIES;
}

const ALL_ROLES: readonly UserRole[] = [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin];
const MASTER_DATA: readonly UserRole[] = [UserRole.Executive, UserRole.ProjectManager, UserRole.Finance, UserRole.Admin];
const APPROVERS = APPROVER_ROLES as readonly UserRole[];
const MONEY: readonly UserRole[] = [UserRole.Executive, UserRole.Finance, UserRole.Admin];

export const audienceRoles = (audience: NavAudience): readonly UserRole[] => (audience === 'everyone' ? ALL_ROLES : audience);

const MATERIAL_REQUEST_SECTION_LABEL = 'Material requests';
const SETUP_WORKFLOWS_SECTION_LABEL = 'Work order import and opening balances';

/** Administration sections keep their mobile order here; group controls the desktop order. */
const ADMINISTRATION_ENTRIES = [
  { id: 'users', label: 'Users', labelKey: 'admin.nav.users', group: 'access', audience: 'organization' },
  { id: 'people', label: 'People', labelKey: 'shell.nav.people', group: 'access', audience: 'people' },
  { id: 'document-types', label: 'Document types', labelKey: 'administration:documentTypesNav', group: 'access', audience: 'people', financeRequiresPeople: true },
  { id: 'email-notifications', label: 'Email notifications', labelKey: 'emailNotifications:title', group: 'connections', audience: 'organization' },
  { id: 'integrations', label: 'Organization integrations', labelKey: 'admin.nav.integrations', group: 'connections', audience: 'organization' },
  { id: 'setup-workflows', label: SETUP_WORKFLOWS_SECTION_LABEL, labelKey: 'administration:setupWorkflows.title', group: 'setup', audience: 'organization' },
  { id: 'purchase-types', label: 'Purchase types', labelKey: 'administration:adminShell.workLinks.purchaseTypes', group: 'setup', audience: 'organization' },
  { id: 'material-requests', label: MATERIAL_REQUEST_SECTION_LABEL, labelKey: 'administration:adminShell.workLinks.materialRequests', group: 'setup', audience: 'organization' },
  { id: 'stock-transfers', label: 'Stock transfers and reservations', labelKey: 'administration:stockTransfers.title', group: 'setup', audience: 'organization' },
  { id: 'stock-receiving', label: 'Order-based receiving', labelKey: 'administration:stockReceiving.title', group: 'setup', audience: 'organization' },
  { id: 'leave-phone', label: 'Leave and phone check-in', labelKey: 'administration:peopleSite.leavePhone', group: 'setup', audience: 'organization' },
  { id: 'site-clearance', label: 'Site clearance', labelKey: 'administration:peopleSite.clearance', group: 'setup', audience: 'organization' },
  { id: 'quantity-limit', label: 'Quantity change limit', labelKey: 'administration:peopleSite.quantityLimit', group: 'setup', audience: 'organization' },
  { id: 'equipment-plan', label: 'Monthly equipment plan', labelKey: 'administration:adminShell.workLinks.equipmentPlan', group: 'setup', audience: 'organization' },
  { id: 'equipment-targets', label: 'Equipment targets', labelKey: 'administration:adminShell.workLinks.equipmentTargets', group: 'setup', audience: 'organization' },
  { id: 'modules', label: 'Modules', labelKey: 'administration:admin.modulesNav', group: 'setup', audience: 'organization' },
  { id: 'accounting', label: 'Accounting setup', labelKey: 'admin.nav.accounting', group: 'setup', audience: 'organization' },
  { id: 'projects', label: 'Project setup', labelKey: 'admin.nav.projects', group: 'setup', audience: 'organization' },
  { id: 'task-templates', label: 'Task templates', labelKey: 'administration:taskTemplatesNav', group: 'setup', audience: 'organization', navPermission: 'taskTemplates' },
  { id: 'plan', label: 'Your plan', labelKey: 'plans:yourPlan.navLabel', group: 'plan', audience: 'organization', navPermission: 'plan' },
  { id: 'credits', label: 'Credits', labelKey: 'admin.nav.credits', group: 'plan', audience: 'organization' },
  { id: 'terminology', label: 'Terminology', labelKey: 'administration:terminology.nav', group: 'setup', audience: 'organization' },
  { id: 'document-categories', label: 'Document categories', labelKey: 'administration:documentCategories.nav', group: 'setup', audience: 'organization', navPermission: 'documentCategories', gate: 'documentCategories' },
  { id: 'exchange-rates', label: 'Exchange rates', labelKey: 'admin.nav.exchangeRates', group: 'setup', audience: 'finance', navPermission: 'fx', gate: 'fx' },
  { id: 'labour-cost', label: 'Labour cost', labelKey: 'administration:labourCost.title', group: 'setup', audience: 'finance', navPermission: 'labourCost', gate: 'labourCost' },
  // The card of Project setup on its own page, for Finance: an Admin finds it in Project setup.
  { id: 'fuel-price', label: 'Fuel price', labelKey: 'administration:fuelPrice.title', group: 'setup', audience: 'finance', navPermission: 'fuelPrice', gate: 'fuelPrice' },
  { id: 'cost-attribution', label: 'Cost attribution', labelKey: 'costAttribution:title', group: 'setup', audience: 'finance', navPermission: 'costAttribution' },
  { id: 'scheduled-reports', label: 'Scheduled reports', labelKey: 'emailNotifications:scheduled.title', group: 'connections', audience: 'scheduled', navPermission: 'scheduledReports', gate: 'scheduledReports' },
  { id: 'usage', label: 'Usage', labelKey: 'admin.nav.usage', group: 'platform', audience: 'operator' },
  { id: 'features', label: 'Features', labelKey: 'admin.nav.features', group: 'platform', audience: 'operator' },
] as const;

export type AdministrationSection = typeof ADMINISTRATION_ENTRIES[number]['id'];
export type AdministrationNavGroup = typeof ADMINISTRATION_ENTRIES[number]['group'];

export interface AdministrationAccess {
  isAdminViewer: boolean;
  isFinance: boolean;
  isOperator: boolean;
  canViewPeople: boolean;
  canFx: boolean;
  canManageCostAttribution: boolean;
  canViewLabourCost: boolean;
  canManageFuelPrice: boolean;
  canManageDocumentCategories: boolean;
  canManageTaskTemplates: boolean;
  canManageScheduledReports: boolean;
}

/** The existing section menu rules, including the distinct Finance and Operator views. */
export function administrationNavigationSections(access: AdministrationAccess): AdministrationSection[] {
  return ADMINISTRATION_SECTIONS.filter((entry) => {
    if (entry.audience === 'operator') return false;
    if (access.isFinance) {
      if (entry.audience === 'people') return !('financeRequiresPeople' in entry) || access.canViewPeople;
      if (entry.audience !== 'finance') return false;
      if (entry.navPermission === 'labourCost') return access.canViewLabourCost;
      if (entry.navPermission === 'fuelPrice') return access.canManageFuelPrice;
      return entry.navPermission !== 'costAttribution' || access.canManageCostAttribution;
    }
    if (!access.isAdminViewer && !access.isOperator) {
      return entry.audience === 'people' || (entry.audience === 'scheduled' && access.canManageScheduledReports);
    }
    if (!('navPermission' in entry)) return true;
    switch (entry.navPermission) {
      case 'fx': return access.canFx;
      case 'costAttribution': return access.isAdminViewer || access.canManageCostAttribution;
      case 'labourCost': return access.canViewLabourCost;
      case 'fuelPrice': return false;
      case 'documentCategories': return access.canManageDocumentCategories;
      case 'taskTemplates': return access.canManageTaskTemplates;
      case 'scheduledReports': return access.canManageScheduledReports;
      case 'plan': return access.isAdminViewer || access.isOperator;
    }
  }).map(({ id }) => id);
}

/** Entry to the shell is separate from the section's own gate. */
export function canEnterAdministrationSection(section: AdministrationSection, access: AdministrationAccess): boolean {
  const entry = ADMINISTRATION_SECTIONS.find((candidate) => candidate.id === section);
  if (!entry) return false;
  return access.isAdminViewer || access.isOperator ||
    (entry.audience === 'people' && access.canViewPeople) ||
    (entry.audience === 'scheduled' && access.canManageScheduledReports) ||
    (access.isFinance && 'navPermission' in entry && entry.navPermission === 'fx' && access.canFx) ||
    (access.isFinance && 'navPermission' in entry && entry.navPermission === 'labourCost' && access.canViewLabourCost) ||
    (access.isFinance && 'navPermission' in entry && entry.navPermission === 'fuelPrice' && access.canManageFuelPrice) ||
    (access.isFinance && 'navPermission' in entry && entry.navPermission === 'costAttribution' && access.canManageCostAttribution);
}

/** Direct routes with breadcrumb titles that do not appear in the app menus. */
export const PLACEHOLDER_ROUTES = [
  { path: '/quantity-changes', label: 'Quantity change requests', labelKey: 'quantityChanges:title' },
  { path: '/settings/profile', label: 'Profile & preferences', labelKey: 'shell.nav.profileSettings' },
  { path: '/reports', label: 'Reports', labelKey: 'shell.nav.financeReports' },
  { path: '/integrations', label: 'My integrations', labelKey: 'shell.nav.integrations' },
  { path: '/sales-invoices', label: 'Sales Invoices', labelKey: 'shell.nav.salesInvoices' },
  { path: '/incoming-payments', label: 'Incoming Payments', labelKey: 'shell.nav.incomingPayments' },
  { path: '/revenue-by-project', label: 'Revenue by Project', labelKey: 'shell.nav.revenueByProject' },
  { path: '/home', label: 'Home', labelKey: 'dashboard:hub.company.title' },
] as const;

export const NAV_REGISTRY: readonly NavEntry[] = [
  // Exec·PM·Finance·Admin always; any other role when it can decide something (`useApprovalsEntryOffered`).
  { path: '/approvals', module: 'approvals', icon: 'approvals', label: 'Approvals', labelKey: 'shell.nav.approvals', placement: 'top', audience: APPROVERS },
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
  { path: '/equipment', module: 'equipment', icon: 'equipment', label: 'Equipment', labelKey: 'shell.nav.equipment', placement: 'Delivery', audience: 'everyone',
    detail: { pattern: '/equipment/assets/:assetId', param: 'assetId' } },
  { path: '/equipment/assets', module: 'equipment-assets', icon: 'folder', label: 'Equipment assets', labelKey: 'shell.nav.equipmentAssets', placement: 'Delivery', audience: 'everyone',
    detail: { pattern: '/equipment/assets/:assetId', param: 'assetId' } },
  // The rail shows it only where the organisation switched the safety module on (`safetyEnabled`).
  { path: '/safety', module: 'safety', icon: 'circle-check', label: 'Safety summary', labelKey: 'shell.nav.safety', placement: 'Delivery', audience: 'everyone' },
  // #1522: every member reads site reports; entry and validation gate inside the pages.
  { path: '/site-reports', module: 'site-reports', icon: 'reports', label: 'Site reports', labelKey: 'shell.nav.siteReports', placement: 'Delivery', audience: 'everyone',
    detail: { pattern: '/site-reports/:reportId', param: 'reportId' } },
  // #3953: daily sales sits below Site reports. Every member may open it; the server decides who sees money.
  { path: '/daily-sales', module: 'daily-sales', icon: 'cards', label: 'Daily sales', labelKey: 'shell.nav.dailySales', placement: 'Delivery', audience: 'everyone' },
  // Daily profit sits below Daily sales. Two job roles read it at any access level, so the permission decides and not the audience.
  { path: '/daily-profit', module: 'daily-profit', icon: 'trending-up', label: 'Daily profit', labelKey: 'shell.nav.dailyProfit', placement: 'Delivery', audience: 'everyone',
    permission: ['view', 'dailyProfit'], paletteChecksPermission: true },
  // #3275: the HR group. Leave and Clearance show only where the organisation switched them on.
  { path: '/people', module: 'people', icon: 'user', label: 'People', labelKey: 'shell.nav.people', placement: 'HR', audience: 'everyone',
    detail: { pattern: '/people/:personId', param: 'personId' } },
  { path: '/crews', module: 'crews', icon: 'grid', label: 'Crews', labelKey: 'shell.nav.crews', placement: 'HR', audience: 'everyone' },
  { path: '/leave', module: 'leave', icon: 'clock', label: 'Leave', labelKey: 'shell.nav.leave', placement: 'HR', audience: 'everyone' },
  { path: '/clearance', module: 'clearance', icon: 'lock', label: 'Clearance', labelKey: 'shell.nav.clearance', placement: 'HR', audience: ALL_ROLES,
    permission: ['view', 'personClearance'] },
  { path: '/expiring-documents', module: 'expiring-documents', icon: 'bell', label: 'Expiring documents', labelKey: 'shell.nav.expiringDocuments', placement: 'HR', audience: 'everyone' },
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
  { path: '/finance', module: 'finance', icon: 'dollar', label: 'Finance', labelKey: 'shell.nav.finance', placement: 'Finance', realRoleOnly: true, audience: MONEY,
    permission: ['view', 'finance'] },
  { path: '/finance/billing-board', module: 'finance-billing-board', icon: 'cols', label: 'Billing board', labelKey: 'shell.nav.billingBoard', placement: 'Finance', feature: 'revenue',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'billingWork'] },
  // 2875: the Project Control Manager and Lead Engineer open the billing plan; `can()` admits only a holder.
  { path: '/finance/billing-plan', module: 'finance-billing-plan', icon: 'cols', label: 'Billing plan', labelKey: 'shell.nav.billingPlan', placement: 'Finance', feature: 'revenue',
    audience: [UserRole.ProjectManager, UserRole.Engineer], permission: ['view', 'billingPlan'], paletteChecksPermission: true },
  { path: '/finance/receivables', module: 'finance-receivables', icon: 'invoices', label: 'Receivables', labelKey: 'shell.nav.receivables', placement: 'Finance', feature: 'revenue',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'finance'] },
  { path: '/finance/payables', module: 'finance-payables', icon: 'payments', label: 'Payables', labelKey: 'shell.nav.payables', placement: 'Finance', feature: 'procurement',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'finance'] },
  { path: '/finance/payment-lists', module: 'finance-payment-lists', icon: 'clipboard-check', label: 'Payment lists', labelKey: 'shell.nav.paymentLists', placement: 'Finance', feature: 'procurement',
    realRoleOnly: true, audience: MONEY, detail: { pattern: '/finance/payment-lists/:id', param: 'id' }, permission: ['view', 'paymentList'] },
  { path: '/finance/reports', module: 'finance-reports', icon: 'chart-column', label: 'Reports', labelKey: 'shell.nav.financeReports', placement: 'Finance', feature: 'management_pack',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'finance'] },
  { path: '/finance/statements', module: 'finance-statements', icon: 'statements', label: 'Statements', labelKey: 'shell.nav.statements', placement: 'Finance', feature: 'financial_statements',
    realRoleOnly: true, audience: MONEY, permission: ['view', 'financialStatements'] },
  // #895 manual journals: the Finance desk, role-gated, no entitlement.
  { path: '/journals', module: 'journals', icon: 'table', label: 'Journals', labelKey: 'shell.nav.journals', placement: 'Finance', realRoleOnly: true, audience: MONEY,
    permission: ['view', 'journal'] },
  // Finance is left out of the timesheet desk.
  { path: '/timesheets', module: 'timesheets', icon: 'clock', label: 'Timesheets', labelKey: 'shell.nav.timesheets', placement: 'My work', feature: 'timesheets',
    audience: [UserRole.Executive, UserRole.ProjectManager, UserRole.Engineer, UserRole.Admin] },
  // #775: every member files their own claims; RLS scopes reads.
  { path: '/expenses', module: 'expenses', icon: 'expenses', label: 'Expenses', labelKey: 'shell.nav.expenses', placement: 'My work', audience: 'everyone',
    detail: { pattern: '/expenses/:claimId', param: 'claimId' } },
  // In the menu only while the organisation switched payment requests on. Every full account asks; RLS scopes reads.
  { path: '/payment-requests', module: 'payment-requests', icon: 'invoices', label: 'Payment requests', labelKey: 'shell.nav.paymentRequests', placement: 'My work', feature: 'procurement', audience: 'everyone',
    detail: { pattern: '/payment-requests/:id', param: 'id' }, permission: ['view', 'paymentRequest'] },
  // #1515: floats are visible to approval rank; Engineers see none.
  { path: '/imprest', module: 'imprest', icon: 'site-cash', label: 'Site cash', labelKey: 'shell.nav.siteCash', placement: 'My work', feature: 'imprest', audience: MASTER_DATA,
    detail: { pattern: '/imprest/:floatId', param: 'floatId' }, permission: ['view', 'imprestFloat'] },
  // #2524: every member raises a request; RLS scopes reads.
  { path: '/material-requests', module: 'materialRequests', icon: 'file', label: 'Material requests', labelKey: 'shell.nav.materialRequests', placement: 'My work', audience: 'everyone',
    detail: { pattern: '/material-requests/:requestId', param: 'requestId' } },
  // UXS-007: the assignee-scoped personal doorway; Executive navigation is unchanged.
  { path: '/my-tasks', module: 'my-tasks', icon: 'clipboard-check', label: 'My Tasks', labelKey: 'shell.nav.myTasks', placement: 'My work',
    audience: [UserRole.ProjectManager, UserRole.Finance, UserRole.Engineer, UserRole.Admin] },
  { path: '/views', module: 'views', icon: 'views', label: 'My Views', labelKey: 'shell.rail.myViews', placement: 'top', feature: 'user_views', audience: 'everyone' },
  // The rail shows Administration in its foot, not in the list.
  { path: '/administration', module: 'administration', icon: 'admin', label: 'Administration', labelKey: 'shell.nav.administration', placement: 'foot',
    audience: [UserRole.Executive, UserRole.Finance, UserRole.Admin, UserRole.ProjectManager], sections: ADMINISTRATION_ENTRIES },
];

/** Administration sections are children of the Administration navigation item. */
export const ADMINISTRATION_SECTIONS = NAV_REGISTRY.find((entry) => entry.module === 'administration')!.sections!;

/** Breadcrumb-only Administration destinations, including a compatibility route. */
export const ADMINISTRATION_BREADCRUMB_ROUTES = [
  ...ADMINISTRATION_SECTIONS,
  { id: 'clearance', label: 'Clearance', labelKey: 'shell.nav.clearance' },
  { id: 'all-settings', label: 'All settings', labelKey: 'allSettings.title' },
] as const;

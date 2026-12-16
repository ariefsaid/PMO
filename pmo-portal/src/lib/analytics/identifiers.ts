/**
 * Finite analytics identifiers taken from existing app call sites. Event properties must not
 * accept a query, record value or other caller-provided string merely because it looks slug-shaped.
 */
export const SEARCH_SURFACE_MODULES = {
  'billing-board': 'finance',
  'command-palette': 'shell',
  'purchase-order-picker': ['procurement'],
  'app-user-picker': ['people', 'timesheets'],
  'company-picker': ['companies', 'contacts', 'projects'],
  'contact-picker': 'companies',
  'contract-line-picker': ['procurement', 'workOrders'],
  'crew-picker': 'crews',
  'crew-work-order-picker': 'workOrders',
  'customer-picker': ['incomingPayments', 'salesInvoices'],
  'discipline-picker': 'workOrders',
  'document-picker': 'billing',
  'equipment-asset-picker': ['equipment', 'workOrders'],
  'equipment-picker': 'equipment',
  'erp-account-picker': 'administration',
  'erp-company-picker': 'administration',
  'erp-item-picker': ['administration', 'procurement', 'projects', 'salesInvoices', 'workOrders'],
  'erp-project-picker': 'administration',
  'erp-record-picker': 'administration',
  'expense-float-picker': 'expenses',
  'issue-line-picker': 'stock',
  'job-role-picker': 'administration',
  'material-item-picker': 'stock',
  'odoo-analytic-plan-picker': 'administration',
  'odoo-cost-account-picker': 'administration',
  'odoo-desk-journal-picker': 'administration',
  'order-filter-picker': 'workOrders',
  'person-picker': ['administration', 'approvals', 'crews', 'imprest', 'incidents', 'material-requests', 'meetings', 'people', 'projects', 'safety', 'stock', 'tasks', 'time_and_materials', 'workOrders'],
  'pipeline-stage-picker': 'sales',
  'project-picker': ['administration', 'billing', 'equipment', 'imprest', 'incidents', 'journals', 'procurement', 'projects', 'salesInvoices', 'workOrders'],
  'purchase-picker': ['finance', 'journals', 'procurement'],
  'receiving-order-picker': 'stock',
  'rate-item-picker': 'projects',
  'sales-invoice-picker': 'incomingPayments',
  'sales-item-picker': 'time_and_materials',
  'site-person-picker': 'people',
  'stock-item-picker': ['stock', 'workOrders'],
  'task-group-picker': 'tasks',
  'task-list-picker': 'administration',
  'task-phase-picker': 'tasks',
  'task-picker': 'tasks',
  'task-template-picker': 'tasks',
  'task-template-record-picker': 'tasks',
  'timezone-picker': 'auth',
  'vendor-picker': ['crews', 'equipment', 'procurement'],
  'warehouse-picker': 'stock',
  'work-item-picker': 'stock',
  'work-order-area-picker': 'workOrders',
  'work-order-group-picker': 'workOrders',
  'work-order-picker': ['crews', 'equipment', 'incidents', 'material-requests', 'procurement', 'stock', 'tasks', 'workOrders'],
  'companies-list': 'companies',
  'contacts-list': 'contacts',
  'equipment-assets': 'equipment',
  'expense-claims-list': 'expenses',
  'finance-payables': 'finance',
  'imprest-floats-list': 'imprest',
  'incidents-list': 'incidents',
  'incoming-payments-list': 'incomingPayments',
  'journals-list': 'journals',
  'material-requests-list': 'material-requests',
  'meetings-list': 'meetings',
  'my-tasks-list': 'tasks',
  'my-views-list': 'views',
  'people-register': 'people',
  'procurement-list': 'procurement',
  'project-tasks': 'projects',
  'projects-list': 'projects',
  'sales-invoices-list': 'salesInvoices',
  'sales-pipeline-list': 'sales',
  'stock-at-risk': 'stock',
  'stock-documents': 'stock',
  'stock-ledger': 'stock',
  'stock-materials': 'stock',
  'stock-on-hand': 'stock',
  'stock-reorder': 'stock',
  'stock-transfers': 'stock',
  'stock-usage-standards': 'stock',
  'timesheet-review-list': 'timesheets',
  'work-order-documents': 'workOrders',
  'work-order-quantity-changes': 'workOrders',
  'work-order-site-reports': 'workOrders',
  'work-orders-list': 'work-orders',
} as const satisfies Record<string, string | readonly string[]>;

const KNOWN_MODULES = new Set([
  'administration', 'approvals', 'auth', 'billing', 'budget', 'budget-account-map', 'calendar',
  'clearance', 'companies', 'contacts', 'crews', 'dashboard', 'equipment', 'equipment-assets',
  'expense-account-map', 'expenses', 'expiring-documents', 'expiry', 'expiry_documents', 'finance',
  'finance-billing-board', 'finance-billing-plan', 'finance-payables', 'finance-receivables',
  'finance-reports', 'finance-statements', 'fx-rates', 'imprest', 'incidents', 'incomingPayments',
  'journals', 'leave', 'material-requests', 'materialRequests', 'meetings', 'moduleBillingExtras',
  'modulePeopleCrews', 'modulePurchasingExtras', 'moduleSiteDay', 'moduleStock', 'my-tasks', 'people',
  'pmo', 'pmo_probe', 'procurement', 'projects', 'revenue', 'safety', 'sales', 'salesInvoices',
  'site-reports', 'spend-approvers', 'stock', 'tasks', 'time_and_materials', 'timesheets', 'unknown',
  'vendors', 'views', 'work-orders', 'workOrders', 'workOrderSections',
]);

const KNOWN_FORM_SURFACES = new Set([
  'boq-item', 'budget-account-map-form', 'cat-new', 'company-form', 'connect-form',
  'consumable-adjust', 'contact-form', 'cost', 'cost-attribution-rule', 'crew', 'crew-loan',
  'crew-place', 'document-form', 'edit-activity-form', 'equipment-asset', 'equipment-row',
  'erp-accounts', 'erp-defaults', 'erp-domain', 'expense-account-form', 'expense-attribution',
  'expense-claim', 'expense-form', 'expense-line', 'expiry-doc', 'grant-credits-form',
  'imprest-establish', 'incoming-payment-form', 'invite-form', 'invoice-project',
  'invoice-work-order', 'journal-form', 'late', 'm365-app', 'manager-form', 'manpower-need', 'material-request-form', 'missing-material-request',
  'meeting-action-form', 'meeting-create', 'milestone-form', 'new-site-report', 'odoo-connect', 'opt', 'person',
  'pr-header-edit', 'procurement-create', 'project-performance', 'receive', 'record-progress', 'site-report-detail',
  'renewal', 'role-form', 'sales-invoice-form', 'spend-approver-form', 'stock-material-form',
  'stock-movement', 'task-form', 'usage-standard-form', 'wo-page-performance', 'work-order-form',
  'work-order-value', 'wos-section',
]);

/** Return only an exact, reviewed search surface/module pair. */
export function resolveSearchIdentifiers(
  searchSurface: string,
  module: string,
): { searchSurface: string; module: string } | undefined {
  if (!Object.hasOwn(SEARCH_SURFACE_MODULES, searchSurface)) return undefined;
  const allowed: string | readonly string[] = SEARCH_SURFACE_MODULES[searchSurface as keyof typeof SEARCH_SURFACE_MODULES];
  if (typeof allowed === 'string' ? allowed !== module : !allowed.includes(module)) return undefined;
  return { searchSurface, module };
}

/** Form outcomes accept only known static form prefixes and app module ids. */
export function isKnownFormIdentifiers(formSurface: string, module: string): boolean {
  return KNOWN_FORM_SURFACES.has(formSurface) && KNOWN_MODULES.has(module);
}

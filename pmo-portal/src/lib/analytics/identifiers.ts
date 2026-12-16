/**
 * Finite analytics identifiers taken from existing app call sites. Event properties must not
 * accept a query, record value or other caller-provided string merely because it looks slug-shaped.
 */
export const SEARCH_SURFACE_MODULES = {
  'billing-board': 'finance',
  'command-palette': 'shell',
  'company-picker': 'companies',
  'crew-picker': 'crews',
  'crew-work-order-picker': 'workOrders',
  'document-picker': 'billing',
  'material-item-picker': 'stock',
  'project-picker': 'projects',
  'site-person-picker': 'people',
  'stock-item-picker': 'stock',
  'warehouse-picker': 'stock',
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
} as const;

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
  'invoice-work-order', 'journal-form', 'late', 'm365-app', 'manager-form', 'manpower-need',
  'meeting-action-form', 'meeting-create', 'milestone-form', 'odoo-connect', 'opt', 'person',
  'pr-header-edit', 'procurement-create', 'project-performance', 'receive', 'record-progress',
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
  const expectedModule = SEARCH_SURFACE_MODULES[searchSurface as keyof typeof SEARCH_SURFACE_MODULES];
  if (expectedModule !== module) return undefined;
  return { searchSurface, module: expectedModule };
}

/** Form outcomes accept only known static form prefixes and app module ids. */
export function isKnownFormIdentifiers(formSurface: string, module: string): boolean {
  return KNOWN_FORM_SURFACES.has(formSurface) && KNOWN_MODULES.has(module);
}

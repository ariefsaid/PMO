export interface RouteAnalytics {
  route: string;
  module: string;
  tab_id?: string;
}

const stripQuery = (path: string) => path.split(/[?#]/, 1)[0] || '/';

/** Known safe top-level route segments. Anything else is "unknown". */
const KNOWN_TOP_LEVEL_SEGMENTS = new Set([
  'login', 'projects', 'procurement', 'sales', 'settings',
  'approvals', 'timesheets', 'companies', 'incidents', 'my-tasks', 'calendar', 'reports', 'administration',
]);

/**
 * Safe tab pattern: lowercase alphanumeric + hyphens, no PII-like content.
 * Exported so `project_tab_viewed` (the analytics facade) can normalize a tab id
 * the same way route-derived tab ids already are, before it ever reaches
 * `buildEventProperties`.
 */
export const SAFE_TAB_ID = /^[a-z][a-z0-9-]{0,62}$/;

/**
 * Every route App.tsx serves outside the groups handled above, as the pattern production timing
 * should see it (#3249, #3088, #3182). A segment written `:something` matches any value and is
 * never sent: a record id, and anything PII-shaped standing in its place, stays in the browser —
 * the same rule the project tab has always followed with `SAFE_TAB_ID`. Matching is exact on the
 * number of segments, so a path no screen serves falls through to `/unknown` instead of naming
 * itself. A new main route adds one line here; the test lists them.
 */
interface RoutePattern {
  /** App.tsx's own path segments; `:id`/`:…Id` are dropped from the event. */
  segments: readonly string[];
  route: string;
  /** The app area an operator groups the route under. */
  module: string;
}

const ROUTE_PATTERNS: readonly RoutePattern[] = [
  // Work orders (#2518): the list, one order, and its material completion screen.
  { segments: ['work-orders'], route: '/work-orders', module: 'work-orders' },
  { segments: ['work-orders', ':id'], route: '/work-orders/:id', module: 'work-orders' },
  { segments: ['work-orders', ':id', 'material-completion'], route: '/work-orders/:id/material-completion', module: 'work-orders' },

  // Safety (#2593).
  { segments: ['safety'], route: '/safety', module: 'safety' },
  { segments: ['safety-days', ':dayId'], route: '/safety-days/:dayId', module: 'safety' },

  // Imprest floats.
  { segments: ['imprest'], route: '/imprest', module: 'imprest' },
  { segments: ['imprest', ':floatId'], route: '/imprest/:floatId', module: 'imprest' },

  // Equipment and its plans.
  { segments: ['equipment'], route: '/equipment', module: 'equipment' },
  { segments: ['equipment', 'assets'], route: '/equipment/assets', module: 'equipment' },
  { segments: ['equipment', 'assets', ':assetId'], route: '/equipment/assets/:assetId', module: 'equipment' },
  { segments: ['equipment', 'availability'], route: '/equipment/availability', module: 'equipment' },
  { segments: ['equipment', 'expiring'], route: '/equipment/expiring', module: 'equipment' },
  { segments: ['equipment', 'people', ':personId'], route: '/equipment/people/:personId', module: 'equipment' },
  { segments: ['equipment-plans'], route: '/equipment-plans', module: 'equipment-plans' },
  { segments: ['equipment-plans', 'settings'], route: '/equipment-plans/settings', module: 'equipment-plans' },

  // Daily site reports (#1522).
  { segments: ['site-reports'], route: '/site-reports', module: 'site-reports' },
  { segments: ['site-reports', 'crews'], route: '/site-reports/crews', module: 'site-reports' },
  { segments: ['site-reports', ':reportId'], route: '/site-reports/:reportId', module: 'site-reports' },

  // Quantity changes.
  { segments: ['quantity-changes'], route: '/quantity-changes', module: 'quantity-changes' },
  { segments: ['quantity-changes', ':requestId'], route: '/quantity-changes/:requestId', module: 'quantity-changes' },

  // Subcontract certificates.
  { segments: ['subcontract-certificates'], route: '/subcontract-certificates', module: 'subcontract-certificates' },
  { segments: ['subcontract-certificates', ':certificateId'], route: '/subcontract-certificates/:certificateId', module: 'subcontract-certificates' },

  // Crews and leave.
  { segments: ['crews'], route: '/crews', module: 'crews' },
  { segments: ['leave'], route: '/leave', module: 'leave' },

  // Meetings.
  { segments: ['meetings'], route: '/meetings', module: 'meetings' },
  { segments: ['meetings', 'new'], route: '/meetings/new', module: 'meetings' },
  { segments: ['meetings', ':meetingId'], route: '/meetings/:meetingId', module: 'meetings' },

  // Expense claims.
  { segments: ['expenses'], route: '/expenses', module: 'expenses' },
  { segments: ['expenses', 'new'], route: '/expenses/new', module: 'expenses' },
  { segments: ['expenses', ':claimId'], route: '/expenses/:claimId', module: 'expenses' },

  // Material requests.
  { segments: ['material-requests'], route: '/material-requests', module: 'material-requests' },
  { segments: ['material-requests', 'new'], route: '/material-requests/new', module: 'material-requests' },
  { segments: ['material-requests', 'settings'], route: '/material-requests/settings', module: 'material-requests' },
  { segments: ['material-requests', ':requestId'], route: '/material-requests/:requestId', module: 'material-requests' },
  { segments: ['material-requests', ':requestId', 'edit'], route: '/material-requests/:requestId/edit', module: 'material-requests' },
  { segments: ['material-requests', ':requestId', 'delivery-note'], route: '/material-requests/:requestId/delivery-note', module: 'material-requests' },
  { segments: ['purchase-types', 'settings'], route: '/purchase-types/settings', module: 'procurement' },

  // Contacts and master data.
  { segments: ['contacts'], route: '/contacts', module: 'contacts' },
  { segments: ['contacts', ':contactId'], route: '/contacts/:contactId', module: 'contacts' },
  { segments: ['master-data', ':kind'], route: '/master-data/:kind', module: 'administration' },

  // Saved views.
  { segments: ['views'], route: '/views', module: 'views' },
  { segments: ['views', 'new'], route: '/views/new', module: 'views' },
  { segments: ['views', ':viewId'], route: '/views/:viewId', module: 'views' },
  { segments: ['views', ':viewId', 'edit'], route: '/views/:viewId/edit', module: 'views' },

  // Stock.
  { segments: ['stock'], route: '/stock', module: 'stock' },
  { segments: ['stock', 'setup'], route: '/stock/setup', module: 'stock' },
  { segments: ['stock', 'documents'], route: '/stock/documents', module: 'stock' },
  { segments: ['stock', 'documents', ':documentId'], route: '/stock/documents/:documentId', module: 'stock' },
  { segments: ['stock', 'documents', ':documentId', 'edit'], route: '/stock/documents/:documentId/edit', module: 'stock' },
  { segments: ['stock', 'ledger'], route: '/stock/ledger', module: 'stock' },
  { segments: ['stock', 'reorder'], route: '/stock/reorder', module: 'stock' },
  { segments: ['stock', 'new', ':kind'], route: '/stock/new/:kind', module: 'stock' },
  { segments: ['stock', 'transfers'], route: '/stock/transfers', module: 'stock' },
  { segments: ['stock', 'transfers', 'new'], route: '/stock/transfers/new', module: 'stock' },
  { segments: ['stock', 'transfers', ':transferId'], route: '/stock/transfers/:transferId', module: 'stock' },
  { segments: ['stock', 'transfers', ':transferId', 'print'], route: '/stock/transfers/:transferId/print', module: 'stock' },
  { segments: ['stock', 'work-order-transfer'], route: '/stock/work-order-transfer', module: 'stock' },
  { segments: ['stock', 'work-order-transfer', ':transferId'], route: '/stock/work-order-transfer/:transferId', module: 'stock' },
  { segments: ['stock', 'usage-standards'], route: '/stock/usage-standards', module: 'stock' },
  { segments: ['stock', 'at-risk'], route: '/stock/at-risk', module: 'stock' },
  { segments: ['stock', 'opening'], route: '/stock/opening', module: 'stock' },

  // Finance hub and its statements.
  { segments: ['finance'], route: '/finance', module: 'finance' },
  { segments: ['finance', 'receivables'], route: '/finance/receivables', module: 'finance' },
  { segments: ['finance', 'billing-board'], route: '/finance/billing-board', module: 'finance' },
  { segments: ['finance', 'billing-plan'], route: '/finance/billing-plan', module: 'finance' },
  { segments: ['finance', 'payables'], route: '/finance/payables', module: 'finance' },
  { segments: ['finance', 'reports'], route: '/finance/reports', module: 'finance' },
  { segments: ['finance', 'work-in-hand'], route: '/finance/work-in-hand', module: 'finance' },
  { segments: ['finance', 'opening-balances'], route: '/finance/opening-balances', module: 'finance' },
  { segments: ['finance', 'statements'], route: '/finance/statements', module: 'finance' },
  { segments: ['journals'], route: '/journals', module: 'journals' },
  { segments: ['sales-invoices'], route: '/sales-invoices', module: 'sales-invoices' },
  { segments: ['sales-invoices', ':invoiceId'], route: '/sales-invoices/:invoiceId', module: 'sales-invoices' },
  { segments: ['incoming-payments'], route: '/incoming-payments', module: 'incoming-payments' },
  { segments: ['incoming-payments', ':receiptId'], route: '/incoming-payments/:receiptId', module: 'incoming-payments' },
  { segments: ['revenue-by-project'], route: '/revenue-by-project', module: 'revenue-by-project' },
  { segments: ['erp-purchases'], route: '/erp-purchases', module: 'erp-purchases' },
  { segments: ['financial-statements'], route: '/financial-statements', module: 'financial-statements' },
  { segments: ['integrations'], route: '/integrations', module: 'integrations' },

  // The legacy home address redirects to `/`.
  { segments: ['home'], route: '/home', module: 'dashboard' },
];

const patternMatches = (pattern: readonly string[], parts: readonly string[]) =>
  pattern.length === parts.length && pattern.every((segment, index) => segment.startsWith(':') || segment === parts[index]);

const ADMINISTRATION_SECTIONS = new Set([
  'users',
  'integrations',
  'accounting',
  'projects',
  'credits',
  'usage',
  'features',
]);

export function routeAnalyticsForPath(path: string): RouteAnalytics {
  const clean = stripQuery(path);
  const parts = clean.split('/').filter(Boolean);

  if (clean === '/') return { route: '/', module: 'dashboard' };
  if (parts[0] === 'login') return { route: '/login', module: 'auth' };

  if (parts[0] === 'projects' && parts.length >= 3) {
    const tabId = SAFE_TAB_ID.test(parts[2]) ? parts[2] : 'unknown_tab';
    return { route: '/projects/:projectId/:tab', module: 'projects', tab_id: tabId };
  }
  if (parts[0] === 'projects' && parts.length === 2) {
    return { route: '/projects/:projectId', module: 'projects' };
  }
  if (parts[0] === 'projects') return { route: '/projects', module: 'projects' };

  if (parts[0] === 'procurement' && parts.length === 2) {
    return { route: '/procurement/:procurementId', module: 'procurement' };
  }
  if (parts[0] === 'procurement') return { route: '/procurement', module: 'procurement' };

  if (parts[0] === 'administration' && parts.length >= 2) {
    const section = ADMINISTRATION_SECTIONS.has(parts[1]) ? parts[1] : 'unknown_section';
    return { route: '/administration/:section', module: 'administration', tab_id: section };
  }

  if (parts[0] === 'sales' && parts.length === 2) {
    return { route: '/sales/:opportunityId', module: 'sales' };
  }

  const pattern = ROUTE_PATTERNS.find((candidate) => patternMatches(candidate.segments, parts));
  if (pattern) return { route: pattern.route, module: pattern.module };

  if (parts[0] && KNOWN_TOP_LEVEL_SEGMENTS.has(parts[0])) {
    return { route: `/${parts[0]}`, module: parts[0] };
  }

  return { route: '/unknown', module: 'unknown' };
}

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
  // 1 Dec 2026 (owner ask: a third of opens landed in "/unknown", so a slow open could not even be
  // attributed to a screen). Every one of these is a real top-level route in App.tsx's
  // `appRouteConfig` that used to fall through to the unknown bucket.
  'home', 'contacts', 'meetings', 'expenses', 'material-requests', 'safety', 'safety-days',
  'imprest', 'equipment', 'site-reports', 'quantity-changes', 'crews', 'leave',
  'subcontract-certificates', 'journals', 'finance', 'sales-invoices', 'incoming-payments',
  'erp-purchases', 'integrations', 'views', 'stock', 'master-data', 'purchase-types',
  'equipment-plans', 'privacy', 'terms',
]);

/**
 * Single-record pages: `/<segment>/<record id>` is published as `/<segment>/:<param>` — the SHAPE
 * carries the attribution, the id never leaves the browser (same rule as `/projects/:projectId`).
 */
const RECORD_ROUTES: Record<string, string> = {
  contacts: 'contactId',
  meetings: 'meetingId',
  expenses: 'claimId',
  'material-requests': 'materialRequestId',
  imprest: 'floatId',
  'site-reports': 'reportId',
  'quantity-changes': 'requestId',
  'subcontract-certificates': 'certificateId',
  'sales-invoices': 'invoiceId',
  'incoming-payments': 'receiptId',
  views: 'viewId',
  'master-data': 'kind',
  'safety-days': 'dayId',
};

/**
 * Multi-section modules: the SECOND segment is a route name (`documents`, `receivables`), so it is
 * published as a safe token the same way an Administration section is (`tab_id`); a record id in
 * that position is replaced with `unknown_section`.
 */
const SECTION_ROUTES = new Set(['stock', 'equipment', 'finance', 'settings', 'integrations']);

/** A literal second segment that names a page, not a record (`/expenses/new`). */
const LITERAL_TAILS = new Set(['new', 'work-in-hand', 'settings', 'print']);

/**
 * Safe tab pattern: lowercase alphanumeric + hyphens, no PII-like content.
 * Exported so `project_tab_viewed` (the analytics facade) can normalize a tab id
 * the same way route-derived tab ids already are, before it ever reaches
 * `buildEventProperties`.
 */
export const SAFE_TAB_ID = /^[a-z][a-z0-9-]{0,62}$/;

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
    // `/projects/new` and `/projects/work-in-hand` are pages, not a project record: reporting them
    // as `/projects/:projectId` made the create screen indistinguishable from a detail open.
    if (LITERAL_TAILS.has(parts[1])) return { route: `/projects/${parts[1]}`, module: 'projects' };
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

  if (parts[0] && KNOWN_TOP_LEVEL_SEGMENTS.has(parts[0])) {
    const recordParam = RECORD_ROUTES[parts[0]];
    if (recordParam && parts.length >= 2) {
      if (LITERAL_TAILS.has(parts[1])) return { route: `/${parts[0]}/${parts[1]}`, module: parts[0] };
      return { route: `/${parts[0]}/:${recordParam}`, module: parts[0] };
    }
    if (SECTION_ROUTES.has(parts[0]) && parts.length >= 2) {
      const section = SAFE_TAB_ID.test(parts[1]) ? parts[1] : 'unknown_section';
      return { route: `/${parts[0]}/:section`, module: parts[0], tab_id: section };
    }
    return { route: `/${parts[0]}`, module: parts[0] };
  }

  return { route: '/unknown', module: 'unknown' };
}

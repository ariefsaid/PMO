/**
 * The ONE map from an address to the names analytics publishes (owner ruling, 1 Dec 2026; map #3277; the
 * vocabulary as recorded in docs/specs/measurement-contract.spec.md §3/§4, which wins on any mismatch).
 *
 *   App shell → Nav group → Module → Page → Section → Component → Control
 *
 * Every route App.tsx serves is named here, with the map's own words:
 *   · `nav_group`  My work | Delivery | Sales | Finance | HR | Administration | Auth — the heading the module
 *                  sits under (`my-work`, `delivery`, `sales`, `finance`, `hr`, `administration`, `auth`). The
 *                  dashboard, My Views, Approvals and master data sit above the rail's groups and carry none.
 *   · `module`     the address's first segment, lowercase (`work-orders`, `projects`, `stock`, …); `/` and
 *                  `/home` are `dashboard`; the pre-auth pages are `auth`; the personal-settings and
 *                  integrations pages are `administration`; My Views are `views`. Display names (SPK,
 *                  Projects) are NOT analytics keys.
 *   · `page_type`  list | record | form | dashboard — all at the same level. A page the four do not describe (a legal
 *                  notice, a print sheet) carries none rather than a fifth word.
 *   · `section`    the page's section: a tab with its own address. It is unrelated to a work order's "Section"
 *                  (docs/glossary.md). The value is validated like a tab id and is never a record id.
 *   · `panel_context`  `panel` while a record is shown as a quick-look over a list page (`?open=<id>`, the id
 *                  never leaves), `page` on every other navigation — the panel is ONE open of the underlying
 *                  route (MR-4), so the event carries the route's own names plus this dimension and nothing
 *                  else changes.
 *
 * ⚑ PII is dropped, never forwarded: the record id is always a `:name` segment, the section goes through
 * `SAFE_TAB_ID`, and the query string is never read into a property beyond the panel flag's presence. A shape
 * no screen serves is `/unknown` — naming nothing is visible as a gap; a wrong category is not.
 */

export type NavGroup = 'my-work' | 'delivery' | 'sales' | 'finance' | 'hr' | 'administration' | 'auth';
export type PageType = 'list' | 'record' | 'form' | 'dashboard';
export type PanelContext = 'page' | 'panel';

export interface RouteAnalytics {
  route: string;
  nav_group?: NavGroup;
  module: string;
  page_type?: PageType;
  section?: string;
  panel_context: PanelContext;
}

/**
 * Safe tab pattern: lowercase alphanumeric + hyphens, no PII-like content.
 * Exported so `project_tab_viewed` (the analytics facade) can normalize a tab id
 * the same way route-derived sections already are, before it ever reaches
 * `buildEventProperties`.
 */
export const SAFE_TAB_ID = /^[a-z][a-z0-9-]{0,62}$/;

/** The nav group of every module that sits under one. A module absent here is ungrouped in the shell. */
const MODULE_NAV_GROUP: Readonly<Record<string, NavGroup>> = {
  // My work
  timesheets: 'my-work', expenses: 'my-work', imprest: 'my-work', 'material-requests': 'my-work',
  'my-tasks': 'my-work', tasks: 'my-work', my: 'my-work',
  // Delivery
  projects: 'delivery', 'work-orders': 'delivery', procurement: 'delivery', 'payment-requests': 'delivery', 'purchase-types': 'delivery',
  stock: 'delivery', equipment: 'delivery', 'equipment-plans': 'delivery', safety: 'delivery',
  'safety-days': 'delivery', 'site-reports': 'delivery', 'daily-sales': 'delivery', 'daily-profit': 'delivery', 'quantity-changes': 'delivery',
  'subcontract-certificates': 'delivery', incidents: 'delivery', meetings: 'delivery', calendar: 'delivery',
  // Approvals and master data sit above the rail's groups (the person's queue; shared vocabulary lists), so they carry none.
  // Sales
  sales: 'sales', companies: 'sales', contacts: 'sales',
  // Finance
  finance: 'finance', journals: 'finance', 'sales-invoices': 'finance', 'incoming-payments': 'finance',
  'revenue-by-project': 'finance', 'erp-purchases': 'finance', 'financial-statements': 'finance', reports: 'finance',
  // HR (the group itself lands with the page-hierarchy round; Crews and Leave move into it)
  crews: 'hr', leave: 'hr', people: 'hr', clearance: 'hr', 'expiring-documents': 'hr',
  // Administration and Auth are groups of the contract's vocabulary (MR-1); so are their modules.
  administration: 'administration', auth: 'auth',
};

interface RoutePattern {
  /** App.tsx's own segments; `:name` matches any value and is dropped from the event. */
  segments: readonly string[];
  /** The address pattern published in `route`. */
  route: string;
  /** Defaults to the first segment (`home` for `/`). */
  module?: string;
  page_type?: PageType;
  /** A literal section id, or `dynamic` for the address's own section segment (validated, never sent raw). */
  section?: string | 'dynamic';
}

/** Every page, by nav group. Order is irrelevant: matching is exact on the segment count. */
const ROUTE_PATTERNS: readonly RoutePattern[] = [
  // ── The shell's own pages (dashboard; the pre-auth shell under Auth; the personal settings under Administration) ─
  { segments: [], route: '/', module: 'dashboard', page_type: 'dashboard' },
  { segments: ['home'], route: '/home', module: 'dashboard', page_type: 'dashboard' },
  { segments: ['login'], route: '/login', module: 'auth', page_type: 'form' },
  { segments: ['reset-password'], route: '/reset-password', module: 'auth', page_type: 'form' },
  { segments: ['update-password'], route: '/update-password', module: 'auth', page_type: 'form' },
  { segments: ['oauth', 'consent'], route: '/oauth/consent', module: 'auth', page_type: 'form' },
  { segments: ['privacy'], route: '/privacy', module: 'auth' },
  { segments: ['terms'], route: '/terms', module: 'auth' },
  { segments: ['settings', 'profile'], route: '/settings/profile', module: 'administration', page_type: 'form' },
  { segments: ['views'], route: '/views', module: 'views', page_type: 'list' },
  { segments: ['views', 'new'], route: '/views/new', module: 'views', page_type: 'form' },
  { segments: ['views', ':viewId'], route: '/views/:viewId', module: 'views', page_type: 'list' },
  { segments: ['views', ':viewId', 'edit'], route: '/views/:viewId/edit', module: 'views', page_type: 'form' },
  { segments: ['integrations'], route: '/integrations', module: 'administration', page_type: 'form' },

  // ── My work ─────────────────────────────────────────────────────────────────────────────────────────────────
  { segments: ['timesheets'], route: '/timesheets', page_type: 'list' },
  { segments: ['timesheets', 'review'], route: '/timesheets/review', page_type: 'list' },
  { segments: ['expenses'], route: '/expenses', page_type: 'list' },
  { segments: ['expenses', 'new'], route: '/expenses/new', page_type: 'form' },
  { segments: ['expenses', ':claimId'], route: '/expenses/:claimId', page_type: 'record' },
  { segments: ['imprest'], route: '/imprest', page_type: 'list' },
  { segments: ['imprest', ':floatId'], route: '/imprest/:floatId', page_type: 'record' },
  { segments: ['material-requests'], route: '/material-requests', page_type: 'list' },
  { segments: ['material-requests', 'new'], route: '/material-requests/new', page_type: 'form' },
  { segments: ['material-requests', 'settings'], route: '/material-requests/settings', page_type: 'form' },
  { segments: ['material-requests', ':requestId'], route: '/material-requests/:requestId', page_type: 'record' },
  { segments: ['material-requests', ':requestId', 'edit'], route: '/material-requests/:requestId/edit', page_type: 'form' },
  { segments: ['material-requests', ':requestId', 'delivery-note'], route: '/material-requests/:requestId/delivery-note' },
  { segments: ['my'], route: '/my', page_type: 'dashboard' },
  { segments: ['my-tasks'], route: '/my-tasks', page_type: 'list' },
  // A task's own page (page-hierarchy round): a record under My work.
  { segments: ['tasks', ':id'], route: '/tasks/:id', page_type: 'record' },

  // ── Delivery ────────────────────────────────────────────────────────────────────────────────────────────────
  { segments: ['projects'], route: '/projects', page_type: 'list' },
  { segments: ['projects', 'new'], route: '/projects/new', page_type: 'form' },
  { segments: ['projects', 'work-in-hand'], route: '/projects/work-in-hand', page_type: 'list' },
  { segments: ['projects', ':projectId'], route: '/projects/:projectId', page_type: 'record' },
  { segments: ['projects', ':projectId', 'overview'], route: '/projects/:projectId/overview', page_type: 'record', section: 'overview' },
  { segments: ['projects', ':projectId', 'orders'], route: '/projects/:projectId/orders', page_type: 'record', section: 'orders' },
  { segments: ['projects', ':projectId', 'issues'], route: '/projects/:projectId/issues', page_type: 'record', section: 'issues' },
  { segments: ['projects', ':projectId', ':tab'], route: '/projects/:projectId/:tab', page_type: 'record', section: 'dynamic' },
  { segments: ['work-orders'], route: '/work-orders', page_type: 'list' },
  { segments: ['work-orders', ':id'], route: '/work-orders/:id', page_type: 'record' },
  { segments: ['work-orders', ':id', 'material-completion'], route: '/work-orders/:id/material-completion', page_type: 'form' },
  // The SPK record's sections, each with its own address (page-hierarchy round).
  ...(['scope', 'cost', 'billing', 'material', 'checks', 'documents', 'issues', 'tasks'] as const).map((section): RoutePattern => ({
    segments: ['work-orders', ':id', section], route: `/work-orders/:id/${section}`, page_type: 'record', section,
  })),
  { segments: ['procurement'], route: '/procurement', page_type: 'list' },
  { segments: ['procurement', 'new'], route: '/procurement/new', page_type: 'form' },
  { segments: ['procurement', ':procurementId'], route: '/procurement/:procurementId', page_type: 'record' },
  { segments: ['procurement', ':procurementId', ':tab'], route: '/procurement/:procurementId/:tab', page_type: 'record', section: 'dynamic' },
  { segments: ['procurement', ':procurementId', 'purchase-orders', ':orderId', 'print'], route: '/procurement/:procurementId/purchase-orders/:orderId/print' },
  { segments: ['payment-requests'], route: '/payment-requests', page_type: 'list' },
  { segments: ['payment-requests', 'new'], route: '/payment-requests/new', page_type: 'form' },
  { segments: ['payment-requests', ':id'], route: '/payment-requests/:id', page_type: 'record' },
  { segments: ['purchase-types', 'settings'], route: '/purchase-types/settings', page_type: 'form' },
  { segments: ['stock'], route: '/stock', page_type: 'list' },
  { segments: ['stock', 'setup'], route: '/stock/setup', page_type: 'form' },
  { segments: ['stock', 'materials'], route: '/stock/materials', page_type: 'list' },
  { segments: ['stock', 'documents'], route: '/stock/documents', page_type: 'list' },
  { segments: ['stock', 'documents', ':documentId'], route: '/stock/documents/:documentId', page_type: 'record' },
  { segments: ['stock', 'documents', ':documentId', 'edit'], route: '/stock/documents/:documentId/edit', page_type: 'form' },
  { segments: ['stock', 'ledger'], route: '/stock/ledger', page_type: 'list' },
  { segments: ['stock', 'reorder'], route: '/stock/reorder', page_type: 'list' },
  { segments: ['stock', 'new', ':kind'], route: '/stock/new/:kind', page_type: 'form' },
  { segments: ['stock', 'transfers'], route: '/stock/transfers', page_type: 'list' },
  { segments: ['stock', 'transfers', 'new'], route: '/stock/transfers/new', page_type: 'form' },
  { segments: ['stock', 'transfers', ':transferId'], route: '/stock/transfers/:transferId', page_type: 'record' },
  { segments: ['stock', 'transfers', ':transferId', 'print'], route: '/stock/transfers/:transferId/print' },
  { segments: ['stock', 'work-order-transfer'], route: '/stock/work-order-transfer', page_type: 'list' },
  { segments: ['stock', 'work-order-transfer', ':transferId'], route: '/stock/work-order-transfer/:transferId', page_type: 'record' },
  { segments: ['stock', 'usage-standards'], route: '/stock/usage-standards', page_type: 'list' },
  { segments: ['stock', 'at-risk'], route: '/stock/at-risk', page_type: 'list' },
  { segments: ['stock', 'opening'], route: '/stock/opening', page_type: 'list' },
  { segments: ['equipment'], route: '/equipment', page_type: 'dashboard' },
  { segments: ['equipment', 'assets'], route: '/equipment/assets', page_type: 'list' },
  { segments: ['equipment', 'assets', ':assetId'], route: '/equipment/assets/:assetId', page_type: 'record' },
  { segments: ['equipment', 'availability'], route: '/equipment/availability', page_type: 'dashboard' },
  { segments: ['equipment', 'expiring'], route: '/equipment/expiring', page_type: 'list' },
  { segments: ['equipment', 'people', ':personId'], route: '/equipment/people/:personId', page_type: 'record' },
  { segments: ['equipment-plans'], route: '/equipment-plans', page_type: 'list' },
  { segments: ['equipment-plans', 'settings'], route: '/equipment-plans/settings', page_type: 'form' },
  { segments: ['safety'], route: '/safety', page_type: 'dashboard' },
  { segments: ['safety-days', ':dayId'], route: '/safety-days/:dayId', page_type: 'record' },
  { segments: ['site-reports'], route: '/site-reports', page_type: 'list' },
  { segments: ['daily-sales'], route: '/daily-sales', page_type: 'list' },
  { segments: ['daily-profit'], route: '/daily-profit', page_type: 'list' },
  { segments: ['site-reports', 'crews'], route: '/site-reports/crews', page_type: 'list' },
  { segments: ['site-reports', ':reportId'], route: '/site-reports/:reportId', page_type: 'record' },
  { segments: ['quantity-changes'], route: '/quantity-changes', page_type: 'list' },
  { segments: ['quantity-changes', ':requestId'], route: '/quantity-changes/:requestId', page_type: 'record' },
  { segments: ['subcontract-certificates'], route: '/subcontract-certificates', page_type: 'list' },
  { segments: ['subcontract-certificates', ':certificateId'], route: '/subcontract-certificates/:certificateId', page_type: 'record' },
  { segments: ['incidents'], route: '/incidents', page_type: 'list' },
  { segments: ['incidents', 'closing-time'], route: '/incidents/closing-time', page_type: 'dashboard' },
  { segments: ['incidents', ':incidentId'], route: '/incidents/:incidentId', page_type: 'record' },
  { segments: ['incidents', ':incidentId', ':tab'], route: '/incidents/:incidentId/:tab', page_type: 'record', section: 'dynamic' },
  { segments: ['approvals'], route: '/approvals', page_type: 'list' },
  { segments: ['meetings'], route: '/meetings', page_type: 'list' },
  { segments: ['meetings', 'new'], route: '/meetings/new', page_type: 'form' },
  { segments: ['meetings', ':meetingId'], route: '/meetings/:meetingId', page_type: 'record' },
  { segments: ['meetings', ':meetingId', ':tab'], route: '/meetings/:meetingId/:tab', page_type: 'record', section: 'dynamic' },
  { segments: ['calendar'], route: '/calendar', page_type: 'list' },

  // ── Sales ───────────────────────────────────────────────────────────────────────────────────────────────────
  { segments: ['sales'], route: '/sales', page_type: 'list' },
  { segments: ['sales', ':opportunityId'], route: '/sales/:opportunityId', page_type: 'record' },
  { segments: ['companies'], route: '/companies', page_type: 'list' },
  { segments: ['companies', ':companyId'], route: '/companies/:companyId', page_type: 'record' },
  { segments: ['companies', ':companyId', ':tab'], route: '/companies/:companyId/:tab', page_type: 'record', section: 'dynamic' },
  { segments: ['contacts'], route: '/contacts', page_type: 'list' },
  { segments: ['contacts', ':contactId'], route: '/contacts/:contactId', page_type: 'record' },
  { segments: ['contacts', ':contactId', ':tab'], route: '/contacts/:contactId/:tab', page_type: 'record', section: 'dynamic' },

  // ── Finance ─────────────────────────────────────────────────────────────────────────────────────────────────
  { segments: ['finance'], route: '/finance', page_type: 'dashboard' },
  { segments: ['finance', 'receivables'], route: '/finance/receivables', page_type: 'list' },
  { segments: ['finance', 'receivables', 'invoices'], route: '/finance/receivables/invoices', page_type: 'list' },
  { segments: ['finance', 'receivables', 'payments'], route: '/finance/receivables/payments', page_type: 'list' },
  { segments: ['finance', 'billing-board'], route: '/finance/billing-board', page_type: 'list' },
  { segments: ['finance', 'billing-plan'], route: '/finance/billing-plan', page_type: 'list' },
  { segments: ['finance', 'payables'], route: '/finance/payables', page_type: 'list' },
  { segments: ['finance', 'payment-lists'], route: '/finance/payment-lists', page_type: 'list' },
  { segments: ['finance', 'payment-lists', ':id'], route: '/finance/payment-lists/:id', page_type: 'record' },
  { segments: ['finance', 'reports'], route: '/finance/reports', page_type: 'dashboard' },
  { segments: ['finance', 'work-in-hand'], route: '/finance/work-in-hand', page_type: 'list' },
  { segments: ['finance', 'opening-balances'], route: '/finance/opening-balances', page_type: 'list' },
  { segments: ['finance', 'statements'], route: '/finance/statements', page_type: 'dashboard' },
  { segments: ['journals'], route: '/journals', page_type: 'list' },
  { segments: ['sales-invoices'], route: '/sales-invoices', page_type: 'list' },
  { segments: ['sales-invoices', ':invoiceId'], route: '/sales-invoices/:invoiceId', page_type: 'record' },
  { segments: ['incoming-payments'], route: '/incoming-payments', page_type: 'list' },
  { segments: ['incoming-payments', ':receiptId'], route: '/incoming-payments/:receiptId', page_type: 'record' },
  { segments: ['revenue-by-project'], route: '/revenue-by-project', page_type: 'dashboard' },
  { segments: ['erp-purchases'], route: '/erp-purchases', page_type: 'list' },
  { segments: ['financial-statements'], route: '/financial-statements', page_type: 'dashboard' },
  { segments: ['reports'], route: '/reports', page_type: 'dashboard' },

  // ── HR (Crews and Leave move into this group with the page-hierarchy round) ──────────────────────────────────
  { segments: ['crews'], route: '/crews', page_type: 'list' },
  { segments: ['leave'], route: '/leave', page_type: 'list' },
  { segments: ['people'], route: '/people', page_type: 'list' },
  { segments: ['people', ':personId'], route: '/people/:personId', page_type: 'record' },
  { segments: ['clearance'], route: '/clearance', page_type: 'list' },
  { segments: ['clearance', ':personId'], route: '/clearance/:personId', page_type: 'record' },
  { segments: ['expiring-documents'], route: '/expiring-documents', page_type: 'list' },
  { segments: ['master-data', ':kind'], route: '/master-data/:kind', page_type: 'list' },

  // ── Administration: the settings module, grouped under Administration in the contract's vocabulary ────────
  { segments: ['administration'], route: '/administration', page_type: 'list' },
  { segments: ['administration', 'users'], route: '/administration/users', page_type: 'list' },
  { segments: ['administration', 'people'], route: '/administration/people', page_type: 'list' },
  { segments: ['administration', 'projects'], route: '/administration/projects', page_type: 'list' },
  { segments: ['administration', 'credits'], route: '/administration/credits', page_type: 'list' },
  { segments: ['administration', 'usage'], route: '/administration/usage', page_type: 'dashboard' },
  { segments: ['administration', 'features'], route: '/administration/features', page_type: 'list' },
  { segments: ['administration', 'accounting'], route: '/administration/accounting', page_type: 'list' },
  { segments: ['administration', 'integrations'], route: '/administration/integrations', page_type: 'form' },
  { segments: ['administration', 'all-settings'], route: '/administration/all-settings', page_type: 'form' },
  { segments: ['administration', 'clearance'], route: '/administration/clearance', page_type: 'list' },
  { segments: ['administration', 'clearance', ':personId'], route: '/administration/clearance/:personId', page_type: 'record' },
  { segments: ['administration', 'exchange-rates'], route: '/administration/exchange-rates', page_type: 'list' },
  { segments: ['administration', 'labour-cost'], route: '/administration/labour-cost', page_type: 'list' },
  { segments: ['administration', 'fuel-price'], route: '/administration/fuel-price', page_type: 'form' },
  { segments: ['administration', 'cost-attribution'], route: '/administration/cost-attribution', page_type: 'form' },
  { segments: ['administration', 'terminology'], route: '/administration/terminology', page_type: 'form' },
  { segments: ['administration', 'scheduled-reports'], route: '/administration/scheduled-reports', page_type: 'list' },
  // A section the shell has not named yet: still an Administration page, never an unknown address.
  { segments: ['administration', ':section'], route: '/administration/:section', page_type: 'list' },
];

/** A record shown as a quick-look panel over one of these list pages (`?open=<id>`): one open of the underlying route (MR-4). */
const PANEL_ROUTES = new Set(['/sales', '/journals', '/timesheets/review']);

const patternMatches = (pattern: readonly string[], parts: readonly string[]) =>
  pattern.length === parts.length && pattern.every((segment, index) => segment.startsWith(':') || segment === parts[index]);

/** `?open=<id>` on a list page opens that record as a panel. The id itself is never read. */
const opensPanel = (search: string): boolean => new URLSearchParams(search).has('open');

export function routeAnalyticsForPath(path: string): RouteAnalytics {
  const hashAt = path.indexOf('#');
  const withoutHash = hashAt === -1 ? path : path.slice(0, hashAt);
  const queryAt = withoutHash.indexOf('?');
  const clean = (queryAt === -1 ? withoutHash : withoutHash.slice(0, queryAt)) || '/';
  const search = queryAt === -1 ? '' : withoutHash.slice(queryAt + 1);
  const parts = clean.split('/').filter(Boolean);

  const pattern = ROUTE_PATTERNS.find((candidate) => patternMatches(candidate.segments, parts));
  if (!pattern) return { route: '/unknown', module: 'unknown', panel_context: 'page' };

  const module = pattern.module ?? parts[0];
  const navGroup = MODULE_NAV_GROUP[module];
  const base: RouteAnalytics = {
    route: pattern.route,
    module,
    panel_context: 'page',
    ...(navGroup ? { nav_group: navGroup } : {}),
    ...(pattern.page_type ? { page_type: pattern.page_type } : {}),
  };

  if (pattern.section === 'dynamic') {
    // The address's own section segment (a tab): validated like a tab id, so no value can ride out.
    const candidate = parts[2];
    if (candidate && SAFE_TAB_ID.test(candidate)) base.section = candidate;
  } else if (pattern.section) {
    base.section = pattern.section;
  }

  if (search && PANEL_ROUTES.has(pattern.route) && opensPanel(search)) {
    // The panel adds its context to the ONE open of the underlying route — no second route identity (MR-4).
    return { ...base, panel_context: 'panel' };
  }
  return base;
}

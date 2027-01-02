import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIGHT_ROUTE_PATHS } from '@/src/components/shell/lightPages';
import { routeAnalyticsForPath, type NavGroup, type PageType, type PanelContext } from './route';

// The contract's vocabulary (docs/specs/measurement-contract.spec.md §3/§4 MR-1), plus the HR group this
// branch adds to the spec in the same change.
const NAV_GROUPS: NavGroup[] = ['my-work', 'delivery', 'sales', 'finance', 'hr', 'administration', 'auth'];
const PAGE_TYPES: PageType[] = ['list', 'record', 'form', 'dashboard'];

/**
 * Every route App.tsx serves, with the names the map must publish (owner ruling 1 Dec 2026, map #3277;
 * vocabulary per docs/specs/measurement-contract.spec.md). A record id is written `:x` here because that is
 * exactly what the event must carry — never the value.
 */
const ROUTES: Array<[path: string, expected: { route: string; module: string; nav_group?: NavGroup; page_type?: PageType; section?: string }]> = [
  ['/', { route: '/', module: 'dashboard', page_type: 'dashboard' }],
  ['/home', { route: '/home', module: 'dashboard', page_type: 'dashboard' }],
  ['/login', { route: '/login', module: 'auth', nav_group: 'auth', page_type: 'form' }],
  ['/reset-password', { route: '/reset-password', module: 'auth', nav_group: 'auth', page_type: 'form' }],
  ['/update-password', { route: '/update-password', module: 'auth', nav_group: 'auth', page_type: 'form' }],
  ['/oauth/consent', { route: '/oauth/consent', module: 'auth', nav_group: 'auth', page_type: 'form' }],
  ['/privacy', { route: '/privacy', module: 'auth', nav_group: 'auth' }],
  ['/terms', { route: '/terms', module: 'auth', nav_group: 'auth' }],
  ['/settings/profile', { route: '/settings/profile', module: 'administration', nav_group: 'administration', page_type: 'form' }],
  ['/views', { route: '/views', module: 'views', page_type: 'list' }],
  ['/views/new', { route: '/views/new', module: 'views', page_type: 'form' }],
  ['/views/v1', { route: '/views/:viewId', module: 'views', page_type: 'list' }],
  ['/views/v1/edit', { route: '/views/:viewId/edit', module: 'views', page_type: 'form' }],
  ['/integrations', { route: '/integrations', module: 'administration', nav_group: 'administration', page_type: 'form' }],

  ['/timesheets', { route: '/timesheets', module: 'timesheets', nav_group: 'my-work', page_type: 'list' }],
  ['/timesheets/review', { route: '/timesheets/review', module: 'timesheets', nav_group: 'my-work', page_type: 'list' }],
  ['/expenses', { route: '/expenses', module: 'expenses', nav_group: 'my-work', page_type: 'list' }],
  ['/expenses/new', { route: '/expenses/new', module: 'expenses', nav_group: 'my-work', page_type: 'form' }],
  ['/expenses/c1', { route: '/expenses/:claimId', module: 'expenses', nav_group: 'my-work', page_type: 'record' }],
  ['/imprest', { route: '/imprest', module: 'imprest', nav_group: 'my-work', page_type: 'list' }],
  ['/imprest/f1', { route: '/imprest/:floatId', module: 'imprest', nav_group: 'my-work', page_type: 'record' }],
  ['/material-requests', { route: '/material-requests', module: 'material-requests', nav_group: 'my-work', page_type: 'list' }],
  ['/material-requests/new', { route: '/material-requests/new', module: 'material-requests', nav_group: 'my-work', page_type: 'form' }],
  ['/material-requests/settings', { route: '/material-requests/settings', module: 'material-requests', nav_group: 'my-work', page_type: 'form' }],
  ['/material-requests/r1', { route: '/material-requests/:requestId', module: 'material-requests', nav_group: 'my-work', page_type: 'record' }],
  ['/material-requests/r1/edit', { route: '/material-requests/:requestId/edit', module: 'material-requests', nav_group: 'my-work', page_type: 'form' }],
  ['/material-requests/r1/delivery-note', { route: '/material-requests/:requestId/delivery-note', module: 'material-requests', nav_group: 'my-work' }],
  ['/my-tasks', { route: '/my-tasks', module: 'my-tasks', nav_group: 'my-work', page_type: 'list' }],
  ['/tasks/t1', { route: '/tasks/:id', module: 'tasks', nav_group: 'my-work', page_type: 'record' }],

  ['/projects', { route: '/projects', module: 'projects', nav_group: 'delivery', page_type: 'list' }],
  ['/projects/new', { route: '/projects/new', module: 'projects', nav_group: 'delivery', page_type: 'form' }],
  ['/projects/work-in-hand', { route: '/projects/work-in-hand', module: 'projects', nav_group: 'delivery', page_type: 'list' }],
  ['/projects/p1', { route: '/projects/:projectId', module: 'projects', nav_group: 'delivery', page_type: 'record' }],
  ['/projects/p1/overview', { route: '/projects/:projectId/overview', module: 'projects', nav_group: 'delivery', page_type: 'record', section: 'overview' }],
  ['/projects/p1/orders', { route: '/projects/:projectId/orders', module: 'projects', nav_group: 'delivery', page_type: 'record', section: 'orders' }],
  ['/projects/p1/issues', { route: '/projects/:projectId/issues', module: 'projects', nav_group: 'delivery', page_type: 'record', section: 'issues' }],
  ['/projects/p1/budget', { route: '/projects/:projectId/:tab', module: 'projects', nav_group: 'delivery', page_type: 'record', section: 'budget' }],
  ['/work-orders', { route: '/work-orders', module: 'work-orders', nav_group: 'delivery', page_type: 'list' }],
  ['/work-orders/w1', { route: '/work-orders/:id', module: 'work-orders', nav_group: 'delivery', page_type: 'record' }],
  ['/work-orders/w1/material-completion', { route: '/work-orders/:id/material-completion', module: 'work-orders', nav_group: 'delivery', page_type: 'form' }],
  ...(['scope', 'cost', 'billing', 'material', 'checks', 'documents', 'issues', 'tasks'] as const).map((section): [string, { route: string; module: string; nav_group: NavGroup; page_type: PageType; section: string }] => [
    `/work-orders/w1/${section}`, { route: `/work-orders/:id/${section}`, module: 'work-orders', nav_group: 'delivery', page_type: 'record', section },
  ]),
  ['/procurement', { route: '/procurement', module: 'procurement', nav_group: 'delivery', page_type: 'list' }],
  ['/procurement/new', { route: '/procurement/new', module: 'procurement', nav_group: 'delivery', page_type: 'form' }],
  ['/procurement/q1', { route: '/procurement/:procurementId', module: 'procurement', nav_group: 'delivery', page_type: 'record' }],
  ['/procurement/q1/files', { route: '/procurement/:procurementId/:tab', module: 'procurement', nav_group: 'delivery', page_type: 'record', section: 'files' }],
  ['/procurement/q1/purchase-orders/o1/print', { route: '/procurement/:procurementId/purchase-orders/:orderId/print', module: 'procurement', nav_group: 'delivery' }],
  ['/purchase-types/settings', { route: '/purchase-types/settings', module: 'purchase-types', nav_group: 'delivery', page_type: 'form' }],
  ['/stock', { route: '/stock', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/stock/setup', { route: '/stock/setup', module: 'stock', nav_group: 'delivery', page_type: 'form' }],
  ['/stock/materials', { route: '/stock/materials', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/stock/documents', { route: '/stock/documents', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/stock/documents/d1', { route: '/stock/documents/:documentId', module: 'stock', nav_group: 'delivery', page_type: 'record' }],
  ['/stock/documents/d1/edit', { route: '/stock/documents/:documentId/edit', module: 'stock', nav_group: 'delivery', page_type: 'form' }],
  ['/stock/ledger', { route: '/stock/ledger', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/stock/reorder', { route: '/stock/reorder', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/stock/new/issue', { route: '/stock/new/:kind', module: 'stock', nav_group: 'delivery', page_type: 'form' }],
  ['/stock/transfers', { route: '/stock/transfers', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/stock/transfers/new', { route: '/stock/transfers/new', module: 'stock', nav_group: 'delivery', page_type: 'form' }],
  ['/stock/transfers/t1', { route: '/stock/transfers/:transferId', module: 'stock', nav_group: 'delivery', page_type: 'record' }],
  ['/stock/transfers/t1/print', { route: '/stock/transfers/:transferId/print', module: 'stock', nav_group: 'delivery' }],
  ['/stock/work-order-transfer', { route: '/stock/work-order-transfer', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/stock/work-order-transfer/t1', { route: '/stock/work-order-transfer/:transferId', module: 'stock', nav_group: 'delivery', page_type: 'record' }],
  ['/stock/usage-standards', { route: '/stock/usage-standards', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/stock/at-risk', { route: '/stock/at-risk', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/stock/opening', { route: '/stock/opening', module: 'stock', nav_group: 'delivery', page_type: 'list' }],
  ['/equipment', { route: '/equipment', module: 'equipment', nav_group: 'delivery', page_type: 'dashboard' }],
  ['/equipment/assets', { route: '/equipment/assets', module: 'equipment', nav_group: 'delivery', page_type: 'list' }],
  ['/equipment/assets/a1', { route: '/equipment/assets/:assetId', module: 'equipment', nav_group: 'delivery', page_type: 'record' }],
  ['/equipment/availability', { route: '/equipment/availability', module: 'equipment', nav_group: 'delivery', page_type: 'dashboard' }],
  ['/equipment/expiring', { route: '/equipment/expiring', module: 'equipment', nav_group: 'delivery', page_type: 'list' }],
  ['/equipment/people/pe1', { route: '/equipment/people/:personId', module: 'equipment', nav_group: 'delivery', page_type: 'record' }],
  ['/equipment-plans', { route: '/equipment-plans', module: 'equipment-plans', nav_group: 'delivery', page_type: 'list' }],
  ['/equipment-plans/settings', { route: '/equipment-plans/settings', module: 'equipment-plans', nav_group: 'delivery', page_type: 'form' }],
  ['/safety', { route: '/safety', module: 'safety', nav_group: 'delivery', page_type: 'dashboard' }],
  ['/safety-days/s1', { route: '/safety-days/:dayId', module: 'safety-days', nav_group: 'delivery', page_type: 'record' }],
  ['/site-reports', { route: '/site-reports', module: 'site-reports', nav_group: 'delivery', page_type: 'list' }],
  ['/site-reports/crews', { route: '/site-reports/crews', module: 'site-reports', nav_group: 'delivery', page_type: 'list' }],
  ['/site-reports/sr1', { route: '/site-reports/:reportId', module: 'site-reports', nav_group: 'delivery', page_type: 'record' }],
  ['/quantity-changes', { route: '/quantity-changes', module: 'quantity-changes', nav_group: 'delivery', page_type: 'list' }],
  ['/quantity-changes/q1', { route: '/quantity-changes/:requestId', module: 'quantity-changes', nav_group: 'delivery', page_type: 'record' }],
  ['/subcontract-certificates', { route: '/subcontract-certificates', module: 'subcontract-certificates', nav_group: 'delivery', page_type: 'list' }],
  ['/subcontract-certificates/sc1', { route: '/subcontract-certificates/:certificateId', module: 'subcontract-certificates', nav_group: 'delivery', page_type: 'record' }],
  ['/incidents', { route: '/incidents', module: 'incidents', nav_group: 'delivery', page_type: 'list' }],
  ['/incidents/closing-time', { route: '/incidents/closing-time', module: 'incidents', nav_group: 'delivery', page_type: 'dashboard' }],
  ['/incidents/i1', { route: '/incidents/:incidentId', module: 'incidents', nav_group: 'delivery', page_type: 'record' }],
  ['/approvals', { route: '/approvals', module: 'approvals', page_type: 'list' }],
  ['/meetings', { route: '/meetings', module: 'meetings', nav_group: 'delivery', page_type: 'list' }],
  ['/meetings/new', { route: '/meetings/new', module: 'meetings', nav_group: 'delivery', page_type: 'form' }],
  ['/meetings/m1', { route: '/meetings/:meetingId', module: 'meetings', nav_group: 'delivery', page_type: 'record' }],
  ['/calendar', { route: '/calendar', module: 'calendar', nav_group: 'delivery', page_type: 'list' }],

  ['/sales', { route: '/sales', module: 'sales', nav_group: 'sales', page_type: 'list' }],
  ['/sales/op1', { route: '/sales/:opportunityId', module: 'sales', nav_group: 'sales', page_type: 'record' }],
  ['/companies', { route: '/companies', module: 'companies', nav_group: 'sales', page_type: 'list' }],
  ['/companies/c1', { route: '/companies/:companyId', module: 'companies', nav_group: 'sales', page_type: 'record' }],
  ['/contacts', { route: '/contacts', module: 'contacts', nav_group: 'sales', page_type: 'list' }],
  ['/contacts/ct1', { route: '/contacts/:contactId', module: 'contacts', nav_group: 'sales', page_type: 'record' }],

  ['/finance', { route: '/finance', module: 'finance', nav_group: 'finance', page_type: 'dashboard' }],
  ['/finance/receivables', { route: '/finance/receivables', module: 'finance', nav_group: 'finance', page_type: 'list' }],
  ['/finance/billing-board', { route: '/finance/billing-board', module: 'finance', nav_group: 'finance', page_type: 'list' }],
  ['/finance/billing-plan', { route: '/finance/billing-plan', module: 'finance', nav_group: 'finance', page_type: 'list' }],
  ['/finance/receivables/invoices', { route: '/finance/receivables/invoices', module: 'finance', nav_group: 'finance', page_type: 'list' }],
  ['/finance/receivables/payments', { route: '/finance/receivables/payments', module: 'finance', nav_group: 'finance', page_type: 'list' }],
  ['/my', { route: '/my', module: 'my', nav_group: 'my-work', page_type: 'dashboard' }],
  ['/payment-requests', { route: '/payment-requests', module: 'payment-requests', nav_group: 'delivery', page_type: 'list' }],
  ['/payment-requests/new', { route: '/payment-requests/new', module: 'payment-requests', nav_group: 'delivery', page_type: 'form' }],
  ['/payment-requests/abc', { route: '/payment-requests/:id', module: 'payment-requests', nav_group: 'delivery', page_type: 'record' }],
  ['/finance/payment-lists', { route: '/finance/payment-lists', module: 'finance', nav_group: 'finance', page_type: 'list' }],
  ['/finance/payment-lists/abc', { route: '/finance/payment-lists/:id', module: 'finance', nav_group: 'finance', page_type: 'record' }],
  ['/finance/payables', { route: '/finance/payables', module: 'finance', nav_group: 'finance', page_type: 'list' }],
  ['/finance/reports', { route: '/finance/reports', module: 'finance', nav_group: 'finance', page_type: 'dashboard' }],
  ['/finance/work-in-hand', { route: '/finance/work-in-hand', module: 'finance', nav_group: 'finance', page_type: 'list' }],
  ['/finance/opening-balances', { route: '/finance/opening-balances', module: 'finance', nav_group: 'finance', page_type: 'list' }],
  ['/finance/statements', { route: '/finance/statements', module: 'finance', nav_group: 'finance', page_type: 'dashboard' }],
  ['/journals', { route: '/journals', module: 'journals', nav_group: 'finance', page_type: 'list' }],
  ['/sales-invoices', { route: '/sales-invoices', module: 'sales-invoices', nav_group: 'finance', page_type: 'list' }],
  ['/sales-invoices/si1', { route: '/sales-invoices/:invoiceId', module: 'sales-invoices', nav_group: 'finance', page_type: 'record' }],
  ['/incoming-payments', { route: '/incoming-payments', module: 'incoming-payments', nav_group: 'finance', page_type: 'list' }],
  ['/incoming-payments/ip1', { route: '/incoming-payments/:receiptId', module: 'incoming-payments', nav_group: 'finance', page_type: 'record' }],
  ['/revenue-by-project', { route: '/revenue-by-project', module: 'revenue-by-project', nav_group: 'finance', page_type: 'dashboard' }],
  ['/erp-purchases', { route: '/erp-purchases', module: 'erp-purchases', nav_group: 'finance', page_type: 'list' }],
  ['/financial-statements', { route: '/financial-statements', module: 'financial-statements', nav_group: 'finance', page_type: 'dashboard' }],
  ['/reports', { route: '/reports', module: 'reports', nav_group: 'finance', page_type: 'dashboard' }],

  ['/crews', { route: '/crews', module: 'crews', nav_group: 'hr', page_type: 'list' }],
  ['/leave', { route: '/leave', module: 'leave', nav_group: 'hr', page_type: 'list' }],
  ['/people', { route: '/people', module: 'people', nav_group: 'hr', page_type: 'list' }],
  ['/people/pe1', { route: '/people/:personId', module: 'people', nav_group: 'hr', page_type: 'record' }],
  ['/clearance', { route: '/clearance', module: 'clearance', nav_group: 'hr', page_type: 'list' }],
  ['/clearance/pe1', { route: '/clearance/:personId', module: 'clearance', nav_group: 'hr', page_type: 'record' }],
  ['/expiring-documents', { route: '/expiring-documents', module: 'expiring-documents', nav_group: 'hr', page_type: 'list' }],
  ['/master-data/people', { route: '/master-data/:kind', module: 'master-data', page_type: 'list' }],

  ['/administration', { route: '/administration', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/users', { route: '/administration/users', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/people', { route: '/administration/people', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/projects', { route: '/administration/projects', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/credits', { route: '/administration/credits', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/usage', { route: '/administration/usage', module: 'administration', nav_group: 'administration', page_type: 'dashboard' }],
  ['/administration/features', { route: '/administration/features', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/accounting', { route: '/administration/accounting', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/integrations', { route: '/administration/integrations', module: 'administration', nav_group: 'administration', page_type: 'form' }],
  ['/administration/all-settings', { route: '/administration/all-settings', module: 'administration', nav_group: 'administration', page_type: 'form' }],
  ['/administration/clearance', { route: '/administration/clearance', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/clearance/pe1', { route: '/administration/clearance/:personId', module: 'administration', nav_group: 'administration', page_type: 'record' }],
  ['/administration/exchange-rates', { route: '/administration/exchange-rates', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/fuel-price', { route: '/administration/fuel-price', module: 'administration', nav_group: 'administration', page_type: 'form' }],
  ['/administration/labour-cost', { route: '/administration/labour-cost', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/cost-attribution', { route: '/administration/cost-attribution', module: 'administration', nav_group: 'administration', page_type: 'form' }],
  ['/administration/terminology', { route: '/administration/terminology', module: 'administration', nav_group: 'administration', page_type: 'form' }],
  ['/administration/scheduled-reports', { route: '/administration/scheduled-reports', module: 'administration', nav_group: 'administration', page_type: 'list' }],
  ['/administration/not-yet-a-section', { route: '/administration/:section', module: 'administration', nav_group: 'administration', page_type: 'list' }],
];

/** Every published navigation names how it was opened: a page open, or a panel over the route (MR-2). */
const withPanelContext = <T extends object>(expected: T, panel_context: PanelContext = 'page') => ({ ...expected, panel_context });

describe('routeAnalyticsForPath names every App.tsx route (AC-MC-001: every served route has a registry entry whose route matches the canonical shapes, whose module is a known token, and which names a nav_group and a page_type)', () => {
  it.each(ROUTES)('%s', (path, expected) => {
    expect(routeAnalyticsForPath(path)).toEqual(withPanelContext(expected));
  });

  it('AC-MC-001 the published names stay inside the contract: no /unknown, and only the agreed nav groups and page types', () => {
    const given = ROUTES.map(([, expected]) => expected);
    expect(given.filter((entry) => entry.route === '/unknown')).toEqual([]);
    expect([...new Set(given.map((entry) => entry.nav_group).filter(Boolean))].sort()).toEqual([...NAV_GROUPS].sort());
    expect([...new Set(given.map((entry) => entry.page_type).filter(Boolean))].sort()).toEqual([...PAGE_TYPES].sort());
  });
});

describe('PII never leaves the browser (FR-MC-002: no raw path segment, id or query string is ever published)', () => {
  it('an email-shaped tab under a project is dropped, and the section is unnamed', () => {
    expect(routeAnalyticsForPath('/projects/abc-123/alice@example.com')).toEqual(withPanelContext({
      route: '/projects/:projectId/:tab', module: 'projects', nav_group: 'delivery', page_type: 'record',
    }));
  });

  it('a tab with spaces is dropped the same way', () => {
    expect(routeAnalyticsForPath('/projects/abc-123/tab with spaces').section).toBeUndefined();
  });

  it('a procurement tab follows the same rule', () => {
    expect(routeAnalyticsForPath('/procurement/q1/alice@example.com')).toEqual(withPanelContext({
      route: '/procurement/:procurementId/:tab', module: 'procurement', nav_group: 'delivery', page_type: 'record',
    }));
  });

  it('a record id is never published: only the pattern, the module and the section leave', () => {
    const result = routeAnalyticsForPath('/work-orders/alice@example.com?tab=open#cost');
    expect(result).toEqual(withPanelContext({ route: '/work-orders/:id', module: 'work-orders', nav_group: 'delivery', page_type: 'record' }));
    expect(JSON.stringify(result)).not.toContain('alice@example.com');
    expect(JSON.stringify(result)).not.toContain('tab=open');
    expect(JSON.stringify(result)).not.toContain('cost');
  });

  it('an address no screen serves names nothing', () => {
    expect(routeAnalyticsForPath('/client-name')).toEqual({ route: '/unknown', module: 'unknown', panel_context: 'page' });
    expect(routeAnalyticsForPath('/alice@example.com')).toEqual({ route: '/unknown', module: 'unknown', panel_context: 'page' });
    expect(routeAnalyticsForPath('/work-orders/abc/not-a-screen')).toEqual({ route: '/unknown', module: 'unknown', panel_context: 'page' });
    expect(routeAnalyticsForPath('/stock/alice@example.com')).toEqual({ route: '/unknown', module: 'unknown', panel_context: 'page' });
  });
});

describe('a record opened as a panel over a list (AC-MC-005: the panel is one open of the underlying route, and the event carries panel_context)', () => {
  it('sales, journals and the timesheet queue open as the underlying list with panel context', () => {
    for (const [path, module, nav_group] of [
      ['/sales?open=op1', 'sales', 'sales'],
      ['/journals?open=j1', 'journals', 'finance'],
      ['/timesheets/review?open=ts1', 'timesheets', 'my-work'],
    ] as const) {
      expect(routeAnalyticsForPath(path)).toEqual(withPanelContext({ route: path.split('?')[0], module, nav_group, page_type: 'list' }, 'panel'));
    }
  });

  it('the same address without ?open stays the list page as a page open, and the id is never published', () => {
    expect(routeAnalyticsForPath('/sales')).toEqual(withPanelContext({ route: '/sales', module: 'sales', nav_group: 'sales', page_type: 'list' }));
    const open = routeAnalyticsForPath('/journals?open=9c1d2e3f-0000-4000-8000-000000000001');
    expect(open).toMatchObject({ route: '/journals', page_type: 'list', panel_context: 'panel' });
    expect(JSON.stringify(open)).not.toContain('9c1d2e3f');
  });

  it('only the three list pages open a panel: ?open elsewhere is a page open', () => {
    expect(routeAnalyticsForPath('/projects?open=p1')).toEqual(withPanelContext({ route: '/projects', module: 'projects', nav_group: 'delivery', page_type: 'list' }));
  });
});

describe('no registered route reports as /unknown (#3584)', () => {
  /** Registered paths that legitimately have no analytics name. Each needs a reason; add none without one. */
  const NAMED_EXCEPTIONS: Record<string, string> = {
    '/*': 'the catch-all 404 page names no screen',
    '/component-gallery': 'a development page of component samples; the published app does not register it',
    '/work-orders/:id/:area': 'each served area has its own named pattern; an area no screen serves stays unknown',
  };

  // The route table moved from App.tsx to appRoutes.tsx in #3617; read both so a route in either counts.
  const appSource = ['App.tsx', 'appRoutes.tsx'].map((f) => readFileSync(resolve(__dirname, '../../../', f), 'utf8')).join('\n');
  const registered = [...new Set([
    ...[...appSource.matchAll(/\bpath:\s*'(\/[^']*)'/g)].map((m) => m[1]),
    ...LIGHT_ROUTE_PATHS,
  ])];

  it('reads a real list of registered routes', () => {
    expect(registered.length).toBeGreaterThan(100);
  });

  it('the three routes the owner flagged are named', () => {
    for (const path of ['/my', '/finance/receivables/invoices', '/finance/receivables/payments']) {
      expect(routeAnalyticsForPath(path).route, path).not.toBe('/unknown');
    }
  });

  it('every registered route has a name, or is a listed exception', () => {
    const unnamed = registered
      .filter((path) => !(path in NAMED_EXCEPTIONS))
      // A `:param` segment stands for any one value; a sample value stands in for it.
      .filter((path) => routeAnalyticsForPath(path.replace(/:[A-Za-z]+/g, 'x1')).route === '/unknown');
    expect(unnamed).toEqual([]);
  });

  it('a listed exception still needs its entry', () => {
    const stale = Object.keys(NAMED_EXCEPTIONS).filter((path) => !registered.includes(path));
    expect(stale).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { routeAnalyticsForPath } from './route';

describe('routeAnalyticsForPath', () => {
  it('AC-PH-011: strips UUIDs and query strings from project detail routes', () => {
    expect(routeAnalyticsForPath('/projects/d0000000-0000-0000-0000-000000000001?x=y')).toEqual({
      route: '/projects/:projectId',
      module: 'projects',
    });
  });

  it('tracks project tabs as safe patterns', () => {
    expect(routeAnalyticsForPath('/projects/d0000000-0000-0000-0000-000000000001/budget')).toEqual({
      route: '/projects/:projectId/:tab',
      module: 'projects',
      tab_id: 'budget',
    });
  });

  it('tracks procurement detail as a safe pattern', () => {
    expect(routeAnalyticsForPath('/procurement/60000000-0000-0000-0000-000000000001')).toEqual({
      route: '/procurement/:procurementId',
      module: 'procurement',
    });
  });

  it('maps root path to dashboard', () => {
    expect(routeAnalyticsForPath('/')).toEqual({ route: '/', module: 'dashboard' });
  });

  it('maps login path to auth module', () => {
    expect(routeAnalyticsForPath('/login')).toEqual({ route: '/login', module: 'auth' });
  });

  it('strips query strings from all paths', () => {
    expect(routeAnalyticsForPath('/projects?tab=all')).toEqual({
      route: '/projects',
      module: 'projects',
    });
  });

  it('maps /projects to projects module', () => {
    expect(routeAnalyticsForPath('/projects')).toEqual({
      route: '/projects',
      module: 'projects',
    });
  });

  it('maps /procurement to procurement module', () => {
    expect(routeAnalyticsForPath('/procurement')).toEqual({
      route: '/procurement',
      module: 'procurement',
    });
  });

  it('maps sales detail to sales module', () => {
    expect(routeAnalyticsForPath('/sales/abc123')).toEqual({
      route: '/sales/:opportunityId',
      module: 'sales',
    });
  });

  it('falls back unknown segments to their module name', () => {
    expect(routeAnalyticsForPath('/settings')).toEqual({
      route: '/settings',
      module: 'settings',
    });
  });

  describe('route sanitization — PII / unknown route protection', () => {
    it('AC-PH-ROUTE-001: email-like tab_id under /projects/:id is replaced with "unknown_tab"', () => {
      expect(routeAnalyticsForPath('/projects/abc-123/alice@example.com')).toEqual({
        route: '/projects/:projectId/:tab',
        module: 'projects',
        tab_id: 'unknown_tab',
      });
    });

    it('AC-PH-ROUTE-002: tab_id with special characters is replaced with "unknown_tab"', () => {
      expect(routeAnalyticsForPath('/projects/abc-123/tab with spaces')).toEqual({
        route: '/projects/:projectId/:tab',
        module: 'projects',
        tab_id: 'unknown_tab',
      });
    });

    it('AC-PH-ROUTE-003: unknown top-level route like /client-name uses route:"/unknown" and module:"unknown"', () => {
      expect(routeAnalyticsForPath('/client-name')).toEqual({
        route: '/unknown',
        module: 'unknown',
      });
    });

    it('AC-PH-ROUTE-004: email as top-level route uses route:"/unknown" and module:"unknown"', () => {
      expect(routeAnalyticsForPath('/alice@example.com')).toEqual({
        route: '/unknown',
        module: 'unknown',
      });
    });
  });

  describe('App.tsx top-level routes', () => {
    it('AC-PH-ROUTE-005: maps /approvals to route:"/approvals" and module:"approvals"', () => {
      expect(routeAnalyticsForPath('/approvals')).toEqual({
        route: '/approvals',
        module: 'approvals',
      });
    });

    it('AC-PH-ROUTE-006: maps /timesheets to route:"/timesheets" and module:"timesheets"', () => {
      expect(routeAnalyticsForPath('/timesheets')).toEqual({
        route: '/timesheets',
        module: 'timesheets',
      });
    });

    it('AC-PH-ROUTE-007: maps /companies to route:"/companies" and module:"companies"', () => {
      expect(routeAnalyticsForPath('/companies')).toEqual({
        route: '/companies',
        module: 'companies',
      });
    });

    it('AC-PH-ROUTE-008: maps /incidents to route:"/incidents" and module:"incidents"', () => {
      expect(routeAnalyticsForPath('/incidents')).toEqual({
        route: '/incidents',
        module: 'incidents',
      });
    });

    it('AC-PH-ROUTE-009: maps /my-tasks to route:"/my-tasks" and module:"my-tasks"', () => {
      expect(routeAnalyticsForPath('/my-tasks')).toEqual({
        route: '/my-tasks',
        module: 'my-tasks',
      });
    });

    it('AC-PH-ROUTE-010: maps /reports to route:"/reports" and module:"reports"', () => {
      expect(routeAnalyticsForPath('/reports')).toEqual({
        route: '/reports',
        module: 'reports',
      });
    });

    it('AC-PH-ROUTE-011: maps /administration to route:"/administration" and module:"administration"', () => {
      expect(routeAnalyticsForPath('/administration')).toEqual({
        route: '/administration',
        module: 'administration',
      });
    });

    it('AC-ADMIA-004: normalizes Administration child paths to a safe section route', () => {
      expect(routeAnalyticsForPath('/administration/usage')).toEqual({
        route: '/administration/:section',
        module: 'administration',
        tab_id: 'usage',
      });
      expect(routeAnalyticsForPath('/administration/projects')).toEqual({
        route: '/administration/:section',
        module: 'administration',
        tab_id: 'projects',
      });
      expect(routeAnalyticsForPath('/administration/accounting?org_id=secret#budget-account-map')).toEqual({
        route: '/administration/:section',
        module: 'administration',
        tab_id: 'accounting',
      });
    });

    it('AC-ADMIA-004: never leaks an Administration id, query value, or fragment into analytics', () => {
      const result = routeAnalyticsForPath(
        '/administration/features/9f3a-uuid?user_email=alice@example.com#private-fragment',
      );

      expect(result).toEqual({
        route: '/administration/:section',
        module: 'administration',
        tab_id: 'features',
      });
      expect(JSON.stringify(result)).not.toContain('9f3a-uuid');
      expect(JSON.stringify(result)).not.toContain('alice@example.com');
      expect(JSON.stringify(result)).not.toContain('private-fragment');
    });
  });

  describe('work-order routes get a name (#3249)', () => {
    it('AC-PH-ROUTE-012: the work-order list and its own page are named, not /unknown', () => {
      expect(routeAnalyticsForPath('/work-orders')).toEqual({
        route: '/work-orders',
        module: 'work-orders',
      });
      expect(routeAnalyticsForPath('/work-orders/7d1c2b40-0000-4000-8000-000000000001')).toEqual({
        route: '/work-orders/:id',
        module: 'work-orders',
      });
    });

    it('AC-PH-ROUTE-013: the material completion screen keeps its own pattern', () => {
      expect(routeAnalyticsForPath('/work-orders/7d1c2b40-0000-4000-8000-000000000001/material-completion')).toEqual({
        route: '/work-orders/:id/material-completion',
        module: 'work-orders',
      });
    });

    it('AC-PH-ROUTE-014: a work-order id is dropped, so no record id or PII ever leaves the browser', () => {
      const result = routeAnalyticsForPath('/work-orders/alice@example.com?tab=open#cost');
      expect(result).toEqual({ route: '/work-orders/:id', module: 'work-orders' });
      expect(JSON.stringify(result)).not.toContain('alice@example.com');
      expect(JSON.stringify(result)).not.toContain('tab=open');
      expect(JSON.stringify(result)).not.toContain('cost');
    });
  });

  describe('the other main routes are named too (#3088, #3182)', () => {
    it.each([
      ['/safety', '/safety', 'safety'],
      ['/safety-days/a1b2c3d4-0000-4000-8000-000000000001', '/safety-days/:dayId', 'safety'],
      ['/imprest', '/imprest', 'imprest'],
      ['/imprest/9c1d2e3f-0000-4000-8000-000000000001', '/imprest/:floatId', 'imprest'],
      ['/equipment', '/equipment', 'equipment'],
      ['/equipment/assets', '/equipment/assets', 'equipment'],
      ['/equipment/assets/9c1d2e3f-0000-4000-8000-000000000001', '/equipment/assets/:assetId', 'equipment'],
      ['/equipment/availability', '/equipment/availability', 'equipment'],
      ['/equipment/expiring', '/equipment/expiring', 'equipment'],
      ['/equipment/people/9c1d2e3f-0000-4000-8000-000000000001', '/equipment/people/:personId', 'equipment'],
      ['/equipment-plans', '/equipment-plans', 'equipment-plans'],
      ['/equipment-plans/settings', '/equipment-plans/settings', 'equipment-plans'],
      ['/site-reports', '/site-reports', 'site-reports'],
      ['/site-reports/crews', '/site-reports/crews', 'site-reports'],
      ['/site-reports/9c1d2e3f-0000-4000-8000-000000000001', '/site-reports/:reportId', 'site-reports'],
      ['/quantity-changes', '/quantity-changes', 'quantity-changes'],
      ['/quantity-changes/9c1d2e3f-0000-4000-8000-000000000001', '/quantity-changes/:requestId', 'quantity-changes'],
      ['/subcontract-certificates', '/subcontract-certificates', 'subcontract-certificates'],
      ['/subcontract-certificates/9c1d2e3f-0000-4000-8000-000000000001', '/subcontract-certificates/:certificateId', 'subcontract-certificates'],
      ['/crews', '/crews', 'crews'],
      ['/leave', '/leave', 'leave'],
      ['/meetings', '/meetings', 'meetings'],
      ['/meetings/new', '/meetings/new', 'meetings'],
      ['/meetings/9c1d2e3f-0000-4000-8000-000000000001', '/meetings/:meetingId', 'meetings'],
      ['/expenses', '/expenses', 'expenses'],
      ['/expenses/new', '/expenses/new', 'expenses'],
      ['/expenses/9c1d2e3f-0000-4000-8000-000000000001', '/expenses/:claimId', 'expenses'],
      ['/material-requests', '/material-requests', 'material-requests'],
      ['/material-requests/new', '/material-requests/new', 'material-requests'],
      ['/material-requests/settings', '/material-requests/settings', 'material-requests'],
      ['/material-requests/9c1d2e3f-0000-4000-8000-000000000001', '/material-requests/:requestId', 'material-requests'],
      ['/material-requests/9c1d2e3f-0000-4000-8000-000000000001/edit', '/material-requests/:requestId/edit', 'material-requests'],
      ['/material-requests/9c1d2e3f-0000-4000-8000-000000000001/delivery-note', '/material-requests/:requestId/delivery-note', 'material-requests'],
      ['/purchase-types/settings', '/purchase-types/settings', 'procurement'],
      ['/contacts', '/contacts', 'contacts'],
      ['/contacts/9c1d2e3f-0000-4000-8000-000000000001', '/contacts/:contactId', 'contacts'],
      ['/master-data/people', '/master-data/:kind', 'administration'],
      ['/views', '/views', 'views'],
      ['/views/new', '/views/new', 'views'],
      ['/views/9c1d2e3f-0000-4000-8000-000000000001', '/views/:viewId', 'views'],
      ['/views/9c1d2e3f-0000-4000-8000-000000000001/edit', '/views/:viewId/edit', 'views'],
      ['/stock', '/stock', 'stock'],
      ['/stock/setup', '/stock/setup', 'stock'],
      ['/stock/documents', '/stock/documents', 'stock'],
      ['/stock/documents/9c1d2e3f-0000-4000-8000-000000000001', '/stock/documents/:documentId', 'stock'],
      ['/stock/documents/9c1d2e3f-0000-4000-8000-000000000001/edit', '/stock/documents/:documentId/edit', 'stock'],
      ['/stock/ledger', '/stock/ledger', 'stock'],
      ['/stock/reorder', '/stock/reorder', 'stock'],
      ['/stock/new/issue', '/stock/new/:kind', 'stock'],
      ['/stock/transfers', '/stock/transfers', 'stock'],
      ['/stock/transfers/new', '/stock/transfers/new', 'stock'],
      ['/stock/transfers/9c1d2e3f-0000-4000-8000-000000000001', '/stock/transfers/:transferId', 'stock'],
      ['/stock/transfers/9c1d2e3f-0000-4000-8000-000000000001/print', '/stock/transfers/:transferId/print', 'stock'],
      ['/stock/work-order-transfer', '/stock/work-order-transfer', 'stock'],
      ['/stock/work-order-transfer/9c1d2e3f-0000-4000-8000-000000000001', '/stock/work-order-transfer/:transferId', 'stock'],
      ['/stock/usage-standards', '/stock/usage-standards', 'stock'],
      ['/stock/at-risk', '/stock/at-risk', 'stock'],
      ['/stock/opening', '/stock/opening', 'stock'],
      ['/finance', '/finance', 'finance'],
      ['/finance/receivables', '/finance/receivables', 'finance'],
      ['/finance/billing-board', '/finance/billing-board', 'finance'],
      ['/finance/billing-plan', '/finance/billing-plan', 'finance'],
      ['/finance/payables', '/finance/payables', 'finance'],
      ['/finance/reports', '/finance/reports', 'finance'],
      ['/finance/work-in-hand', '/finance/work-in-hand', 'finance'],
      ['/finance/opening-balances', '/finance/opening-balances', 'finance'],
      ['/finance/statements', '/finance/statements', 'finance'],
      ['/journals', '/journals', 'journals'],
      ['/sales-invoices', '/sales-invoices', 'sales-invoices'],
      ['/sales-invoices/9c1d2e3f-0000-4000-8000-000000000001', '/sales-invoices/:invoiceId', 'sales-invoices'],
      ['/incoming-payments', '/incoming-payments', 'incoming-payments'],
      ['/incoming-payments/9c1d2e3f-0000-4000-8000-000000000001', '/incoming-payments/:receiptId', 'incoming-payments'],
      ['/revenue-by-project', '/revenue-by-project', 'revenue-by-project'],
      ['/erp-purchases', '/erp-purchases', 'erp-purchases'],
      ['/financial-statements', '/financial-statements', 'financial-statements'],
      ['/integrations', '/integrations', 'integrations'],
      ['/home', '/home', 'dashboard'],
    ])('AC-PH-ROUTE-015: names %s', (path, route, module) => {
      expect(routeAnalyticsForPath(path)).toEqual({ route, module });
    });

    it('AC-PH-ROUTE-016: a shape no main route has stays /unknown, so a stray path never names itself', () => {
      expect(routeAnalyticsForPath('/work-orders/abc/not-a-screen')).toEqual({ route: '/unknown', module: 'unknown' });
      expect(routeAnalyticsForPath('/stock/alice@example.com')).toEqual({ route: '/unknown', module: 'unknown' });
      expect(routeAnalyticsForPath('/finance/9c1d2e3f-0000-4000-8000-000000000001')).toEqual({ route: '/unknown', module: 'unknown' });
    });

    it('AC-PH-ROUTE-017: the ids dropped by the new patterns never reach the event', () => {
      const result = routeAnalyticsForPath('/material-requests/9c1d2e3f-0000-4000-8000-000000000001?name=Arief+Said#note');
      expect(result).toEqual({ route: '/material-requests/:requestId', module: 'material-requests' });
      expect(JSON.stringify(result)).not.toContain('9c1d2e3f');
      expect(JSON.stringify(result)).not.toContain('Arief');
    });
  });
});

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

  // Owner ask (1 Dec 2026): production opens were landing in `/unknown`, so a slow open could not
  // be attributed to a screen at all. These are real App.tsx routes that fell through.
  describe('routes that used to fall into /unknown', () => {
    it('names plain top-level pages', () => {
      expect(routeAnalyticsForPath('/home')).toEqual({ route: '/home', module: 'home' });
      expect(routeAnalyticsForPath('/crews')).toEqual({ route: '/crews', module: 'crews' });
      expect(routeAnalyticsForPath('/leave')).toEqual({ route: '/leave', module: 'leave' });
      expect(routeAnalyticsForPath('/material-requests')).toEqual({
        route: '/material-requests',
        module: 'material-requests',
      });
    });

    it('publishes a record page as its pattern, never the id', () => {
      expect(routeAnalyticsForPath('/contacts/d0000000-0000-0000-0000-000000000001')).toEqual({
        route: '/contacts/:contactId',
        module: 'contacts',
      });
      expect(routeAnalyticsForPath('/material-requests/60000000-0000-0000-0000-000000000001/edit')).toEqual({
        route: '/material-requests/:materialRequestId',
        module: 'material-requests',
      });
      expect(routeAnalyticsForPath('/site-reports/abc123')).toEqual({
        route: '/site-reports/:reportId',
        module: 'site-reports',
      });
    });

    it('keeps a literal page segment literal (create pages are their own screen)', () => {
      expect(routeAnalyticsForPath('/expenses/new')).toEqual({ route: '/expenses/new', module: 'expenses' });
      expect(routeAnalyticsForPath('/projects/new')).toEqual({ route: '/projects/new', module: 'projects' });
      expect(routeAnalyticsForPath('/projects/work-in-hand')).toEqual({
        route: '/projects/work-in-hand',
        module: 'projects',
      });
    });

    it('names a section module by its section, as Administration already does', () => {
      expect(routeAnalyticsForPath('/stock/documents')).toEqual({
        route: '/stock/:section',
        module: 'stock',
        tab_id: 'documents',
      });
      expect(routeAnalyticsForPath('/finance/receivables')).toEqual({
        route: '/finance/:section',
        module: 'finance',
        tab_id: 'receivables',
      });
      expect(routeAnalyticsForPath('/equipment/assets/9f3a-uuid')).toEqual({
        route: '/equipment/:section',
        module: 'equipment',
        tab_id: 'assets',
      });
    });

    it('never publishes a record id or an email in place of a section', () => {
      const id = routeAnalyticsForPath('/stock/documents/9f3a-uuid');
      expect(id).toEqual({ route: '/stock/:section', module: 'stock', tab_id: 'documents' });
      expect(JSON.stringify(routeAnalyticsForPath('/equipment/alice@example.com'))).not.toContain('alice@example.com');
      expect(JSON.stringify(routeAnalyticsForPath('/safety-days/9f3a-uuid'))).not.toContain('9f3a-uuid');
    });

    it('still refuses an unlisted top-level segment', () => {
      expect(routeAnalyticsForPath('/client-name/secret')).toEqual({ route: '/unknown', module: 'unknown' });
    });
  });
});

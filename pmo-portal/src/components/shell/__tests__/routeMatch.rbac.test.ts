import { describe, it, expect } from 'vitest';
import { modulesForRole } from '../routeMatch';
import { UserRole } from '../../../../types';

/**
 * AC-W3-N3 — ⌘K Navigate items are filtered by the viewer's real role.
 *
 * The Rail and ⌘K share role-filtered destinations. Engineers reach Procurement
 * for their own requests; Sales, Companies and Administration retain their gates.
 *
 * AC-W3-N4 — /my-tasks is reachable via ⌘K Navigate.
 *
 * My Tasks is the Engineer's primary destination but was absent from MODULES,
 * making it unreachable via ⌘K. It is added with roles [Engineer, Admin].
 */
describe('modulesForRole (AC-W3-N3 + AC-W3-N4)', () => {
  // ── AC-W3-N3 ─────────────────────────────────────────────────────────────

  it('Finance area is navigable to Executive, Finance and Admin; PM and Engineer only the gated billing plan', () => {
    const destinations = ['/finance', '/finance/billing-board', '/finance/receivables', '/finance/payables', '/finance/payment-lists', '/finance/reports', '/finance/statements'];
    for (const role of [UserRole.Admin, UserRole.Executive, UserRole.Finance]) {
      expect(modulesForRole(role).filter((module) => module.module.startsWith('finance')).map((module) => module.path)).toEqual(destinations);
    }
    expect(modulesForRole(UserRole.ProjectManager).filter((module) => module.module.startsWith('finance')).map((module) => [module.path, module.permission])).toEqual([['/finance/billing-plan', ['view', 'billingPlan']]]);
    expect(modulesForRole(UserRole.Engineer).filter((module) => module.module.startsWith('finance')).map((module) => [module.path, module.permission])).toEqual([['/finance/billing-plan', ['view', 'billingPlan']]]);
  });

  it('AC-W3-N3: Engineer does NOT see Sales Pipeline in Navigate', () => {
    const items = modulesForRole(UserRole.Engineer);
    expect(items.map((m) => m.module)).not.toContain('sales');
  });

  it('AC-BQS-008: Engineer reaches Procurement for their own requests in Navigate', () => {
    const items = modulesForRole(UserRole.Engineer);
    expect(items.find((m) => m.module === 'procurement')?.path).toBe('/procurement');
  });

  it('AC-W3-N3: Engineer does NOT see Companies in Navigate', () => {
    const items = modulesForRole(UserRole.Engineer);
    expect(items.map((m) => m.module)).not.toContain('companies');
  });

  it('AC-W3-N3: Engineer does NOT see Administration in Navigate', () => {
    const items = modulesForRole(UserRole.Engineer);
    expect(items.map((m) => m.module)).not.toContain('administration');
  });

  it('AC-W3-N3: Admin sees ALL modules (Sales, Procurement, Companies, Administration, My Tasks)', () => {
    const modules = modulesForRole(UserRole.Admin).map((m) => m.module);
    expect(modules).toContain('sales');
    expect(modules).toContain('procurement');
    expect(modules).toContain('companies');
    expect(modules).toContain('administration');
    expect(modules).toContain('my-tasks');
  });

  it('UXS-007: PM can discover assigned work without changing Executive access', () => {
    const modules = modulesForRole(UserRole.ProjectManager);
    expect(modules.map((m) => m.module)).toContain('my-tasks');
    expect(modules.find((m) => m.module === 'my-tasks')?.path).toBe('/my-tasks');
    expect(modules.find((m) => m.module === 'my-tasks')?.roles).toContain(UserRole.ProjectManager);
    expect(modulesForRole(UserRole.Executive).map((m) => m.module)).not.toContain('my-tasks');
    const vendors = modules.find((m) => m.module === 'vendors');
    expect(vendors).toMatchObject({ path: '/companies?type=Vendor', labelKey: 'shell.nav.vendors' });
  });

  it('AC-W3-N3: Finance sees Sales, Procurement, Companies, FX Administration and My Tasks', () => {
    const items = modulesForRole(UserRole.Finance);
    const modules = items.map((m) => m.module);
    expect(modules).toContain('sales');
    expect(modules).toContain('procurement');
    expect(modules).toContain('companies');
    expect(modules).toContain('administration');
    expect(items.find((m) => m.module === 'administration')?.path).toBe('/administration/exchange-rates');
    expect(modules).toContain('my-tasks');
  });

  it('AC-FX-010: Admin and Executive retain the existing Administration palette entry', () => {
    expect(modulesForRole(UserRole.Admin).find((m) => m.module === 'administration')?.path).toBe('/administration');
    expect(modulesForRole(UserRole.Executive).find((m) => m.module === 'administration')?.path).toBe('/administration');
  });

  // ── AC-W3-N4 ─────────────────────────────────────────────────────────────

  it('AC-W3-N4: Engineer DOES see My Tasks in Navigate', () => {
    const items = modulesForRole(UserRole.Engineer);
    expect(items.map((m) => m.module)).toContain('my-tasks');
  });

  it('AC-TASK-FIN-001: Finance sees My Tasks in Navigate (works assigned tasks like an Engineer)', () => {
    const items = modulesForRole(UserRole.Finance);
    expect(items.map((m) => m.module)).toContain('my-tasks');
  });

  it('AC-W3-N4: Engineer sees Dashboard, Projects, Timesheets, Incidents and My Tasks (expected set)', () => {
    const modules = modulesForRole(UserRole.Engineer).map((m) => m.module);
    expect(modules).toContain('dashboard');
    expect(modules).toContain('projects');
    expect(modules).toContain('timesheets');
    expect(modules).toContain('incidents');
    expect(modules).toContain('my-tasks');
  });
});

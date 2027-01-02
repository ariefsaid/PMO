import { expect, it } from 'vitest';
import { UserRole } from '@/types';
import { visibleNavItems } from '@/src/components/shell/Rail';
import { modulesForRole } from '@/src/components/shell/routeMatch';
import { can, type PolicyContext } from './policy';

// REQ-28: who reads daily profit. The screen, its menu entry and the item on a project ask this one rule. UX only: dp_may_read decides for each project.
const reads = (realRole: PolicyContext['realRole'], builtInRoleKey: string | null = null) => can('view', 'dailyProfit', { realRole, builtInRoleKey });
const inMenu = (role: UserRole, builtInRoleKey: string | null) => visibleNavItems({
  role, realRole: role, featureEnabled: () => true, canViewStatements: true, userViewsEnabled: true, hasEligibleTimesheets: false, may: (action, entity) => can(action, entity, { realRole: role, builtInRoleKey }),
}).some((item) => item.to === '/daily-profit');

it.each(['Admin', 'Executive', 'Finance', 'Project Manager'] as const)('REQ-28 a %s reads daily profit and has the menu entry', (role) => {
  expect(reads(role)).toBe(true);
  expect(inMenu(role as UserRole, null)).toBe(true);
});

it.each(['project_control_manager', 'operational_manager'])('REQ-28 a holder of %s reads daily profit at every access level, and has the menu entry', (key) => {
  for (const role of ['Engineer', 'Project Manager'] as const) {
    expect(reads(role, key)).toBe(true);
    expect(inMenu(role as UserRole, key)).toBe(true);
  }
});

it.each([null, 'engineer', 'site_supervisor', 'quantity_surveyor', 'hr_officer'])('REQ-28 an Engineer with the job role %s reads no daily profit and has no menu entry', (key) => {
  expect(reads('Engineer', key)).toBe(false);
  expect(inMenu(UserRole.Engineer, key)).toBe(false);
});

it('the search palette asks the same rule', () => {
  expect(modulesForRole(UserRole.Engineer).find((entry) => entry.module === 'daily-profit')?.permission).toEqual(['view', 'dailyProfit']);
});

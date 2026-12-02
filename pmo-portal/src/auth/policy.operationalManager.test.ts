// Operational Manager (2911, #1407): UX mirror only; activate_budget_version and the read policies decide.
import { describe, expect, it } from 'vitest';
import { can, listsOwnProjectsOnly, moneyScoped, type PolicyContext, type Role } from './policy';

const as = (realRole: Role, builtInRoleKey: string | null, record?: PolicyContext['record']): PolicyContext =>
  ({ realRole, builtInRoleKey, currentUserId: 'me', record });
const draft = (created_by: string | null, editor_ids: string[] = []) => ({ status: 'Draft', created_by, editor_ids });

describe('Operational Manager', () => {
  it('AC-OPM-004 activates a Draft someone else drafted, never one they drafted or edited', () => {
    expect(can('transition', 'budgetVersion', as('Project Manager', 'operational_manager', draft('pm', ['pm'])))).toBe(true);
    expect(can('transition', 'budgetVersion', as('Project Manager', 'operational_manager', draft('pm', ['pm', 'me'])))).toBe(false);
    expect(can('transition', 'budgetVersion', as('Project Manager', 'operational_manager', draft('me', ['me'])))).toBe(false);
    expect(can('transition', 'budgetVersion', as('Project Manager', 'operational_manager', draft(null)))).toBe(false);
    expect(can('transition', 'budgetVersion', as('Project Manager', 'operational_manager', { ...draft('pm'), status: 'Active' }))).toBe(false);
  });

  it('AC-OPM-004 a Project Manager, any other Project Manager-level role, or one with no job role still does not activate', () => {
    for (const key of ['project_manager', 'deputy_project_manager', 'construction_manager', null]) {
      expect(can('transition', 'budgetVersion', as('Project Manager', key, draft('pm')))).toBe(false);
    }
  });

  it('AC-OPM-002 reads every project, not only the ones they manage', () => {
    expect(moneyScoped('Project Manager', 'operational_manager')).toBe(false);
    expect(listsOwnProjectsOnly('Project Manager', 'operational_manager')).toBe(false);
    expect(listsOwnProjectsOnly('Project Manager', 'project_manager')).toBe(true);
    expect(listsOwnProjectsOnly('Project Manager', 'construction_manager')).toBe(true);
    expect(listsOwnProjectsOnly('Finance', null)).toBe(false);
  });

  it('AC-OPM-005 is not offered the finance module', () => {
    expect(can('view', 'finance', as('Project Manager', 'operational_manager'))).toBe(false);
  });
});

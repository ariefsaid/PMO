import { describe, expect, it } from 'vitest';
import { can } from './policy';

// #3194 FR-TTPL-006/020/021. UX mirror only (ADR-0016): set_task_template / apply_task_template decide.
describe('can() — task templates (AC-TTPL-019)', () => {
  it('AC-TTPL-019 only an Admin manages task templates', () => {
    expect(can('manage', 'taskTemplate', { realRole: 'Admin' })).toBe(true);
    for (const realRole of ['Executive', 'Project Manager', 'Finance', 'Engineer'] as const) {
      expect(can('manage', 'taskTemplate', { realRole })).toBe(false);
    }
    expect(can('manage', 'taskTemplate', { realRole: 'Engineer', builtInRoleKey: 'planner' })).toBe(false);
  });

  it('AC-TTPL-019 Admin, Executive, Project Manager and a held planner apply; Finance and other Engineers do not', () => {
    for (const realRole of ['Admin', 'Executive', 'Project Manager'] as const) {
      expect(can('apply', 'taskTemplate', { realRole })).toBe(true);
    }
    expect(can('apply', 'taskTemplate', { realRole: 'Engineer', builtInRoleKey: 'planner' })).toBe(true);
    expect(can('apply', 'taskTemplate', { realRole: 'Engineer' })).toBe(false);
    expect(can('apply', 'taskTemplate', { realRole: 'Engineer', builtInRoleKey: 'site_supervisor' })).toBe(false);
    expect(can('apply', 'taskTemplate', { realRole: 'Finance', builtInRoleKey: 'billing_officer' })).toBe(false);
  });

  it('AC-TTPL-019 a light account never applies', () => {
    for (const key of ['foreman', 'field_user']) {
      for (const realRole of ['Engineer', 'Project Manager'] as const) {
        expect(can('apply', 'taskTemplate', { realRole, builtInRoleKey: key })).toBe(false);
      }
    }
  });
});

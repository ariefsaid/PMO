import { describe, expect, it } from 'vitest';
import { ALL_ROLES } from './coarseRoles';
import { can } from './policy';

/** #3845: these entries describe what the server already does, so a screen can say why. They grant nothing. */
const SERVER_RESPONSIBLE_PERSON = ['Admin', 'Executive', 'Project Manager', 'Finance']; // 1860 work_order_set_responsible_person
const SERVER_READS_EVERY_PLAN = ['Admin', 'Executive', 'Finance', 'Project Manager']; // 1358 equipment_plans_select

describe('descriptive policy entries (#3845)', () => {
  it.each([
    ['naming the site engineer', 'edit', 'workOrderResponsible', SERVER_RESPONSIBLE_PERSON],
    ['reading every equipment plan', 'view', 'equipmentPlanAll', SERVER_READS_EVERY_PLAN],
  ] as const)('%s matches the server list', (_label, action, entity, server) => {
    expect(ALL_ROLES.filter((realRole) => can(action, entity, { realRole })).sort()).toEqual([...server].sort());
    expect(can(action, entity, { realRole: null })).toBe(false);
  });

  it('an Engineer job role does not widen them, and the equipment plan page stays offered', () => {
    expect(can('edit', 'workOrderResponsible', { realRole: 'Engineer', builtInRoleKey: 'engineer' })).toBe(false);
    expect(can('view', 'equipmentPlan', { realRole: 'Engineer' })).toBe(true);
  });
});

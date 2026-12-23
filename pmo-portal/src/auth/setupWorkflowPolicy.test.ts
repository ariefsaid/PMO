import { expect, it } from 'vitest';
import { can } from './policy';

// The saved value of the setup switch is shown read-only to the roles that may open Administration. No role gains a write.
it('setup workflows: Admin configures and views; Executive only views; every other role does neither', () => {
  expect(can('configure', 'setupWorkflowSettings', { realRole: 'Admin' })).toBe(true);
  expect(can('view', 'setupWorkflowSettings', { realRole: 'Admin' })).toBe(true);
  expect(can('configure', 'setupWorkflowSettings', { realRole: 'Executive' })).toBe(false);
  expect(can('view', 'setupWorkflowSettings', { realRole: 'Executive' })).toBe(true);
  for (const realRole of ['Finance', 'Project Manager', 'Engineer'] as const) {
    expect(can('configure', 'setupWorkflowSettings', { realRole })).toBe(false);
    expect(can('view', 'setupWorkflowSettings', { realRole })).toBe(false);
  }
});
it('setup workflows: an Admin previewing as Executive keeps no write', () => {
  expect(can('configure', 'setupWorkflowSettings', { realRole: 'Admin', record: { viewOnly: true } })).toBe(false);
});

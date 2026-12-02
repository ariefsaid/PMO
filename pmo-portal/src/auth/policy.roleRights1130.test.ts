// Role rights mirrored from migrations 2875–2880: each job role is allowed, another job role and a person with no key are refused. UX only; the database decides.
import { describe, expect, it } from 'vitest';
import { can, type PolicyContext, type Role } from './policy';

const as = (realRole: Role, builtInRoleKey: string | null, extra: Partial<PolicyContext> = {}): PolicyContext =>
  ({ realRole, builtInRoleKey, currentUserId: 'me', ...extra });

describe('role rights 2875–2880', () => {
  it('2875 the billing plan page opens for the Project Control Manager and the Lead Engineer, not another officer or a no-key Engineer', () => {
    expect(can('view', 'billingPlan', as('Engineer', 'lead_engineer'))).toBe(true);
    expect(can('view', 'billingPlan', as('Project Manager', 'project_control_manager'))).toBe(true);
    expect(can('view', 'billingPlan', as('Finance', null))).toBe(true);
    expect(can('view', 'billingPlan', as('Engineer', 'engineer'))).toBe(false);
    expect(can('view', 'billingPlan', as('Engineer', null))).toBe(false);
    expect(can('view', 'billingPlan', as('Project Manager', 'construction_manager'))).toBe(false);
  });

  it('2876 the Lead Engineer reads the work order revenue plan but does not write it', () => {
    expect(can('view', 'workOrderRevenuePlan', as('Engineer', 'lead_engineer'))).toBe(true);
    expect(can('manage', 'workOrderRevenuePlan', as('Engineer', 'lead_engineer'))).toBe(false);
    expect(can('view', 'workOrderRevenuePlan', as('Engineer', 'engineer'))).toBe(false);
    expect(can('view', 'workOrderRevenuePlan', as('Engineer', null))).toBe(false);
  });

  it('2877 the Engineer job role (and the Lead Engineer) writes usage standards; a no-key Engineer does not', () => {
    for (const action of ['create', 'edit', 'archive'] as const) {
      expect(can(action, 'usageStandard', as('Engineer', 'engineer'))).toBe(true);
      expect(can(action, 'usageStandard', as('Engineer', 'lead_engineer'))).toBe(true);
      expect(can(action, 'usageStandard', as('Engineer', null))).toBe(false);
      expect(can(action, 'usageStandard', as('Engineer', 'planner'))).toBe(false);
      expect(can(action, 'usageStandard', as('Engineer', 'engineer', { record: { viewOnly: true } }))).toBe(false);
    }
    expect(can('delete', 'usageStandard', as('Engineer', 'engineer'))).toBe(false);
  });

  it('2879 the Project Administrator links a task to a work order and requires proof; a no-key Engineer does neither', () => {
    expect(can('linkWorkOrder', 'task', as('Engineer', 'project_administrator'))).toBe(true);
    expect(can('requireProof', 'task', as('Engineer', 'project_administrator'))).toBe(true);
    expect(can('requireProof', 'task', as('Engineer', null))).toBe(false);
    expect(can('requireProof', 'task', as('Engineer', 'planner'))).toBe(false);
    expect(can('requireProof', 'task', as('Project Manager', null))).toBe(true);
  });

  it('2880 the HR Officer reads the crew attendance rate', () => {
    expect(can('view', 'attendanceRate', as('Engineer', 'hr_officer'))).toBe(true);
    expect(can('view', 'attendanceRate', as('Engineer', 'engineer'))).toBe(false);
    expect(can('view', 'attendanceRate', as('Engineer', null))).toBe(false);
    expect(can('view', 'attendanceRate', as('Project Manager', null))).toBe(true);
  });
});

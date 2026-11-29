// 2835 (#3137): the Project Control Manager acts on project-control steps on every project, including one it does not manage.
// UX only; the database decides (lock_wo_billing_step, add_work_order_step, dsr_may_validate, set_work_order_plan).
import { describe, expect, it } from 'vitest';
import { can, type PolicyContext, type Role } from './policy';
import { mayActOnStep, mayChangeStepList } from '../lib/workOrderBillingSteps';

// a project managed by someone else
const notMine = { project_manager_id: 'someone-else' };
const as = (realRole: Role, builtInRoleKey: string | null, record: Record<string, unknown> = {}): PolicyContext =>
  ({ realRole, builtInRoleKey, currentUserId: 'me', record: { ...notMine, ...record } });

describe('Project Control Manager on a project it does not manage (2835)', () => {
  it('AC-PCM-002 validates and corrects someone else\'s daily report, never its own', () => {
    expect(can('approve', 'dailySiteReport', as('Project Manager', 'project_control_manager', { author_id: 'other' }))).toBe(true);
    expect(can('revise', 'dailySiteReport', as('Project Manager', 'project_control_manager', { author_id: 'other' }))).toBe(true);
    expect(can('approve', 'dailySiteReport', as('Project Manager', 'project_control_manager', { author_id: 'me' }))).toBe(false);
  });

  it('AC-PCM-004 the same access level without the job role is still refused on a project it does not manage', () => {
    expect(can('approve', 'dailySiteReport', as('Project Manager', 'project_manager', { author_id: 'other' }))).toBe(false);
    expect(can('approve', 'dailySiteReport', as('Project Manager', 'construction_manager', { author_id: 'other' }))).toBe(false);
    expect(can('approve', 'dailySiteReport', as('Project Manager', null, { author_id: 'other' }))).toBe(false);
  });

  it('AC-PCM-004 a view-only session shows no validate control', () => {
    expect(can('approve', 'dailySiteReport', as('Project Manager', 'project_control_manager', { author_id: 'other', viewOnly: true }))).toBe(false);
  });

  it('AC-PCM-001 shows the billing-step controls and Add step', () => {
    const actor = { userId: 'me', builtInRoleKey: 'project_control_manager', role: 'Project Manager' };
    expect(mayActOnStep(actor, { assigneeId: null, ownerRoleKey: 'finance_officer' })).toBe(true);
    expect(mayChangeStepList(actor)).toBe(true);
  });

  it('AC-PCM-003 reads and sets the work order plan', () => {
    expect(can('view', 'workOrderPlan', as('Project Manager', 'project_control_manager'))).toBe(true);
    expect(can('manage', 'workOrderPlan', as('Project Manager', 'project_control_manager'))).toBe(true);
  });

  it('AC-PCM-004 does not gain a project manager\'s own-project right (entering a daily report)', () => {
    expect(can('create', 'dailySiteReport', as('Project Manager', 'project_control_manager'))).toBe(false);
  });
});

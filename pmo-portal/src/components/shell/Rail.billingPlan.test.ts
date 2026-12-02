import { describe, it, expect } from 'vitest';
import { UserRole } from '@/types';
import { visibleNavItems } from './Rail';
import { can } from '@/src/auth/policy';

const base = {
  role: UserRole.Engineer, realRole: UserRole.Engineer, featureEnabled: () => true, canViewStatements: false,
  userViewsEnabled: false, hasEligibleTimesheets: false,
};
const has = (key: string | null, role: UserRole) => visibleNavItems({
  ...base, role, realRole: role,
  may: (a, e) => can(a, e, { realRole: role, builtInRoleKey: key, currentUserId: 'me' }),
}).some((i) => i.to === '/finance/billing-plan');

describe('billing plan navigation entry (2875)', () => {
  it('the Lead Engineer and the Project Control Manager get the link', () => {
    expect(has('lead_engineer', UserRole.Engineer)).toBe(true);
    expect(has('project_control_manager', UserRole.ProjectManager)).toBe(true);
  });
  it('an engineer or manager without the job role does not', () => {
    expect(has(null, UserRole.Engineer)).toBe(false);
    expect(has(null, UserRole.ProjectManager)).toBe(false);
  });
});

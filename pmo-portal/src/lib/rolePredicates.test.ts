import { describe, expect, it } from 'vitest';
import type { Role } from '@/src/auth/AuthContext';
import { can, isDeliveryRole, seesEveryProjectBudget } from '@/src/auth/policy';

// #2987: screens that compared the role with a literal string now ask src/auth/policy.ts. Each row is the answer the old
// comparison gave for that role; `Record<Role, ...>` makes a new role fail the type check until it has an answer here.
const ANSWERS: Record<Role, { admin: boolean; engineer: boolean; everyBudget: boolean }> = {
  Admin: { admin: true, engineer: false, everyBudget: true },
  Executive: { admin: false, engineer: false, everyBudget: true },
  Finance: { admin: false, engineer: false, everyBudget: true },
  'Project Manager': { admin: false, engineer: false, everyBudget: false },
  Engineer: { admin: false, engineer: true, everyBudget: false },
};

describe('the named permission answers like the role comparison it replaced', () => {
  it.each(Object.entries(ANSWERS) as [Role, (typeof ANSWERS)[Role]][])('%s', (role, before) => {
    expect(before).toEqual({
      admin: role === 'Admin',
      engineer: role === 'Engineer',
      everyBudget: role === 'Admin' || role === 'Executive' || role === 'Finance',
    });
    expect({
      admin: can('decide', 'procurement', { realRole: role }),
      engineer: isDeliveryRole(role),
      everyBudget: seesEveryProjectBudget(role),
    }).toEqual(before);
  });

  it('answers no while the role is not known', () => {
    expect(can('decide', 'procurement', { realRole: null })).toBe(false);
    expect(isDeliveryRole(null)).toBe(false);
    expect(seesEveryProjectBudget(null)).toBe(false);
  });
});

import React from 'react';
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type Role } from './AuthContext';
import { BUILT_IN_ROLES } from './builtInRoles';
import { usePermission } from './usePermission';

const h = vi.hoisted(() => ({ session: {} as { realRole: string | null; effectiveRole: string | null; effectiveJobRole: string | null } }));
vi.mock('./impersonation', () => ({ useEffectiveRole: () => h.session }));

// Who sets the home project of a person, moves the home project of a machine and saves the monthly cost of a machine.
// UX only: the database decides again on each save.
type Entry = 'personHomeProject' | 'machineHomeProject' | 'machineMonthlyCost';
type AccessLevel = Role | 'signed out';
const NO_JOB_ROLE = 'no job role';
const ACCESS_LEVELS: readonly AccessLevel[] = ['Admin', 'Executive', 'Finance', 'Project Manager', 'Engineer', 'signed out'];
const JOB_ROLES: readonly string[] = [NO_JOB_ROLE, ...BUILT_IN_ROLES.map((role) => role.key)];

/** The job roles that hold the right at each access level. 'every' is every job role and also no job role. An access level that is not here never holds it. */
const HOLDERS: Record<Entry, Partial<Record<AccessLevel, 'every' | readonly string[]>>> = {
  personHomeProject: {
    Admin: 'every', Finance: 'every',
    Executive: ['hr_officer'], 'Project Manager': ['hr_officer'], Engineer: ['hr_officer'],
  },
  machineHomeProject: {
    Admin: 'every',
    Executive: ['equipment_manager'], Finance: ['equipment_manager'], 'Project Manager': [NO_JOB_ROLE, 'equipment_manager'], Engineer: ['equipment_manager'],
  },
  machineMonthlyCost: {
    Admin: 'every', Finance: 'every',
    Executive: ['equipment_manager', 'equipment_officer'], 'Project Manager': [NO_JOB_ROLE, 'equipment_manager', 'equipment_officer'], Engineer: ['equipment_manager', 'equipment_officer'],
  },
};
const ENTRIES = Object.keys(HOLDERS) as Entry[];
const OWNERSHIP = ['owned', 'rented', undefined] as const;

/** What a caller gets: it says whether the session is view-as, as each section does. */
function holders(entry: Entry, level: AccessLevel, ownership: (typeof OWNERSHIP)[number], viewed: { level?: Role; jobRole?: string } = {}): string[] {
  const realRole = level === 'signed out' ? null : level;
  h.session = { realRole, effectiveRole: viewed.level ?? realRole, effectiveJobRole: viewed.jobRole ?? null };
  return JOB_ROLES.filter((jobRole) => {
    const currentUser = { built_in_role: jobRole === NO_JOB_ROLE ? null : jobRole };
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthContext.Provider value={{ currentUser } as unknown as React.ContextType<typeof AuthContext>}>{children}</AuthContext.Provider>
    );
    const may = renderHook(() => usePermission(), { wrapper }).result.current;
    return may('set', entry, { record: { viewOnly: h.session.realRole !== h.session.effectiveRole, ownership } });
  });
}

describe.each(ENTRIES)('%s', (entry) => {
  it.each(ACCESS_LEVELS)('the job roles that hold it at the access level %s, for an owned and a rented machine', (level) => {
    const expected = HOLDERS[entry][level] ?? [];
    for (const ownership of OWNERSHIP) {
      expect([...holders(entry, level, ownership)].sort()).toEqual([...(expected === 'every' ? JOB_ROLES : expected)].sort());
    }
  });

  it.each(ACCESS_LEVELS)('nobody holds it at the access level %s while the session views as someone else', (level) => {
    const other: Role = level === 'Engineer' ? 'Finance' : 'Engineer';
    for (const ownership of OWNERSHIP) {
      expect(holders(entry, level, ownership, { level: other })).toEqual([]);
      expect(holders(entry, level, ownership, { level: other, jobRole: 'hr_officer' })).toEqual([]);
      // A job role with the same access level is also a view.
      expect(holders(entry, level, ownership, { jobRole: 'hr_officer' })).toEqual([]);
    }
  });
});

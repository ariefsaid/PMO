import { describe, it, expect } from 'vitest';
import { can } from './policy';
import type { Role } from './AuthContext';

const ALL_ROLES: Role[] = ['Admin', 'Executive', 'Project Manager', 'Finance', 'Engineer'];
const WRITES = ['create', 'edit', 'archive', 'restore'] as const;

describe('MP3.12 costCategory policy mirrors migration 3039', () => {
  it('reads are open to active non-light members and deny light or inactive accounts', () => {
    for (const realRole of ALL_ROLES) {
      expect(can('view', 'costCategory', { realRole })).toBe(true);
      expect(can('view', 'costCategory', { realRole, activeMember: false })).toBe(false);
      for (const light of ['foreman', 'field_user']) {
        expect(can('view', 'costCategory', { realRole, builtInRoleKey: light })).toBe(false);
      }
    }
    expect(can('view', 'costCategory', { realRole: null })).toBe(false);
  });

  it('writes are active non-light Admin only', () => {
    for (const action of WRITES) {
      for (const realRole of ALL_ROLES) {
        expect(can(action, 'costCategory', { realRole })).toBe(realRole === 'Admin');
        expect(can(action, 'costCategory', { realRole, activeMember: false })).toBe(false);
        expect(can(action, 'costCategory', { realRole, record: { viewOnly: true } })).toBe(false);
        for (const light of ['foreman', 'field_user']) {
          expect(can(action, 'costCategory', { realRole, builtInRoleKey: light })).toBe(false);
        }
      }
      expect(can(action, 'costCategory', { realRole: 'Admin', builtInRoleKey: 'engineer' })).toBe(true);
      expect(can(action, 'costCategory', { realRole: null })).toBe(false);
    }
  });

  it('defines no delete action for the catalogue', () => {
    expect(can('delete', 'costCategory', { realRole: 'Admin' })).toBe(false);
  });
});

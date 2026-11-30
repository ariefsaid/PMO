import { useCallback } from 'react';
import { isBuiltInRoleKey } from '@/src/auth/builtInRoles';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { useRoleLabels } from './useRoleLabels';
import type { UserRole } from '@/src/lib/db/adminUsers';

/**
 * (#3193) What a people picker prints under a name: the person's job role in the viewer's language (with the
 * organisation's own role names), else their access level when they hold no job role. One label for every picker.
 */
export function usePersonRoleLabel(): (person: { role: UserRole; built_in_role?: string | null }) => string {
  const roleName = useBuiltInRoleName();
  const access = useRoleLabels();
  return useCallback(
    (person) => (isBuiltInRoleKey(person.built_in_role) ? roleName(person.built_in_role) : access.label(person.role)),
    [roleName, access],
  );
}

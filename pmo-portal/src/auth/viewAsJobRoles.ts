import { useCallback } from 'react';
import { BUILT_IN_ROLES } from './builtInRoles';
import { useEffectiveRole } from './impersonation';
import { can, type Action, type Entity } from './policy';
import { isViewAsJobRole } from './viewAsJobRoleKeys';
import { usePermission } from './usePermission';

/** #2794: the job roles the "View as" picker offers, in catalogue order. */
export const VIEW_AS_JOB_ROLES = BUILT_IN_ROLES.filter((role) => isViewAsJobRole(role.key)).sort((a, b) => a.sortOrder - b.sortOrder);

/**
 * `can()` for the menu. While a job role is viewed, an entry needs both the real person's right and the job role's, so the
 * menu can only get shorter. For everyone else this is `usePermission()`.
 */
export function useMenuPermission(): (action: Action, entity: Entity) => boolean {
  const may = usePermission();
  const { effectiveRole, effectiveJobRole } = useEffectiveRole();
  return useCallback(
    (action: Action, entity: Entity) =>
      may(action, entity) && (!effectiveJobRole || can(action, entity, { realRole: effectiveRole, builtInRoleKey: effectiveJobRole })),
    [may, effectiveRole, effectiveJobRole],
  );
}

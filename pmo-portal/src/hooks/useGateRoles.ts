import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ALL_ROLES } from '@/src/auth/coarseRoles';
import { BUILT_IN_ROLES } from '@/src/auth/builtInRoles';
import { can, type Action, type Entity, type PolicyContext, type Role } from '@/src/auth/policy';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';

/**
 * For a "Held by" line only, never a permission: an Admin (the role that manages user accounts) may do nearly everything,
 * so the Admin is named only when nobody else can act.
 */
export const holdersBeforeAdmin = <T extends { role: string | null }>(holders: readonly T[]): T[] => {
  const others = holders.filter((holder) => !can('edit', 'user', { realRole: holder.role as Role | null }));
  return others.length ? others : [...holders];
};

/** A person who is nobody on the record: the gate then answers for the role alone. */
const SOMEONE_ELSE = 'someone-else';

/**
 * The roles that may do an act, asked of the same `can()` gate that shows the action (#3852), so a sentence about who acts
 * cannot differ from the button. A job role is named only where it adds to its access level. `holder` is for a held line: the
 * Admin may act on nearly everything, so the Admin is named there only when no other role can act.
 */
export function useGateRoles(): (action: Action, entity: Entity, record?: PolicyContext['record'], options?: { holder?: boolean }) => string {
  const { t } = useTranslation('waitingList');
  const { label } = useRoleLabels();
  const roleName = useBuiltInRoleName();
  return useCallback((action, entity, record, options) => {
    const allowed = (realRole: (typeof ALL_ROLES)[number], builtInRoleKey: string | null = null) =>
      can(action, entity, { realRole, builtInRoleKey, currentUserId: SOMEONE_ELSE, record });
    const jobRoles = BUILT_IN_ROLES.filter((r) => !allowed(r.base) && allowed(r.base, r.key)).map((r) => ({ role: null, name: roleName(r.key) }));
    const levels = [...ALL_ROLES].reverse().filter((role) => allowed(role)).map((role) => ({ role, name: label(role) }));
    const actors = [...jobRoles, ...levels];
    const names = (options?.holder ? holdersBeforeAdmin(actors) : actors).map((actor) => actor.name);
    return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')}${t('waitingFor.or', ' or ')}${names[names.length - 1]}`;
  }, [t, label, roleName]);
}

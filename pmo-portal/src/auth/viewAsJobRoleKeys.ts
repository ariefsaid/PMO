import { baseLevelOf } from './builtInRoles';
import { isLightRoleKey } from './lightAccount';

/**
 * #2794: whether an Admin can view as this job role. Not the Admin level itself, which is the viewer's own. Not a light
 * account (Foreman, Field user): it has its own shell, filled with the signed-in person's work, so the full app would mislead.
 */
export function isViewAsJobRole(key: string): boolean {
  const base = baseLevelOf(key);
  return base !== null && base !== 'Admin' && !isLightRoleKey(key);
}

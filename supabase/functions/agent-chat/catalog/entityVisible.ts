/**
 * The entity half of the catalog's visibility rule, as a dependency-light leaf so the legacy read
 * path (actions.ts) and `find`/`read` share one definition (re-exported by ./visible.ts).
 */
import type { CatalogEntity } from './types.ts';
import { isKeyEnabled } from '../featureSwitches.ts';

/** What visibility needs from the request: the caller's role and the org's resolved switches. */
export interface VisCtx {
  role: string | null;
  switches: Readonly<Record<string, boolean>> | null | undefined;
}

/** Absent role hint = every role; a present list requires the caller's role to be in it. */
export const roleOk = (roles: readonly string[] | undefined, role: string | null): boolean =>
  roles === undefined || (role !== null && roles.includes(role));

/** May this entity appear in `find`, in the prompt, or be read at all? */
export const entityVisible = (e: CatalogEntity, c: VisCtx): boolean =>
  isKeyEnabled(e.planKey, c.switches) && roleOk(e.readRoles, c.role);


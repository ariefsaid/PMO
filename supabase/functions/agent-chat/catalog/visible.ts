/**
 * Which catalog entries this request may see (AC-ACG-008/012, FR-ACG-060).
 *
 * Two filters, both read from the SAME sources the existing assistant already trusts:
 *   - the plan switch (`isKeyEnabled` — fails OPEN on an unresolved snapshot, as reads must), and
 *   - the entry's coarse role hint (`readRoles` / `roles`), which is a preflight HINT, never the
 *     authority: RLS, masked views and RPC checks remain it (ADR-0016).
 *
 * A hidden entry is not returned, not counted and not hinted at — `find` composes on this module, so
 * there is one definition of "visible" for entities, actions and their search results.
 */
import type { Catalog, CatalogAction, CatalogEntity } from './types.ts';
import { isKeyEnabled } from '../featureSwitches.ts';
import { BASE_ACTION_BY_NAME } from '../actionCatalog.ts';

/** Migrated actions stay behind their existing kill switches: hidden when the base action is not registered. */
const MIGRATED_TARGETS = ['create_activity', 'update_task_status', 'draft_invoice', 'remind_overdue', 'create_automation'];

/** What visibility needs from the request: the caller's role and the org's resolved switches. */
export interface VisCtx {
  role: string | null;
  switches: Readonly<Record<string, boolean>> | null | undefined;
}

/** Absent role hint = every role; a present list requires the caller's role to be in it. */
const roleOk = (roles: readonly string[] | undefined, role: string | null): boolean =>
  roles === undefined || (role !== null && roles.includes(role));

/** May this entity appear in `find`, in the prompt, or be read at all? */
export const entityVisible = (e: CatalogEntity, c: VisCtx): boolean =>
  isKeyEnabled(e.planKey, c.switches) && roleOk(e.readRoles, c.role);

/** May this action be offered by `find` / `act` for this request? */
export const actionVisible = (a: CatalogAction, c: VisCtx): boolean =>
  isKeyEnabled(a.planKey, c.switches) && roleOk(a.roles, c.role) &&
  (!MIGRATED_TARGETS.includes(a.target) || BASE_ACTION_BY_NAME.has(a.target));

export const visibleEntities = (cat: Catalog, c: VisCtx): CatalogEntity[] =>
  cat.entities.filter((e) => entityVisible(e, c));

export const visibleActions = (cat: Catalog, c: VisCtx): CatalogAction[] =>
  cat.actions.filter((a) => actionVisible(a, c));

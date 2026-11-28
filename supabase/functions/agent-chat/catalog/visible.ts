import type { Catalog, CatalogAction, CatalogEntity } from './types.ts';
import { isKeyEnabled } from '../featureSwitches.ts';
import { BASE_ACTION_BY_NAME } from '../actionCatalog.ts';
export interface VisCtx { role: string | null; switches: Readonly<Record<string, boolean>> | null | undefined }
const roleOk = (roles: readonly string[] | undefined, role: string | null) =>
  roles === undefined || (role !== null && roles.includes(role));
export const entityVisible = (e: CatalogEntity, c: VisCtx) =>
  isKeyEnabled(e.planKey, c.switches) && roleOk(e.readRoles, c.role);
export const actionVisible = (a: CatalogAction, c: VisCtx) =>
  isKeyEnabled(a.planKey, c.switches) && roleOk(a.roles, c.role) &&
  (!['create_activity', 'update_task_status', 'draft_invoice', 'remind_overdue', 'create_automation'].includes(a.target) || BASE_ACTION_BY_NAME.has(a.target));
export const visibleEntities = (cat: Catalog, c: VisCtx) => cat.entities.filter((e) => entityVisible(e, c));
export const visibleActions = (cat: Catalog, c: VisCtx) => cat.actions.filter((a) => actionVisible(a, c));

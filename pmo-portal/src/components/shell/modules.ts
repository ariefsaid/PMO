import type { IconName } from '@/src/components/blocks/Icon';
import type { Action, Entity } from '@/src/auth/policy';
import type { UserRole } from '../../../types';
import type { OrgFeatureKey } from '@/src/lib/features';
import { NAV_REGISTRY } from './navRegistry';

// #3617: the module list and the parent-link check the frame's breadcrumb reads. The route matching in routeMatch.ts
// loads with the route table instead.
export interface ModuleDef {
  module: string;
  icon: IconName;
  label: string;
  /** Canonical route destination, including any query selector for a filtered doorway. */
  path: string;
  /** Detail route pattern (record drill) + the param name carrying the id. */
  detail?: { pattern: string; param: string };
  /**
   * Roles that may navigate to this module (the registry audience).
   * Undefined = visible to all authenticated users (e.g. Dashboard).
   * AC-W3-N3: used by `modulesForRole` to filter the ⌘K Navigate group so it
   * matches the rail — a denied role never sees a Navigate item for a hidden module.
   */
  roles?: UserRole[];
  /** The page's own `can()` gate, set only where the registry asks the palette to check it; the palette then offers the module only when it admits the reader. */
  permission?: [Action, Entity];
  /** Canonical shell copy key shared by rail, palette, and breadcrumbs. */
  labelKey?: string;
  /** Optional organization entitlement needed to expose this destination in navigation. */
  feature?: OrgFeatureKey;
  /** Show this destination only while the entitlement is OFF (e.g. the Suppliers doorway). */
  unlessFeature?: OrgFeatureKey;
  /** The breadcrumb names this module, and the palette does not offer it. */
  hidden?: boolean;
}

/**
 * The module IA — the index + detail routes the ⌘K palette and the breadcrumb read, derived from the
 * one navigation registry (#2986) in its order. An `everyone` audience reads as ungated (`roles` absent).
 */
export const MODULES: ModuleDef[] = NAV_REGISTRY.map((entry) => ({
  module: entry.module,
  icon: entry.icon,
  label: entry.label,
  labelKey: entry.labelKey,
  path: entry.path,
  ...(entry.detail ? { detail: entry.detail } : {}),
  ...(entry.audience === 'everyone' ? {} : { roles: [...entry.audience] }),
  ...(entry.feature ? { feature: entry.feature } : {}),
  ...(entry.unlessFeature ? { unlessFeature: entry.unlessFeature } : {}),
  ...(entry.hidden ? { hidden: true } : {}),
  ...(entry.permission && entry.paletteChecksPermission ? { permission: entry.permission } : {}),
}));

/** Whether the real user's top-bar breadcrumb may link to this parent route. */
export function canOpenBreadcrumbParent(href: string | undefined, realRole: string | null): boolean {
  if (!href || !realRole) return true;
  const destination = MODULES.find((module) => module.path === href.split('?')[0]);
  return !destination?.roles || (destination.roles as string[]).includes(realRole);
}


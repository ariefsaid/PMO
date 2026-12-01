/**
 * The agreed page hierarchy, as analytics properties (owner ruling, 1 Dec 2026; map #3277):
 *
 *   App shell → Nav group → Module → Page → Section → Component → Control
 *
 * `routeAnalyticsForPath` (route.ts) is the ONE map from an address to these names — its owner is
 * the work-order worker, and this module never re-derives them. It only publishes what the map
 * gives, in the map's words, and refuses anything that is not one of the agreed values:
 *
 *   nav_group  Delivery | Sales | Finance | My work | HR | Administration | Auth
 *              → `delivery`, `sales`, `finance`, `my-work`, `hr`, `administration`, `auth`
 *              (measurement-contract.spec.md §4 MR-1 + `hr` for HR routes)
 *   module     the module (Projects, SPK, Stock, …)        → the module key that matches the address
 *   page_type  list | record | form | dashboard            → as-is
 *   section    a part of a page; a tab is a section with its own address → the section id
 *
 * Two deliberate behaviours:
 *   1. Until the map publishes `section`, the existing `tab_id` is published AS `section` — the
 *      ruling says a tab is a section, and the dashboard must not need a second name meanwhile.
 *      When both exist, `section` wins.
 *   2. A value outside the vocabulary is DROPPED, never forwarded: an unexpected module name would
 *      otherwise become a new, permanently-visible category in PostHog (and a free-text leak
 *      surface). Omission is visible as a gap; a wrong category is not.
 */
import type { SafeProperties } from './events';

/** The agreed nav groups, as published (measurement-contract.spec.md §4 MR-1 + hr). */
const NAV_GROUPS = new Set(['delivery', 'sales', 'finance', 'my-work', 'hr', 'administration', 'auth']);
const PAGE_TYPES = new Set(['list', 'record', 'form', 'dashboard']);
/** A module/section key: the address's own segment, never a record id or a person's name. */
const SAFE_KEY = /^[a-z][a-z0-9-]{0,47}$/;
/** A raw record id can look like a safe slug (`d0000000-0000-…`), so it is rejected explicitly. */
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The slice of the route map this reads. All fields optional: the map predates the ruling. */
export interface PageContextSource {
  module?: unknown;
  nav_group?: unknown;
  page_type?: unknown;
  section?: unknown;
  /** The pre-ruling name for a tab — published as `section`. */
  tab_id?: unknown;
}

const key = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const slug = value.trim().toLowerCase();
  if (UUID_SHAPE.test(slug)) return undefined;
  return SAFE_KEY.test(slug) ? slug : undefined;
};

/**
 * Turn the route map's names into event properties. Returns only what can be published, so a
 * caller can spread it into a capture payload without branching.
 */
export function pageContextProperties(source: PageContextSource | null | undefined): SafeProperties {
  if (!source) return {};
  const properties: SafeProperties = {};

  const module = key(source.module);
  if (module) properties.module = module;

  const navGroup = typeof source.nav_group === 'string' ? source.nav_group.trim().toLowerCase().replace(/\s+/g, '-') : '';
  if (NAV_GROUPS.has(navGroup)) properties.nav_group = navGroup;

  const pageType = typeof source.page_type === 'string' ? source.page_type.trim().toLowerCase() : '';
  if (PAGE_TYPES.has(pageType)) properties.page_type = pageType;

  // A tab is a section with its own address (ruling), so the old name is published as `section`
  // until the map itself carries it.
  const section = key(source.section) ?? key(source.tab_id);
  if (section) properties.section = section;

  return properties;
}

/**
 * The short name on a source chip (#3448). The server sends the catalog description as the title,
 * a sentence such as "Work orders (client jobs): number, title". The chip shows a short name instead.
 */

/** Record types that name the same thing as a menu page: the chip then shows that page's menu label. */
export const SOURCE_NAV_PATH: Readonly<Record<string, string>> = {
  projects: '/projects',
  companies: '/companies',
  contacts: '/contacts',
  incidents: '/incidents',
  meetings: '/meetings',
  work_orders: '/work-orders',
  procurements: '/procurement',
  material_requests: '/material-requests',
  crews: '/crews',
  journal_entries: '/journals',
  timesheets: '/timesheets',
  equipment_assets: '/equipment/assets',
  person_clearances: '/clearance',
};

/** The title cut before the first ":" or "(": the fallback for a key the panel has no short name for. */
export const shortTitle = (title: string): string => title.split(/[:(]/)[0].trim() || title.trim();

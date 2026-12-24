/**
 * The contact names list (id and name only) for the search palette and the breadcrumb. It has its OWN key and must never
 * share `['contacts', orgId]` with full rows: a shared key once served short rows to a screen that wanted full ones.
 */
export const contactNamesKey = (orgId: string | undefined) => ['contacts', orgId, 'names'] as const;

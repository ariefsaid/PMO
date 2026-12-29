import { prefersReducedMotion } from './motion';

/**
 * #2148: opening a record from its list moves the row's name into the record title (browser View Transitions, through
 * react-router). A transition is asked for only when the browser has it, the person allows motion and the next page's
 * code is already here. In every other case the navigation is the plain one.
 */

/** The records that take part, each with the addresses its own list lives at. */
const LISTS: Record<string, RegExp> = {
  projects: /^\/projects$/,
  companies: /^\/companies$/,
  'sales-invoices': /^\/(sales-invoices|finance\/receivables(\/invoices)?)$/,
};
/** Pages under `/projects/` that are not a project. */
const NOT_RECORDS = new Set(['new', 'work-in-hand']);

const pathnameOf = (path: string) => path.split(/[?#]/)[0].replace(/(?!^)\/+$/, '');

function recordParts(path: string): { kind: string; id: string } | null {
  const [, kind, id] = pathnameOf(path).split('/');
  return id && Object.hasOwn(LISTS, kind) && !NOT_RECORDS.has(id) ? { kind, id } : null;
}

/** The transition name of the record at this address (any of its tabs), or null when it takes no part. */
export function recordTransitionName(path: string): string | null {
  const record = recordParts(path);
  return record && `record-${record.kind}-${record.id.replace(/[^\w-]/g, '_')}`;
}

/** `open` from a list to its record, `return` from a record to its list, null for any other move. */
export function recordTransitionDirection(from: string, to: string): 'open' | 'return' | null {
  const source = recordParts(from);
  const target = recordParts(to);
  if (target && !source) return LISTS[target.kind].test(pathnameOf(from)) ? 'open' : null;
  if (source && !target) return LISTS[source.kind].test(pathnameOf(to)) ? 'return' : null;
  return null;
}

interface RecordPages {
  /** The code of the page at this address is already loaded. */
  isLoaded: (path: string) => boolean;
  preload: (path: string) => void;
}
let pages: RecordPages | null = null;
/** The route table hands in what it knows about page code; the hooks that navigate cannot import it. */
export function registerRecordPages(next: RecordPages | null): void {
  pages = next;
}

const motionAllowed = () => typeof document !== 'undefined'
  && typeof document.startViewTransition === 'function' && !prefersReducedMotion();

/**
 * Navigate options for a move between a list and its record. `flushSync` draws the next page inside the browser's
 * update step, so the screen is never held for work that is still on its way. Page code that is not loaded would leave
 * that step blank, so it gets the plain navigation.
 */
export function recordTransitionOptions(from: string, to: string): { viewTransition?: true; flushSync?: true } {
  return motionAllowed() && recordTransitionDirection(from, to) && pages?.isLoaded(to)
    ? { viewTransition: true, flushSync: true }
    : {};
}

/** Fetch the code of a list's record page, so that the first open can move too. */
export function preloadRecordPage(basePath: string): void {
  if (motionAllowed() && Object.hasOwn(LISTS, basePath.slice(1))) pages?.preload(`${basePath}/record`);
}

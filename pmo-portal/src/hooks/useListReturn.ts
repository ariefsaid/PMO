import { useCallback, useContext, useEffect } from 'react';
import { UNSAFE_DataRouterContext, useLocation, useNavigate } from 'react-router';
import {
  canCaptureFromList,
  createListReturnContext,
  isCanonicalRecordPath,
  isListPath,
  listReturnNavigation,
  safeLocalPath,
  withListReturnContext,
  LIST_ENTRY_SCROLL_STATE_KEY,
  LIST_SCROLL_RESTORE_STATE_KEY,
  type ListReturnNavigation,
  type ReturnListName,
} from '@/src/lib/listReturnContext';
import { MAIN_SCROLL_CLASS } from '@/src/components/shell/AppShell';

export { LIST_ENTRY_SCROLL_STATE_KEY };
/** Rows that are not in their final place yet: phone cards still mounting, or a grid that measures its columns and draws again. */
const SETTLING_ROWS = '[data-dt-cards][aria-busy="true"], [data-measured-grid][aria-busy="true"]';
const LIST_SCROLL_CONSUMED_STATE_KEY = 'pmoListScrollConsumedFor';

export interface UseListReturnOptions {
  /** List page currently mounted; also the default record owner for an open action. */
  list: ReturnListName;
  /**
   * Whether the list's rows (or its empty state) have settled and rendered. A pending scroll
   * restore waits for this, so it never scrolls a list before its content exists. Defaults to false.
   */
  contentReady?: boolean;
}

export interface OpenRecordOptions {
  /** Address an explicit return goes to, when it differs from the current one (a side panel is open). */
  returnPath?: string;
  /** Row to focus on return, when the control that opens the record is not the row's own. */
  focusTarget?: string;
  /** More router state for the record page. */
  state?: Record<string, unknown>;
}

export interface UseListReturnResult {
  /** Capture the active list entry and navigate to a canonical record route. */
  openRecord: (recordPath: string, owner?: ReturnListName, options?: OpenRecordOptions) => boolean;
  /** Navigate to validated list context or the record owner's index (pushes a new entry). */
  returnToList: (owner?: ReturnListName) => string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scrollElement(): HTMLElement | null {
  return typeof document === 'undefined'
    ? null
    : document.querySelector<HTMLElement>(`.${MAIN_SCROLL_CLASS}`);
}

/** The control marked with this return target. A mark on the content of a row's button stands for that button. */
export function listReturnFocusElement(focusTarget: string): HTMLElement | undefined {
  const marked = [...document.querySelectorAll<HTMLElement>('[data-list-return-focus]')]
    .find((element) => element.dataset.listReturnFocus === focusTarget);
  return marked?.closest<HTMLElement>('a[href], button') ?? marked;
}

/**
 * Accept only a canonical `/module/:id` target (optionally carrying a query). Tab / deep paths such
 * as `/procurement/:id/approvals` are intentionally rejected — opening a record always lands on its
 * canonical detail route, whose owning-list context this seam can faithfully restore.
 */
function safeRecordTarget(owner: ReturnListName, target: string): string | undefined {
  const safe = safeLocalPath(target);
  if (!safe) return undefined;
  const url = new URL(safe, window.location.origin);
  if (!isCanonicalRecordPath(url.pathname, owner)) return undefined;
  return `${url.pathname}${url.search}`;
}

/** Returning to a list restores its working set, not a row panel that happened to be open. */
function listReturnPath(path: string, list: ReturnListName): string {
  const url = new URL(path, window.location.origin);
  if (list === 'sales') url.searchParams.delete('open');
  return `${url.pathname}${url.search}`;
}

function saveEntryScroll(locationKey: string, path: string, scrollTop: number, focusTarget?: string): void {
  const current = isRecord(window.history.state) ? window.history.state : {};
  const next: Record<string, unknown> = {
    ...current,
    [LIST_ENTRY_SCROLL_STATE_KEY]: { locationKey, path, scrollTop, focusTarget },
  };
  delete next[LIST_SCROLL_CONSUMED_STATE_KEY];
  window.history.replaceState(next, '');
}

function storedEntryScroll(
  state: unknown,
  list: ReturnListName,
  locationKey: string,
  path: string,
): number | undefined {
  if (!isRecord(state) || !isRecord(state[LIST_ENTRY_SCROLL_STATE_KEY])) return undefined;
  const entry = state[LIST_ENTRY_SCROLL_STATE_KEY];
  const context = createListReturnContext(list, path, entry.scrollTop as number | undefined);
  if (
    entry.locationKey !== locationKey ||
    entry.path !== path ||
    !context ||
    context.scrollTop === undefined
  ) {
    return undefined;
  }
  return context.scrollTop;
}

function focusTargetFor(state: unknown, list: ReturnListName, path: string, locationKey: string): string | undefined {
  if (!isRecord(state)) return undefined;
  const explicit = state[LIST_SCROLL_RESTORE_STATE_KEY];
  const entry = state[LIST_ENTRY_SCROLL_STATE_KEY];
  const candidate = isRecord(explicit) ? explicit : isRecord(entry) ? entry : undefined;
  if (!candidate || (isRecord(entry) && !isRecord(explicit) && entry.locationKey !== locationKey)) return undefined;
  const context = createListReturnContext(list, path, candidate.scrollTop as number | undefined, candidate.focusTarget as string | undefined);
  return context?.path === path ? context.focusTarget : undefined;
}

function explicitScrollRestore(state: unknown, list: ReturnListName, path: string): number | undefined {
  if (!isRecord(state) || !isRecord(state[LIST_SCROLL_RESTORE_STATE_KEY])) return undefined;
  const restore = state[LIST_SCROLL_RESTORE_STATE_KEY];
  if (restore.list !== list || typeof restore.path !== 'string') return undefined;
  const context = createListReturnContext(
    list,
    restore.path,
    restore.scrollTop as number | undefined,
  );
  if (!context || context.path !== path || context.scrollTop === undefined) return undefined;
  return context.scrollTop;
}

function markScrollConsumed(locationKey: string): void {
  const current = isRecord(window.history.state) ? window.history.state : {};
  const next: Record<string, unknown> = {
    ...current,
    [LIST_SCROLL_CONSUMED_STATE_KEY]: locationKey,
  };
  delete next[LIST_ENTRY_SCROLL_STATE_KEY];
  window.history.replaceState(next, '');
}

/**
 * The router adapter the desktop parent breadcrumb calls. A plain path navigates with no state; a
 * `ListReturnNavigation` (only mintable by `listReturnNavigation` /
 * `contextualListReturnNavigation`) pushes its validated path and clean return state, exactly as
 * the mobile BackBar's `returnToList` does. Arbitrary router state cannot be passed.
 */
export function useReturnNavigate(): (target: string | ListReturnNavigation) => void {
  const navigate = useNavigate();
  return useCallback(
    (target: string | ListReturnNavigation) => {
      if (typeof target === 'string') navigate(target);
      else navigate(target.path, { state: target.state });
    },
    [navigate],
  );
}

/**
 * Captures list context when opening a record and restores it once after a return list is ready.
 * Native Back uses state on the source browser-history entry; explicit return pushes a clean entry
 * carrying the optional one-shot scroll restore.
 */
export function useListReturn({
  list,
  contentReady = false,
}: UseListReturnOptions): UseListReturnResult {
  const location = useLocation();
  const navigate = useNavigate();
  const dataRouter = useContext(UNSAFE_DataRouterContext)?.router;

  const openRecord = useCallback(
    (recordPath: string, owner: ReturnListName = list, options: OpenRecordOptions = {}): boolean => {
      if (!canCaptureFromList(list, owner)) {
        if (import.meta.env.DEV) {
          console.warn(
            `[list-return] openRecord rejected owner "${owner}" from list "${list}": ` +
              'a list may open only its own records (and Sales may open Projects records).',
          );
        }
        return false;
      }
      const destination = safeRecordTarget(owner, recordPath);
      if (!destination) {
        if (import.meta.env.DEV) {
          console.warn(
            `[list-return] openRecord rejected target "${recordPath}" for owner "${owner}": ` +
              'only canonical /module/:id paths are accepted (not tab/deep paths).',
          );
        }
        return false;
      }

      // React draws an address change as a transition, so a search that just settled can be in the address and not yet in
      // `location`. Remember the address itself, or Back loses that search (AC-LRC-013; same cause as useUpdateQuery).
      const live = dataRouter?.state.location;
      const entry = live?.pathname === location.pathname ? live : location;
      const path = `${entry.pathname}${entry.search}`;
      const main = scrollElement();
      const offset =
        main && Number.isFinite(main.scrollTop) && main.scrollTop >= 0 ? main.scrollTop : undefined;
      const focused = document.activeElement instanceof HTMLElement
        ? document.activeElement.closest<HTMLElement>('[data-list-return-focus]')?.dataset.listReturnFocus
        : undefined;
      const returnPath = options.returnPath ?? listReturnPath(path, list);
      const context = createListReturnContext(list, returnPath, offset, options.focusTarget ?? focused);
      if (!context) return false;
      // Browser Back to an address that differs from the return path reopens a side panel, and the panel takes the focus.
      if (offset !== undefined) saveEntryScroll(entry.key, path, offset, returnPath === path ? context.focusTarget : undefined);
      navigate(destination, { state: withListReturnContext({ ...entry.state, ...options.state }, context) });
      return true;
    },
    [dataRouter, list, location, navigate],
  );

  const returnToList = useCallback(
    (owner: ReturnListName = list): string => {
      const { path: destination, state } = listReturnNavigation(location.state, owner);
      // Push (the web norm) rather than replace, so a following browser Back reaches the detail
      // entry instead of appearing to do nothing; the clean state restores the list position.
      navigate(destination, { state });
      return destination;
    },
    [list, location.state, navigate],
  );

  useEffect(() => {
    if (!contentReady || !isListPath(list, location.pathname)) return;
    const historyState = window.history.state;
    if (isRecord(historyState) && historyState[LIST_SCROLL_CONSUMED_STATE_KEY] === location.key) {
      return;
    }

    const currentPath = `${location.pathname}${location.search}`;
    // Prefer a fresh per-entry scroll captured when leaving this history entry (e.g. a second
    // open→Back cycle after an explicit breadcrumb return) over the entry's original one-shot
    // `pmoListScrollRestore` state, which stays attached to `location.state` on the pushed entry.
    const scrollTop =
      storedEntryScroll(historyState, list, location.key, currentPath) ??
      explicitScrollRestore(location.state, list, currentPath);
    const focusTarget = focusTargetFor(historyState, list, currentPath, location.key)
      ?? focusTargetFor(location.state, list, currentPath, location.key);
    if (scrollTop === undefined && !focusTarget) return;

    // A mobile list can mount its cards over several frames. Wait for the full scroll range
    // and the focused row before restoring, otherwise the browser clamps the saved position.
    let timer: number | undefined;
    let observer: MutationObserver | undefined;
    const scheduleRestore = () => {
      const main = scrollElement();
      if (main?.querySelector(SETTLING_ROWS)) {
        if (!observer) {
          observer = new MutationObserver(scheduleRestore);
          observer.observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-busy'] });
        }
        return;
      }
      observer?.disconnect();
      observer = undefined;
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const main = scrollElement();
        if (main?.querySelector(SETTLING_ROWS)) { scheduleRestore(); return; }
        if (main && scrollTop !== undefined) {
          const maximum = Math.max(0, main.scrollHeight - main.clientHeight);
          const restoredTop = Math.min(scrollTop, maximum);
          main.scrollTop = restoredTop;
          try {
            main.scrollTo?.({ top: restoredTop });
          } catch {
            // Some embedded webviews expose scrollTo but reject it; scrollTop remains the fallback.
          }
        }
        if (focusTarget) {
          (listReturnFocusElement(focusTarget) ?? main)?.focus({ preventScroll: true });
        }
        if (scrollTop !== undefined || focusTarget) markScrollConsumed(location.key);
      }, 0);
    };
    scheduleRestore();
    return () => { if (timer !== undefined) window.clearTimeout(timer); observer?.disconnect(); };
  }, [contentReady, list, location.key, location.pathname, location.search, location.state]);

  return { openRecord, returnToList };
}

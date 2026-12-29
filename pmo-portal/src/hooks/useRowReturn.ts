import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { rowReturn, type Place } from '@/src/lib/rowReturnPlace';

/** A reviewer who has not come back within this time starts at the top again. */
export const ROW_RETURN_MAX_AGE_MS = 10 * 60 * 1000;

/** Router state a row link carries so the record page can send an in-app Back to the same list entry. */
export const ROW_RETURN_STATE_KEY = 'pmoRowReturn';

/** Index of the current browser-history entry (React Router writes it as `history.state.idx`). */
function historyIndex(): number | null {
  const idx = typeof window === 'undefined' ? undefined : (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' ? idx : null;
}

/**
 * Router state for a link that opens a record from a list row. It carries the list entry's history
 * index, so the record page can step back to exactly that entry even after its tabs pushed history.
 */
export function useRowReturnState(): Record<string, { idx: number | null }> {
  return { [ROW_RETURN_STATE_KEY]: { idx: historyIndex() } };
}

/**
 * Back for a record page. Followed from a list row: go back to that list entry, however many
 * entries the page pushed since (a tab switch), never past it. With no recorded index, one step.
 * A direct open, new tab or deep link has no state and uses the page's own fallback.
 */
export function useQueueBack(fallback: () => void): () => void {
  const navigate = useNavigate();
  const origin = (useLocation().state as Record<string, { idx?: number | null } | undefined> | null)?.[ROW_RETURN_STATE_KEY];
  return () => {
    if (!origin) return fallback();
    const here = historyIndex();
    const delta = typeof origin.idx === 'number' && here !== null && here > origin.idx ? origin.idx - here : -1;
    navigate(delta);
  };
}

/** The shell's scrolling container. */
const SCROLLER = '.main-scroll';

/** A row can sit inside another one (a queue item's preview that lists its record), so any row around the opener counts. */
function isInRow(opener: HTMLElement, rowId: string): boolean {
  let row = opener.closest<HTMLElement>('[data-return-row]');
  while (row && row.dataset.returnRow !== rowId) row = row.parentElement?.closest<HTMLElement>('[data-return-row]') ?? null;
  return row !== null;
}

/** Put the page back where it was. The opener must end on the screen, so a page that changed meanwhile scrolls to it. */
function bringBack(opener: HTMLElement, scrollTop: number | undefined) {
  const row = opener.closest<HTMLElement>('[data-return-row]');
  const scroller = opener.closest<HTMLElement>(SCROLLER);
  if (scroller && scrollTop !== undefined) {
    scroller.scrollTop = scrollTop;
    const view = scroller.getBoundingClientRect();
    const box = opener.getBoundingClientRect();
    if (box.top >= view.top && box.bottom <= view.bottom) return;
  }
  // The middle of a row taller than the screen, or of a side panel's content, can leave its opener out of sight.
  const target = !scroller || (row && row.offsetHeight > scroller.clientHeight) ? opener : row;
  target?.scrollIntoView?.({ block: 'center', behavior: 'instant' as ScrollBehavior });
}

/** Test hook: forget the remembered place. */
export function clearRowReturn(): void {
  rowReturn.place = undefined;
}

interface Options {
  /** Stable name of this list. Several lists can share one history entry; a hook acts only on its own place. */
  scope: string;
  /** Ids of the rows the viewer may see now. A remembered row that left this list is not restored. */
  rowIds: readonly string[];
  /** The rows have settled (not loading, not failed). */
  ready: boolean;
  /** Receives the remembered extra (for example an open preview) once, before focus moves. */
  onRestore?: (detail: string | undefined) => void;
}

/**
 * Remember which control opened a record from a list and, when the same history entry comes back
 * for the same user, organisation and role, focus that control and scroll its row into view.
 * Mark each row `data-return-row="<id>"` and each opener `data-return-open="<name>"` inside `panelRef`.
 * Only a plain left click is remembered, so new-tab clicks do nothing.
 *
 * A list stays on the screen while the record it opened is still loading. The place it saved a moment ago is for the
 * next visit, so this visit never restores or forgets it. An opener that arrives late (its evidence is still loading)
 * gets the focus when it appears, unless the person has started to do something else.
 */
export function useRowReturn({ scope, rowIds, ready, onRestore }: Options): {
  panelRef: RefObject<HTMLElement | null>;
  remember: (event: MouseEvent, rowId: string, opener: string, detail?: string) => void;
  /** This visit came back to a remembered place that is not restored yet. */
  returning: boolean;
} {
  const entry = useLocation();
  const user = useAuth().currentUser;
  const userId = user?.id;
  const organisation = user?.org_id;
  const { realRole, effectiveRole } = useEffectiveRole();
  const panelRef = useRef<HTMLElement | null>(null);
  const restore = useRef(onRestore);
  restore.current = onRestore;
  // Read once: what this visit came back to. A place saved later belongs to the next visit.
  const [cameBackTo] = useState(() => (rowReturn.place?.scope === scope && rowReturn.place.key === entry.key ? rowReturn.place : undefined));
  const saved = useRef<Place | undefined>(undefined);
  const restoring = useRef<Place | undefined>(undefined);

  const remember = useCallback(
    (event: MouseEvent, rowId: string, opener: string, detail?: string) => {
      if (!organisation || !userId) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      rowReturn.place = {
        scope, key: entry.key, organisation, userId, realRole, effectiveRole, rowId, opener, detail, at: Date.now(),
        scrollTop: panelRef.current?.closest(SCROLLER)?.scrollTop,
      };
      saved.current = rowReturn.place;
    },
    [scope, entry.key, organisation, userId, realRole, effectiveRole],
  );

  const idsKey = rowIds.join('\u0000');
  useEffect(() => {
    const target = rowReturn.place;
    if (!target || target.scope !== scope || !ready) return;
    if (target === saved.current && entry.key === target.key) return;
    // Restoring may replace the address (the row moved to another page of the list); that is still the same visit.
    if (
      (entry.key !== target.key && restoring.current !== target) || organisation !== target.organisation || userId !== target.userId ||
      effectiveRole !== target.effectiveRole || realRole !== target.realRole ||
      Date.now() - target.at > ROW_RETURN_MAX_AGE_MS
    ) {
      rowReturn.place = undefined;
      return;
    }
    // The queue changed while the reviewer was away: never point at a row they can no longer see.
    if (!rowIds.includes(target.rowId)) {
      rowReturn.place = undefined;
      return;
    }
    if (restoring.current !== target) {
      restoring.current = target;
      if (target.detail !== undefined) restore.current?.(target.detail);
    }
    let observer: MutationObserver | undefined;
    const stop = () => {
      observer?.disconnect();
      document.removeEventListener('pointerdown', giveUp, true);
      document.removeEventListener('keydown', giveUp, true);
    };
    const giveUp = () => {
      if (rowReturn.place === target) rowReturn.place = undefined;
      stop();
    };
    const focusOpener = () => {
      if (rowReturn.place !== target) return true;
      const opener = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[data-return-open]') ?? []).find(
        (el) => el.dataset.returnOpen === target.opener && isInRow(el, target.rowId),
      );
      if (!opener) return false;
      rowReturn.place = undefined;
      opener.focus({ preventScroll: true });
      bringBack(opener, target.scrollTop);
      return true;
    };
    const frame = requestAnimationFrame(() => {
      if (focusOpener() || !panelRef.current) return;
      observer = new MutationObserver(() => { if (focusOpener()) stop(); });
      observer.observe(panelRef.current, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-return-row', 'data-return-open'] });
      document.addEventListener('pointerdown', giveUp, true);
      document.addEventListener('keydown', giveUp, true);
    });
    return () => { cancelAnimationFrame(frame); stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- idsKey stands for rowIds
  }, [scope, entry.key, organisation, userId, realRole, effectiveRole, ready, idsKey]);

  return { panelRef, remember, returning: cameBackTo !== undefined && rowReturn.place === cameBackTo && restoring.current !== cameBackTo };
}

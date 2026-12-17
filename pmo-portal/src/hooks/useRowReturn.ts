import { useCallback, useEffect, useRef, type MouseEvent, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';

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

interface Place {
  scope: string;
  key: string;
  organisation: string;
  userId: string;
  realRole: string | null | undefined;
  effectiveRole: string | null | undefined;
  rowId: string;
  opener: string;
  detail?: string;
  at: number;
}

// One place at a time, in memory only: it names no data and dies with the tab.
let place: Place | undefined;

/** Test hook: forget the remembered place. */
export function clearRowReturn(): void {
  place = undefined;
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
 */
export function useRowReturn({ scope, rowIds, ready, onRestore }: Options): {
  panelRef: RefObject<HTMLElement | null>;
  remember: (event: MouseEvent, rowId: string, opener: string, detail?: string) => void;
} {
  const entry = useLocation();
  const user = useAuth().currentUser;
  const userId = user?.id;
  const organisation = user?.org_id;
  const { realRole, effectiveRole } = useEffectiveRole();
  const panelRef = useRef<HTMLElement | null>(null);
  const restore = useRef(onRestore);
  restore.current = onRestore;

  const remember = useCallback(
    (event: MouseEvent, rowId: string, opener: string, detail?: string) => {
      if (!organisation || !userId) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      place = { scope, key: entry.key, organisation, userId, realRole, effectiveRole, rowId, opener, detail, at: Date.now() };
    },
    [scope, entry.key, organisation, userId, realRole, effectiveRole],
  );

  const idsKey = rowIds.join('\u0000');
  useEffect(() => {
    const target = place;
    if (!target || target.scope !== scope || !ready) return;
    if (
      entry.key !== target.key || organisation !== target.organisation || userId !== target.userId ||
      effectiveRole !== target.effectiveRole || realRole !== target.realRole ||
      Date.now() - target.at > ROW_RETURN_MAX_AGE_MS
    ) {
      place = undefined;
      return;
    }
    // The queue changed while the reviewer was away: never point at a row they can no longer see.
    if (!rowIds.includes(target.rowId)) {
      place = undefined;
      return;
    }
    if (target.detail !== undefined && restore.current) {
      const done = restore.current;
      restore.current = undefined;
      done(target.detail);
    }
    const frame = requestAnimationFrame(() => {
      if (place !== target) return;
      const opener = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('[data-return-open]') ?? []).find(
        (el) => el.dataset.returnOpen === target.opener && el.closest<HTMLElement>('[data-return-row]')?.dataset.returnRow === target.rowId,
      );
      if (!opener) return;
      place = undefined;
      opener.focus({ preventScroll: true });
      opener.closest('[data-return-row]')?.scrollIntoView?.({ block: 'center', behavior: 'instant' as ScrollBehavior });
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- idsKey stands for rowIds
  }, [scope, entry.key, organisation, userId, realRole, effectiveRole, ready, idsKey]);

  return { panelRef, remember };
}

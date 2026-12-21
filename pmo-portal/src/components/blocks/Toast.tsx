import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ToastClassnames, ToasterProps } from 'sonner';
import { getSonner, loadSonner, type SonnerModule } from '@/src/components/blocks/toastLibrary';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

const KIND_ICON: Record<ToastKind, IconName> = {
  info: 'inbox',
  success: 'check',
  warning: 'alert',
  error: 'alert',
};

const KIND_ICON_TONE: Record<ToastKind, string> = {
  info: 'text-muted-foreground',
  success: 'text-success',
  warning: 'text-warning-foreground',
  error: 'text-destructive',
};

const isUrgentKind = (kind: ToastKind) => kind === 'warning' || kind === 'error';

/** Ids are the app's own so a notice can be dismissed before the library knows it. */
const ID_BASE = 1_000_000_000;

interface WaitingNotice extends ActiveNotice {
  id: number;
  title: string;
  sub: string | undefined;
  duration: number;
  deadline: number;
}

const durationFor = (kind: ToastKind, message: string) =>
  // Warnings and errors carry remedies, so they persist until dismissed; routine notices
  // stay max(4s, 60ms per character), capped at 10s (DD-TOAST-1).
  isUrgentKind(kind) ? Infinity : Math.min(10_000, Math.max(4_000, 60 * message.length));

/**
 * #2502 — a notice may be painted over a control, but it never takes that control from the person.
 * The card and the stack that holds it are pointer-transparent, so every pixel except the notice's
 * own buttons hit-tests through to the page underneath (a row's status control, a table's row
 * actions, a docked action bar). The dismiss button re-enables the pointer for itself only.
 */
const NOTICE_PASS_THROUGH: React.CSSProperties = { pointerEvents: 'none' };

/** Emit + style come from the library surface; every class is a DESIGN.md token. */

const TOAST_CLASSNAMES: ToastClassnames = {
  toast: 'flex w-[min(360px,calc(100vw-2.5rem))] items-start gap-2 rounded-overlay border border-border bg-card py-3 pl-11 pr-3 max-[639px]:w-full text-control text-foreground shadow-[var(--shadow-lg)] [&_svg]:size-4 [&_svg]:shrink-0',
  content: 'min-w-0 flex-1',
  title: 'font-semibold',
  description: 'text-muted-foreground',
  // Keep dismissal inside the leading edge, clear of the page's trailing row-menu controls.
  // Sonner places it half outside; `!` keeps the whole target inside the reserved padding.
  closeButton:
    '!pointer-events-auto !absolute !left-2 !right-auto !top-2 z-10 flex size-[var(--control-height-sm)] !translate-x-0 !translate-y-0 items-center justify-center rounded-md !border-0 !bg-transparent text-muted-foreground hover:!bg-surface-hover hover:text-foreground active:!bg-surface-pressed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  success: 'save-pulse',
};

const TOAST_ICONS: ToasterProps['icons'] = {
  info: <Icon name={KIND_ICON.info} className={KIND_ICON_TONE.info} />,
  success: <Icon name={KIND_ICON.success} className={KIND_ICON_TONE.success} />,
  warning: <Icon name={KIND_ICON.warning} className={KIND_ICON_TONE.warning} />,
  error: <Icon name={KIND_ICON.error} className={KIND_ICON_TONE.error} />,
  close: <Icon name="x" />,
};

interface ToastApi {
  toast: {
    (title: string, kind?: ToastKind): number;
    (title: string, sub?: string, kind?: ToastKind): number;
  };
  dismiss: (id: number) => void;
  clear: () => void;
}
const ToastCtx = createContext<ToastApi | undefined>(undefined);

interface ActiveNotice {
  kind: ToastKind;
  message: string;
  order: number;
}

/**
 * Toasts on Sonner (stacking, alt+T hotkey to lift/pin and Escape to release, reduced-motion off)
 * styled purely with DESIGN.md tokens. A notice is pointer-transparent (only its dismiss button is
 * clickable), so it never takes the pointer from the control it is painted over (#2502). This
 * module keeps the app's call API (`toast(title, sub?, kind?)`, `dismiss`, `clear`) and owns the
 * two persistent announcement regions: the polite `role="status"` region mirrors the newest
 * routine toast, the assertive `role="alert"` region mirrors the newest warning/error — remedies
 * stay announced until they leave.
 *
 * The `[data-toast-container]` seam is placement state only: an open `aria-modal`
 * overlay moves the stack to the safe top edge; a side drawer additionally tucks it
 * below its measured header band (`--toast-top-inset`, re-measured on resize —
 * issue 1816) so a remedy never covers the drawer's title or footer actions.
 */
export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation('common');
  const isPhone = useIsNarrow();
  const [statusAnnouncement, setStatusAnnouncement] = useState('');
  const [alertAnnouncement, setAlertAnnouncement] = useState('');
  const statusRef = useRef('');
  const alertRef = useRef('');
  const lastAnnouncement = useRef<{ urgent: boolean; message: string } | null>(null);
  const active = useRef(new Map<number, ActiveNotice>());
  const seq = useRef(0);
  const [library, setLibrary] = useState<SonnerModule | null>(getSonner());
  const toasterMounted = useRef(false);
  const waiting = useRef<WaitingNotice[]>([]);
  const [waitingView, setWaitingView] = useState<WaitingNotice[]>([]);
  const waitingTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const putSlot = useCallback((urgent: boolean, message: string) => {
    if (urgent) {
      alertRef.current = message;
      setAlertAnnouncement(message);
    } else {
      statusRef.current = message;
      setStatusAnnouncement(message);
    }
  }, []);

  const announce = useCallback(
    (kind: ToastKind, message: string) => {
      const urgent = isUrgentKind(kind);
      const previous = lastAnnouncement.current;
      lastAnnouncement.current = { urgent, message };
      if (previous && previous.urgent === urgent && previous.message === message) {
        // Re-announce an identical message by clearing and restoring the region.
        putSlot(urgent, '');
        setTimeout(() => putSlot(urgent, message), 0);
        return;
      }
      putSlot(urgent, message);
    },
    [putSlot],
  );

  const forget = useCallback(
    (id: number) => {
      const removed = active.current.get(id);
      if (!removed || !active.current.delete(id)) return;
      const urgent = isUrgentKind(removed.kind);
      const slotMessage = urgent ? alertRef.current : statusRef.current;
      if (slotMessage !== removed.message) return; // A newer same-kind notice owns the region.
      const remaining = [...active.current.values()]
        .filter((notice) => isUrgentKind(notice.kind) === urgent)
        .sort((a, b) => b.order - a.order);
      const nextMessage = remaining[0]?.message ?? '';
      if (nextMessage !== slotMessage) putSlot(urgent, nextMessage);
    },
    [putSlot],
  );

  const listRef = useRef<HTMLOListElement>(null);
  const priorFocus = useRef<HTMLElement | null>(null);

  /** Focus never falls to the page when a notice leaves: it goes to a neighbour, else back where it was. */
  const showWaiting = useCallback(() => {
    const next = [...waiting.current];
    const list = listRef.current;
    const holder = list && list.contains(document.activeElement) ? document.activeElement : null;
    if (list && holder) {
      const items = [...list.querySelectorAll<HTMLElement>('[data-toast-fallback-item]')];
      const keep = (item: HTMLElement) => next.some((notice) => String(notice.id) === item.dataset.toastFallbackItem);
      const own = items.findIndex((item) => item.contains(holder));
      const neighbour = own < 0
        ? undefined
        : [...items.slice(own + 1), ...items.slice(0, own).reverse()].find(keep);
      if (own >= 0 && keep(items[own])) {
        // The focused notice stays.
      } else if (neighbour) {
        neighbour.querySelector<HTMLElement>('button')?.focus();
      } else {
        const back = priorFocus.current;
        if (back?.isConnected) back.focus();
        else (holder as HTMLElement).blur();
      }
    }
    setWaitingView(next);
  }, []);

  const dropWaiting = useCallback(
    (id: number) => {
      const timer = waitingTimers.current.get(id);
      if (timer !== undefined) clearTimeout(timer);
      waitingTimers.current.delete(id);
      const before = waiting.current.length;
      waiting.current = waiting.current.filter((notice) => notice.id !== id);
      if (waiting.current.length !== before) showWaiting();
    },
    [showWaiting],
  );

  const emit = useCallback(
    (notice: WaitingNotice, duration: number) => {
      void getSonner()?.toast[notice.kind](notice.title, {
        id: notice.id,
        description: notice.sub,
        duration,
        onDismiss: () => forget(notice.id),
        onAutoClose: () => forget(notice.id),
      });
    },
    [forget],
  );

  const toast = useCallback(
    (title: string, subOrKind?: string, kind?: ToastKind): number => {
      const isKind = (value: string | undefined): value is ToastKind =>
        value === 'info' || value === 'success' || value === 'warning' || value === 'error';
      const resolvedKind = kind ?? (isKind(subOrKind) ? subOrKind : 'info');
      const sub = kind || !isKind(subOrKind) ? subOrKind : undefined;
      const message = [title, sub].filter(Boolean).join(' ');
      const duration = durationFor(resolvedKind, message);
      const id = ID_BASE + ++seq.current;
      const notice: WaitingNotice = { id, kind: resolvedKind, message, order: seq.current, title, sub, duration, deadline: Date.now() + duration };
      active.current.set(id, notice);
      announce(resolvedKind, message);
      if (toasterMounted.current && getSonner()) {
        emit(notice, duration);
        return id;
      }
      // The library is not on screen yet: show from the fallback list and start the load.
      waiting.current = [...waiting.current, notice];
      showWaiting();
      if (duration !== Infinity) {
        waitingTimers.current.set(
          id,
          setTimeout(() => {
            dropWaiting(id);
            forget(id);
          }, duration),
        );
      }
      loadSonner().then(
        (loaded) => setLibrary(loaded),
        () => undefined, // The fallback keeps showing every notice.
      );
      return id;
    },
    [announce, forget, emit, showWaiting, dropWaiting],
  );

  const dismiss = useCallback(
    (id: number) => {
      forget(id); // Announcement upkeep is synchronous; the library removes the element.
      dropWaiting(id);
      getSonner()?.toast.dismiss(id);
    },
    [forget, dropWaiting],
  );

  const clear = useCallback(() => {
    active.current.clear();
    lastAnnouncement.current = null;
    putSlot(false, '');
    putSlot(true, '');
    waitingTimers.current.forEach((timer) => clearTimeout(timer));
    waitingTimers.current.clear();
    waiting.current = [];
    showWaiting();
    getSonner()?.toast.dismiss();
  }, [putSlot, showWaiting]);

  // The library's stack subscribes in its own mount effect, which runs before this one: only
  // now can it receive the notices that waited, with the time they have left.
  useEffect(() => {
    if (!library) return;
    toasterMounted.current = true;
    const replay = waiting.current;
    waiting.current = [];
    waitingTimers.current.forEach((timer) => clearTimeout(timer));
    waitingTimers.current.clear();
    for (const notice of replay) {
      const left = notice.duration === Infinity ? Infinity : notice.deadline - Date.now();
      if (left <= 0) forget(notice.id);
      else emit(notice, left);
    }
    if (replay.length) showWaiting();
  }, [library, emit, forget, showWaiting]);

  // While notices wait, the library's own Alt+T / Escape are not there: the fallback list answers.
  const hasWaiting = waitingView.length > 0;
  useEffect(() => {
    if (!hasWaiting) return;
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.code !== 'KeyT' || !listRef.current) return;
      event.preventDefault();
      if (!listRef.current.contains(document.activeElement)) priorFocus.current = document.activeElement as HTMLElement | null;
      listRef.current.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [hasWaiting]);

  // Disposal (sign-out unmounts the provider) drops everything still waiting.
  useEffect(() => {
    const timers = waitingTimers.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
      waiting.current = [];
      toasterMounted.current = false;
    };
  }, []);

  const api = useMemo<ToastApi>(() => ({ toast, dismiss, clear }), [toast, dismiss, clear]);

  // Placement seam: measure open aria-modal overlays on every mutation/resize. An open
  // dialog moves the stack to the top edge; a side drawer is edge-anchored, so the
  // generic remedy would land its header — measure the live header band instead (1816).
  const [overlay, setOverlay] = useState<{ dialog: boolean; drawerInset: number | null }>({
    dialog: false,
    drawerInset: null,
  });
  useEffect(() => {
    let openOverlays: Element[] = [];
    const sync = () => {
      const overlays = document.querySelectorAll<HTMLElement>('[aria-modal="true"]');
      openOverlays = Array.from(overlays);
      const drawer = Array.from(overlays).find((candidate) => candidate.hasAttribute('data-drawer-panel'));
      let drawerInset: number | null = null;
      if (drawer) {
        const header = drawer.querySelector<HTMLElement>(':scope > [data-drawer-header]');
        drawerInset = Math.ceil((header?.getBoundingClientRect().bottom ?? 0) + 12);
      } else {
        // The navigation drawer pins Approvals at its top: a toast lands below that row, not over it.
        const pinned = Array.from(overlays)
          .map((candidate) => candidate.querySelector<HTMLElement>('[data-rail-pinned-approvals]'))
          .find((row): row is HTMLElement => row !== null);
        if (pinned) drawerInset = Math.ceil(pinned.getBoundingClientRect().bottom + 12);
      }
      setOverlay((previous) => {
        const next = { dialog: overlays.length > 0, drawerInset };
        return previous.dialog === next.dialog && previous.drawerInset === next.drawerInset ? previous : next;
      });
    };
    // The header can wrap taller after the resize event (fonts, reflow), so its own size is observed too.
    let sizeObserver: ResizeObserver | undefined;
    let observed: Element | null = null;
    const watchHeader = () => {
      const header = document.querySelector('[data-drawer-panel][aria-modal="true"] > [data-drawer-header]');
      if (header === observed || typeof ResizeObserver === 'undefined') return;
      sizeObserver?.disconnect();
      observed = header;
      if (!header) return;
      sizeObserver ??= new ResizeObserver(sync);
      sizeObserver.observe(header);
    };
    // Only changes to a modal, or a subtree containing one, can affect placement. Unrelated page
    // commits skip the whole-document scan even while a drawer is open.
    const isModal = (node: Node) => node instanceof Element && (node.matches('[aria-modal="true"]') || node.querySelector('[aria-modal="true"]') !== null);
    let anyOpen = false;
    const onMutation = (records?: MutationRecord[]) => {
      if (records && !records.some((r) =>
        r.type === 'attributes'
        || (anyOpen && r.target instanceof Element && r.target.closest('[aria-modal="true"]') !== null)
        || [...r.addedNodes, ...r.removedNodes].some(isModal)
      ) && !openOverlays.some((overlay) => !overlay.isConnected)) return;
      sync();
      anyOpen = openOverlays.length > 0;
      watchHeader();
    };
    onMutation();
    const observer = new MutationObserver(onMutation);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-modal'] });
    window.addEventListener('resize', sync);
    return () => {
      observer.disconnect();
      sizeObserver?.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, []);

  const atTop = overlay.dialog || overlay.drawerInset !== null;
  // Phone: toasts sit at the top under the header, full width with the page gutters, so they
  // never cover the bottom action area, the bottom bar or the control that failed. A page that
  // pins controls under the app header (the timesheet week stepper, VD-12) publishes its own
  // band bottom as --toast-phone-top-inset; without it the app header height is the fallback.
  const topOffset =
    overlay.drawerInset !== null
      ? `${overlay.drawerInset}px`
      : isPhone
        ? 'calc(var(--toast-phone-top-inset, var(--header-h)) + env(safe-area-inset-top) + 8px)'
        : 'max(12px, env(safe-area-inset-top))';
  const sideOffset = isPhone ? 'var(--space-page-gutter)' : '1.25rem';
  const bottomOffset = 'calc(1.25rem + var(--mobile-action-bar-height, 0px) + var(--phone-nav-height, 0px))';

  return (
    <ToastCtx.Provider value={api}>
      {children}
      {/* Persistent for the provider's lifetime: content is added only after a toast fires,
          because inserting a live region and its message together is unreliable. */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusAnnouncement}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {alertAnnouncement}
      </div>
      <div
        data-toast-container
        aria-hidden="true"
        className="hidden"
        data-dialog-open={overlay.dialog ? 'true' : 'false'}
        {...(overlay.drawerInset !== null ? { 'data-overlay-drawer': 'true' } : {})}
        {...(overlay.drawerInset !== null ? { style: { '--toast-top-inset': `${overlay.drawerInset}px` } as React.CSSProperties } : {})}
      />
      {waitingView.length > 0 && (
        <ol
          ref={listRef}
          tabIndex={-1}
          onFocus={(event) => {
            const from = event.relatedTarget as HTMLElement | null;
            if (!event.currentTarget.contains(from)) priorFocus.current = from ?? priorFocus.current;
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            const back = priorFocus.current;
            if (back?.isConnected) back.focus();
            else (document.activeElement as HTMLElement | null)?.blur();
          }}
          data-toast-fallback
          className="pointer-events-none fixed z-[1000] m-0 flex list-none flex-col gap-2.5 p-0"
          style={{ top: atTop || isPhone ? topOffset : undefined, bottom: atTop || isPhone ? undefined : bottomOffset, right: sideOffset, left: isPhone ? sideOffset : undefined }}
        >
          {waitingView.map((notice) => (
            <li key={notice.id} data-toast-fallback-item={notice.id} className={`relative ${TOAST_CLASSNAMES.toast}`} style={NOTICE_PASS_THROUGH}>
              <Icon name={KIND_ICON[notice.kind]} className={KIND_ICON_TONE[notice.kind]} />
              <div className={TOAST_CLASSNAMES.content}>
                <div className={TOAST_CLASSNAMES.title}>{notice.title}</div>
                {notice.sub ? <div className={TOAST_CLASSNAMES.description}>{notice.sub}</div> : null}
              </div>
              <button
                type="button"
                aria-label={t('toast.dismiss', 'Dismiss notification')}
                onClick={() => dismiss(notice.id)}
                className="pointer-events-auto absolute left-2 top-2 z-10 flex size-[var(--control-height-sm)] items-center justify-center rounded-md text-muted-foreground hover:bg-surface-hover hover:text-foreground active:bg-surface-pressed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="x" />
              </button>
            </li>
          ))}
        </ol>
      )}
      <div aria-live="off">
      {library && <library.Toaster
        // The two regions above own announcements; the library's own polite region would
        // read every toast a second time.
        ref={(section) => section?.removeAttribute('aria-live')}
        position={isPhone ? 'top-center' : atTop ? 'top-right' : 'bottom-right'}
        offset={{ top: topOffset, right: sideOffset, left: sideOffset, bottom: bottomOffset }}
        mobileOffset={{ top: topOffset, right: sideOffset, left: sideOffset, bottom: bottomOffset }}
        gap={10}
        visibleToasts={4}
        theme="light"
        // Sonner defaults to a 999999999 stack; menus/popovers sit at 1010 and must stay above it.
        // Pass-through (#2502): the stack box itself (including the gaps between notices) never
        // takes the pointer either — its only hit target is a notice's own button.
        style={{ zIndex: 1000, ...NOTICE_PASS_THROUGH } as React.CSSProperties}
        closeButton
        toastOptions={{
          unstyled: true,
          classNames: TOAST_CLASSNAMES,
          closeButtonAriaLabel: t('toast.dismiss', 'Dismiss notification'),
          style: NOTICE_PASS_THROUGH,
        }}
        icons={TOAST_ICONS}
      />}
      </div>
    </ToastCtx.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components -- hook co-located with its provider
export const useToast = (): ToastApi => {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be used within a ToastProvider');
  return ctx;
};

/** Non-throwing `useToast` for hooks that may run outside a provider (a notice is then simply skipped). */
// eslint-disable-next-line react-refresh/only-export-components -- hook co-located with its provider
export const useOptionalToast = (): ToastApi | null => useContext(ToastCtx) ?? null;

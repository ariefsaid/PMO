import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/lib/ui/cn';
import { RailDrawerContext } from './railDrawerContext';
import { useFocusTrap } from '@/src/hooks/useFocusTrap';
import { isTabSwitchNavState } from '@/src/lib/tabSwitchNav';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import {
  PANEL_DOCK_MIN_WIDTH,
  PANEL_PREFS_CHANGED_EVENT,
  readPanelMode,
  readPanelWidth,
  type PanelMode,
  type PanelPrefsChangedDetail,
} from '@/src/lib/panel/panelPrefs';

interface AppShellProps {
  rail: React.ReactNode;
  header: React.ReactNode;
  children: React.ReactNode;
  /** Optional full-bleed strip pinned to the top of `main` (e.g. the
   *  impersonation banner). Rendered above the padded content container. */
  banner?: React.ReactNode;
  /** Account actions shown in the phone navigation drawer. */
  drawerActions?: React.ReactNode;
  /** Shared navigation drawer state (phone More or compact-tablet More). */
  railOpen?: boolean;
  onCloseRail?: () => void;
  /**
   * Agent AssistantPanel — rendered as a sibling of <main> when the
   * agentAssistant feature flag is on (FR-AP-002, AC-AP-001/002, D-A2-6).
   * The panel owns its own positioning in overlay mode. In docked mode, AppShell
   * reserves a right-side grid column so <main> reflows beside it (AC-AXP-019).
   * When undefined (flag off), nothing is rendered and the layout is unchanged.
   */
  assistant?: React.ReactNode;
  /** Whether the keep-mounted assistant is currently open/visible. */
  assistantOpen?: boolean;
  /**
   * #2061 phone bottom bar (Home · Approvals · My Tasks · Search · More). Rendered as a fixed element
   * outside `<main>`; absent on desktop, where nothing about the shell changes.
   */
  phoneNav?: React.ReactNode;
}

/**
 * Class of the shell's `<main>` scroll container. index.css styles it, and the list-return seam
 * (`useListReturn`) captures and restores its `scrollTop`.
 */
export const MAIN_SCROLL_CLASS = 'main-scroll';

/**
 * The CSS-grid app shell: rail / header / main. `main` is a
 * programmatically-focusable landmark (skip-link target + focus-on-route-
 * change). ≤1100px: the rail collapses (--rail-w:0 via index.css media query)
 * and renders as an overlay drawer instead.
 *
 * C3 Shell Hardening (AC-IXD-MOBILE-W4-C3):
 *  - h-[100dvh] (not h-screen) — avoids the iOS Safari URL-bar viewport jump.
 *  - The responsive More drawer is a proper modal: role=dialog aria-modal, focus-trap,
 *    Esc-to-close, scrim-to-close, visible × button, focus-in-on-open,
 *    focus-restore-to-More-on-close, background inert, body scroll-lock,
 *    safe-area-inset padding.
 *  - Content gutter max-[1101px]:px-4 for narrower mobile gutters.
 *  - Breadcrumb truncation is handled in Breadcrumb.tsx.
 */
export const AppShell: React.FC<AppShellProps> = ({
  rail,
  header,
  children,
  banner,
  drawerActions,
  railOpen = false,
  onCloseRail,
  assistant,
  assistantOpen = false,
  phoneNav,
}) => {
  const { t } = useTranslation();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  // The element focused before the drawer opened (restored on close).
  const drawerTriggerRef = useRef<HTMLElement | null>(null);
  // The navigation trigger kept after close, and the pathname at the moment a drawer link was
  // chosen: a route committing after the drawer closed must return focus to the trigger, not main.
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const drawerNavFromRef = useRef<string | null>(null);
  const [assistantPrefs, setAssistantPrefs] = useState<{
    mode: PanelMode;
    width: number;
  }>(() => ({
    mode: readPanelMode(),
    width: readPanelWidth(),
  }));

  useEffect(() => {
    if (!assistant) return;
    const onPrefsChanged = (event: Event) => {
      const detail =
        event instanceof CustomEvent
          ? (event.detail as PanelPrefsChangedDetail | undefined)
          : undefined;
      setAssistantPrefs((current) => ({
        mode: detail?.mode ?? readPanelMode(),
        width: detail?.width ?? readPanelWidth() ?? current.width,
      }));
    };
    window.addEventListener(PANEL_PREFS_CHANGED_EVENT, onPrefsChanged);
    return () => window.removeEventListener(PANEL_PREFS_CHANGED_EVENT, onPrefsChanged);
  }, [assistant]);

  const roomToDock = useIsDesktop(PANEL_DOCK_MIN_WIDTH);
  const showPersistentRail = !useIsNarrow(1100);
  const assistantDocked = Boolean(
    assistant && assistantOpen && roomToDock && assistantPrefs.mode === 'docked'
  );

  // Move focus to main on route change (a11y: focus-on-route-change) and reset
  // scroll. Skip the very first mount so we don't yank focus on load.
  // #879 (WCAG 2.4.3): record pages encode the active tab in the URL, so an arrow-key
  // tab switch is also a pathname change — but it is NOT a route change to the user.
  // Skip focus only when the marker is present AND both locations are within the same
  // project/procurement record. Router history can retain that state on later real
  // navigations, so the marker alone must never suppress the route-focus move.
  // Focus and scroll are route-change behavior: state-only updates (including list
  // search/filter updates that clear one-shot return state) must not steal focus.
  // The state at the pathname transition is still read to preserve #879 tab switches.
  const mounted = useRef(false);
  const previousPathname = useRef(location.pathname);
  const { pathname, state } = location;
  const stateRef = useRef(state);
  stateRef.current = state;
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      previousPathname.current = pathname;
      return;
    }
    const previousRecordBase = previousPathname.current.match(/^\/(projects|procurement)\/([^/]+)/u);
    const currentRecordBase = pathname.match(/^\/(projects|procurement)\/([^/]+)/u);
    const sameRecordBase =
      previousRecordBase?.[0] !== undefined &&
      previousRecordBase[0] === currentRecordBase?.[0];
    const safetyDaySaved = previousPathname.current === '/safety-days/new' && pathname.startsWith('/safety-days/');
    previousPathname.current = pathname;
    const navFrom = drawerNavFromRef.current;
    drawerNavFromRef.current = null;
    const trigger = lastTriggerRef.current;
    if (navFrom !== null && navFrom !== pathname && trigger?.isConnected) {
      // Chosen from the navigation drawer: focus belongs on its opener (AC-SHELL-001), whether
      // the route committed before or after the drawer closed.
      trigger.focus();
      mainRef.current?.scrollTo?.({ top: 0 });
      return;
    }
    const sameRecordTabSwitch = isTabSwitchNavState(stateRef.current) && (sameRecordBase || safetyDaySaved);
    if (sameRecordTabSwitch) return;
    mainRef.current?.focus();
    mainRef.current?.scrollTo?.({ top: 0 });
  }, [pathname]);

  // Remember the navigation trigger when it receives focus. The subsequent render that
  // marks the background inert may already have moved document.activeElement to body.
  useEffect(() => {
    const rememberTrigger = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement) {
        const trigger = target.closest<HTMLElement>('[data-drawer-toggle]');
        if (trigger) {
          drawerTriggerRef.current = trigger;
          lastTriggerRef.current = trigger;
        }
      }
    };
    document.addEventListener('focusin', rememberTrigger);
    return () => document.removeEventListener('focusin', rememberTrigger);
  }, []);

  // C3: Focus management for the drawer.
  // On open: retain the focused More trigger, then move focus into the drawer.
  // On close: restore focus to the captured trigger.
  useEffect(() => {
    let releaseAutoFocus: (() => void) | undefined;
    if (railOpen) {
      drawerNavFromRef.current = null; // a same-route link click must not leak into a later navigation
      // Keep the tracked trigger; applying `inert` can move activeElement to body
      // before this passive effect runs. Use current focus only as a fallback.
      const activeElement = document.activeElement as HTMLElement | null;
      if (!drawerTriggerRef.current) drawerTriggerRef.current = activeElement;
      // Move focus into the first focusable in the drawer, or the dialog itself.
      // setTimeout(0) defers past the synchronous render so the drawer DOM is
      // committed; this works in both browsers and jsdom (unlike requestAnimationFrame
      // which jsdom does not run automatically).
      const t = setTimeout(() => {
        const root = drawerRef.current;
        if (!root) return;
        const first = root.querySelector<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        // The rail may still be downloading. Until the person moves focus themselves, the rail
        // may take it when it arrives (#3534): this mark says focus is still where the shell put it.
        root.dataset.autoFocus = 'pending';
        (first ?? root).focus();
        const release = () => { delete root.dataset.autoFocus; };
        root.addEventListener('focusin', release, { once: true });
        releaseAutoFocus = () => root.removeEventListener('focusin', release);
      }, 0);
      return () => { clearTimeout(t); releaseAutoFocus?.(); };
    } else if (drawerTriggerRef.current) {
      drawerTriggerRef.current.focus();
      drawerTriggerRef.current = null;
    }
  }, [railOpen]);

  // C3: Body scroll-lock while drawer is open (prevents background scroll on mobile).
  useEffect(() => {
    if (railOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [railOpen]);

  // C3: Esc key closes the drawer.
  useEffect(() => {
    if (!railOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRail?.();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [railOpen, onCloseRail]);

  // C3: Focus trap — Tab/Shift+Tab cycles within the drawer panel.
  const trapFocus = useFocusTrap(drawerRef);
  // While the rail downloads the drawer may hold nothing focusable: Tab must stay on the dialog.
  const onTrapKeyDown = useCallback((e: React.KeyboardEvent) => {
    const root = drawerRef.current;
    if (e.key === 'Tab' && root && !root.querySelector('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')) {
      e.preventDefault();
      root.focus();
      return;
    }
    trapFocus(e);
  }, [trapFocus]);

  const handleClose = useCallback(() => {
    onCloseRail?.();
  }, [onCloseRail]);

  return (
    <div
      // AC-A11Y-MODAL-001: the handle EntityFormModal/`inert`s while a modal dialog is
      // open, so the skip link + rail + header + main cannot be tabbed into behind the
      // scrim (`aria-modal` alone is advisory). The toast host lives OUTSIDE this shell
      // and stays announceable.
      // Paint containment stops the main scroll content extending the document's scrollable
      // area beyond this viewport-sized shell, while leaving main as the page scroller.
      data-app-shell="root"
      className="grid h-[calc(100dvh/var(--app-zoom,1))] w-full overflow-hidden bg-[hsl(var(--surface-canvas))] [contain:paint]"
      style={{
        // The frame: a tinted canvas with the rail and the page as two rounded panels, a gap apart.
        // The top bar sits inside the page panel (its top edge), `main` is the rest of it.
        padding: 'var(--shell-pad) var(--shell-pad) var(--shell-pad-b, var(--shell-pad))',
        columnGap: 'var(--shell-gap)',
        // minmax(0, 1fr) (not bare 1fr): a `1fr` track defaults to a min-content
        // MINIMUM, which lets a wide nowrap child (data table / toolbar) blow the
        // main column past the viewport at narrow widths — clipping right-edge
        // content (e.g. the Companies toolbar search at 375px). The 0 minimum lets
        // the track shrink so inner `overflow-x-auto` scrollers own their width.
        gridTemplateColumns: assistantDocked
          ? `var(--rail-w) minmax(0, 1fr) ${assistantPrefs.width}px`
          : 'var(--rail-w) minmax(0, 1fr)',
        gridTemplateRows: 'auto minmax(0, 1fr)',
        gridTemplateAreas: assistantDocked
          ? '"rail header assistant" "rail main assistant"'
          : '"rail header" "rail main"',
      }}
    >
      {/* #2084: first in the DOM, so it is the first Tab stop with and without the persistent rail. */}
      <div className="shell-skip contents print:hidden" inert={railOpen || undefined}>
        <a
          href="#main"
          data-shell-skip-link
          className="sr-only z-[1000] rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:absolute focus:left-3 focus:top-3"
        >
          {t('shell.skipLink.mainContent', 'Skip to main content')}
        </a>
      </div>

      {/* Persistent grid-area rail. Mount only above the breakpoint that zeroes
          --rail-w in index.css; the drawer copy below remains available on smaller screens.
          C3: inert while the mobile drawer is open so keyboard/screen-reader
          users cannot escape into the persistent rail. */}
      <div
        className="rail-persistent contents"
        style={{ gridArea: 'rail' }}
        // C3: make non-focusable while the drawer is open (the drawer is the
        // only keyboard surface). React 19 maps boolean true → the bare `inert`
        // attribute; undefined removes it.
        inert={railOpen || undefined}
      >
        {showPersistentRail && rail}
      </div>

      <div
        className="shell-header contents"
        style={{ gridArea: 'header' }}
        inert={railOpen || undefined}
      >
        {header}
      </div>

      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        // min-w-0: a CSS-grid item defaults to min-width:auto, which lets a wide
        // child (a nowrap data table / toolbar) blow the `1fr` track past the
        // viewport at narrow widths — clipping right-edge content (e.g. the
        // Companies toolbar search at 375px). min-w-0 lets the track constrain
        // the content so inner `overflow-x-auto` scrollers handle their own width.
        // C3: inert while the mobile drawer is open.
        // #2084: the scroll padding keeps a focused field above the docked phone bars.
        className={`${MAIN_SCROLL_CLASS} scroll-pb-[calc(var(--phone-nav-height,0px)+var(--mobile-action-bar-height,0px))] min-w-0 overflow-y-auto overflow-x-hidden bg-[hsl(var(--surface-canvas))] outline-none`}
        style={{ gridArea: 'main' }}
        inert={railOpen || undefined}
      >
        {banner}
        {/* Page gutters come from the shared token: 24px on wide screens, 16px below 922px.
            #2061: THE one bottom inset. On a phone the page pads by the bar's measured height
            (`--phone-nav-height`, safe area included) plus any page action bar stacked on it
            (`--mobile-action-bar-height`), with a normal gutter above the docked bars. No screen adds its own. The nav token is 0 above the phone breakpoint; the action-bar token is published at any width a bar is docked. */}
        <div className="mx-auto max-w-[1600px] px-[var(--space-page-gutter)] pt-5 max-[1101px]:pt-4 pb-[calc(var(--space-page-gutter)+var(--phone-nav-height,0px)+var(--mobile-action-bar-height,0px))]">
          {children}
        </div>
      </main>

      {/* FR-AP-002 / AC-AP-001/002: AssistantPanel is mounted outside <main> as
          a sibling so it is never inside the main landmark. In overlay mode the
          wrapper is display:contents and the panel owns fixed positioning. In
          docked mode this wrapper occupies the reserved assistant grid area so
          <main> reflows beside the panel (AC-AXP-019). */}
      {assistant && (
        <div
          data-assistant-dock-slot={assistantDocked ? 'true' : undefined}
          className={assistantDocked ? 'min-h-0 min-w-0' : 'contents'}
          style={assistantDocked ? { gridArea: 'assistant' } : undefined}
          inert={railOpen || undefined}
        >
          {assistant}
        </div>
      )}

      {/* #2061: phone bottom bar. A sibling of <main> (never inside the main landmark), and
          inert while the rail drawer is open — the drawer is then the only surface. */}
      {phoneNav && (
        <div className="contents" inert={railOpen || undefined}>
          {phoneNav}
        </div>
      )}

      {/* C3: Mobile rail drawer overlay (≤1100px) — proper modal dialog.
          - role=dialog aria-modal for AT
          - focus-trap (useFocusTrap) + Esc + scrim-close
          - visible × button to close
          - safe-area-inset padding so rail clears notch/home-indicator
          - background (rail-persistent + main) marked inert (above)
          - body scroll-lock (useEffect above)
          The drawer renders on all viewport sizes so SSR/RTL tests work;
          the CSS max-[1101px]:block/min-[1101px]:hidden hides it on desktop.
          Focus trap and Esc operate regardless of CSS visibility — this is
          intentional so the a11y contract is always satisfied.

          NOTE: onKeyDown is on the OUTER wrapper (not the dialog panel) so
          Tab events bubble from any focusable inside the drawer to the trap
          handler BEFORE userEvent / the browser moves focus naturally. The
          same pattern is used by CommandPalette. */}
      {railOpen && (
        <div
          className="fixed inset-0 z-[60] max-[1101px]:block min-[1101px]:hidden"
          onKeyDown={onTrapKeyDown}
        >
          {/* Scrim — desaturated near-black, low alpha (No-Pure-Black-Shadow Rule). */}
          <div
            data-testid="drawer-scrim"
            className="confirm-scrim-anim absolute inset-0 bg-[hsl(var(--scrim)/0.4)]"
            onClick={handleClose}
            aria-hidden
          />

          {/* Drawer panel — a proper modal dialog. */}
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={t('shell.drawer.navigationMenu', 'Navigation menu')}
            tabIndex={-1}
            className={cn(
              'outline-none drawer-left-anim',
              'absolute inset-y-0 left-0 flex w-[224px] flex-col bg-card shadow-xl',
              // C3: safe-area-inset-left/top so the drawer clears notch/home-bar.
              'safe-area-drawer',
            )}
            style={{
              // C3: safe-area insets applied inline so they work without
              // Tailwind arbitrary-value support for env().
              paddingTop: 'env(safe-area-inset-top)',
              paddingLeft: 'env(safe-area-inset-left)',
              paddingBottom: 'env(safe-area-inset-bottom)',
            }}
          >
            {/* Rail nav content — same node as the persistent rail. */}
            <RailDrawerContext.Provider value>
              <div
                className="min-h-0 flex-1 overflow-y-auto"
                onClickCapture={(e) => {
                  if (e.target instanceof Element && e.target.closest('a[href]')) {
                    drawerNavFromRef.current = pathname;
                  }
                }}
              >{rail}</div>
            </RailDrawerContext.Provider>
            {drawerActions && (
              <div className="shrink-0 border-t border-border p-2.5" data-drawer-actions>
                {drawerActions}
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
};

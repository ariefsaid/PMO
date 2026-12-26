import React, { useContext, useEffect, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';

import { AfterFirstDataContext } from './afterFirstDataContext';

/**
 * Holds secondary reads until the opening screen's marked first content is ready, or an unmarked screen settles.
 * Marked routes must paint their ready result. An unmarked route also counts as settled when nothing was read for one
 * second: a section that still says it is loading then can only be waiting for this gate (#3541), and a screen may have no heading.
 */
const QUIET_MS = 1_000;
const MAX_WAIT_MS = 10_000;
export const AfterFirstData: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useContext(QueryClientContext);
  const [ready, setReady] = useState(!queryClient);
  useEffect(() => {
    if (!queryClient || ready) return;
    let frame: number | undefined;
    const visible = (element: Element) => {
      if (!element.isConnected || element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
      for (let node: Element | null = element; node; node = node.parentElement) {
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
      }
      return true;
    };
    const firstVisibleMarker = (root: ParentNode | null) => root
      ? Array.from(root.querySelectorAll('[data-first-content]')).find(visible) ?? null
      : null;
    // Route drawers are portalled outside main. Even an already cached page behind one
    // must wait for the visible result, including when the person has to retry.
    const marker = (main: HTMLElement | null) => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).reverse();
      for (const dialog of dialogs) {
        if (!visible(dialog)) continue;
        const drawerMarker = firstVisibleMarker(dialog);
        if (drawerMarker) return drawerMarker;
      }
      return firstVisibleMarker(main);
    };
    let expired = false;
    let quiet = false;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    const watchQuiet = () => {
      if (queryClient.isFetching()) {
        clearTimeout(quietTimer);
        quietTimer = undefined;
        quiet = false;
      } else quietTimer ??= setTimeout(() => { quiet = true; check(); }, QUIET_MS);
    };
    const readyContent = (): Element | boolean => {
      const main = document.querySelector('main');
      const firstContent = marker(main);
      if (firstContent) {
        if (firstContent.getAttribute('data-first-content') !== 'ready') return false;
        // The drawer starts translated beyond the right edge. Its mounted result owns
        // readiness even while it is still off screen and the page behind it is ready.
        // The whole panel must have arrived: reads that start mid-slide redraw the page behind and stall the slide.
        const panel = firstContent.closest('[data-drawer-panel]')?.getBoundingClientRect();
        if (panel) {
          const rect = firstContent.getBoundingClientRect();
          const inView = rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0
            && rect.left < window.innerWidth && rect.top < window.innerHeight
            // A pinch zoom narrows innerWidth but not the page, and the ceiling ends this wait in any case.
            && (expired || (panel.right <= Math.max(window.innerWidth, document.documentElement.clientWidth) + 1
              && panel.bottom <= Math.max(window.innerHeight, document.documentElement.clientHeight) + 1));
          if (!inView) {
            document.addEventListener('scroll', check, { capture: true, passive: true });
            window.addEventListener('resize', check);
          }
          return inView && firstContent;
        }
        return firstContent;
      }
      // A route fallback has no screen to settle yet. A mounted empty or error screen may never have a heading.
      if (!main || main.querySelector('[data-loading-feedback="route"]')) return false;
      if (quiet) return true;
      if (!main.querySelector('h1:not(.sr-only)')) return false;
      const statuses = main?.querySelectorAll('[role="status"]') ?? [];
      return !queryClient.isFetching() && !main.querySelector('[aria-busy="true"], .animate-pulse, [data-slot="skeleton"], [data-testid*="loading"], [data-testid*="skeleton"]') && !Array.from(statuses).some((status) => /loading|memuat/i.test(status.textContent ?? ''));
    };
    // Seeding a screen notifies the cache once per query and can also change the DOM.
    // Read visibility once at the next frame, using the latest marker and fetch state.
    // A marked result may arrive while the screen is still busy. Let that
    // same result paint before releasing background work. Unmarked screens
    // already wait for the whole screen to settle.
    let candidate: Element | false = false;
    const check = () => {
      watchQuiet();
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        const current = readyContent();
        if (current === true || (current && current === candidate)) {
          stop();
          setReady(true);
          return;
        }
        candidate = current;
        if (current) check();
      });
    };
    const ceiling = setTimeout(() => {
      expired = true;
      check();
    }, MAX_WAIT_MS);
    const onVisibilityTransition = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('main, [role="dialog"]')) check();
    };
    const unsubscribe = queryClient.getQueryCache().subscribe(check);
    const observer = new MutationObserver(check);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    document.addEventListener('transitionend', onVisibilityTransition, true);
    document.addEventListener('transitioncancel', onVisibilityTransition, true);
    function stop() {
      unsubscribe();
      observer.disconnect();
      document.removeEventListener('scroll', check, true);
      window.removeEventListener('resize', check);
      document.removeEventListener('transitionend', onVisibilityTransition, true);
      document.removeEventListener('transitioncancel', onVisibilityTransition, true);
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(ceiling);
      clearTimeout(quietTimer);
    }
    check();
    return stop;
  }, [queryClient, ready]);
  return <AfterFirstDataContext.Provider value={ready}>{children}</AfterFirstDataContext.Provider>;
};

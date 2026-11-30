import { useCallback, useEffect, useState } from 'react';

/** The nearest ancestor that scrolls: the app scrolls inside its main area, so the window is the wrong root (a margin only reaches past the root's own edge). */
function scrollParent(el: Element): Element | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/**
 * #3180: a section's reads start when it is within `margin` below the visible edge, not on mount.
 * Returns a ref for the section's wrapper and whether it has come near. Once near it stays near
 * (the reads already started are never un-started by scrolling back). Where the browser cannot
 * observe, it is near at once: nothing is ever held back for good.
 */
export function useNearViewport(margin = '200px'): [(el: Element | null) => void, boolean] {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  const [el, setEl] = useState<Element | null>(null);
  useEffect(() => {
    if (near || !el) return;
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setNear(true); }, { root: scrollParent(el), rootMargin: `0px 0px ${margin} 0px` });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, near, margin]);
  return [useCallback((node: Element | null) => setEl(node), []), near];
}

/**
 * #3180: runs `run` once the browser is idle (a short timeout caps the wait), returning a cancel. Used to start the sections
 * below the first screen once the first screen has settled, so the page settles without a scroll.
 */
export function whenBrowserIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(run, { timeout: 1500 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(run, 200);
  return () => clearTimeout(id);
}

/**
 * #3021: a section below the first screen starts its reads when it comes near, or once the browser is idle after it
 * mounted (the first screen has drawn), whichever is first: off the first screen's path, yet ready when the reader arrives.
 */
export function useNearOrIdle(margin = '200px'): [(el: Element | null) => void, boolean] {
  const [ref, near] = useNearViewport(margin);
  const [idle, setIdle] = useState(false);
  useEffect(() => (near || idle ? undefined : whenBrowserIdle(() => setIdle(true))), [near, idle]);
  return [ref, near || idle];
}

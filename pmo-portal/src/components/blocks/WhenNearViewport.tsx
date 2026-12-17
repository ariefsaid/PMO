import React, { useEffect, useRef, useState } from 'react';

export interface WhenNearViewportProps {
  children: React.ReactNode;
  /** Open immediately for a direct link into this section. */
  force?: boolean;
  /** Height reserved while waiting, so the block's arrival does not shift the page (default 240px). */
  minHeight?: number;
  /** Distance from the viewport at which children mount (IntersectionObserver rootMargin). */
  rootMargin?: string;
}

/**
 * Mounts children the first time their slot nears the viewport (IntersectionObserver with a 300px
 * approach margin — just before the block scrolls into view), so a below-the-fold block reads its
 * data only when a user could actually see it (AC-PERF-003, plan Step 1c). Once seen, children stay
 * mounted forever — scrolling away never unmounts them.
 *
 * ⚑ When IntersectionObserver is absent (older browsers, jsdom/unit tests), children render
 * IMMEDIATELY: the deferral must never hide content where it cannot be measured. This is why every
 * existing unit suite that renders below-the-fold blocks is unchanged.
 */
export function WhenNearViewport({ children, force = false, minHeight = 240, rootMargin = '300px' }: WhenNearViewportProps) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  // Initial state reads the global: no observer → nothing to wait for → children now.
  const [seen, setSeen] = useState(() => force || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen) return undefined;
    if (force) { setSeen(true); return undefined; }
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const el = slotRef.current;
    if (!el) return undefined;
    // AppShell scrolls inside `.main-scroll` (`overflow-y: auto`), not the document viewport.
    // With `root: null`, ancestor overflow clipping on `.main-scroll` clips the target before
    // `rootMargin` is applied, so a block even 1px below `.main-scroll`'s fold never intersects
    // until manually scrolled. Observing against `.main-scroll` lets `rootMargin` pre-mount
    // blocks approaching the fold as intended.
    const root = el.closest('.main-scroll') ?? null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { root, rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [seen, force, rootMargin]);
  return (
    <div
      ref={slotRef}
      data-near-viewport={seen || force ? 'seen' : 'waiting'}
      // The reserved height applies while waiting and while a child still loads its code (it marks itself
      // with data-section-loading). After that the children size the slot.
      className="has-[>[data-section-loading]]:min-h-[var(--near-reserve)]"
      style={seen || force ? { ['--near-reserve' as string]: `${minHeight}px` } : { minHeight }}
    >
      {seen || force ? children : null}
    </div>
  );
}

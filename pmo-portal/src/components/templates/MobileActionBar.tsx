import React, { useLayoutEffect, useRef } from 'react';
import { cn } from '@/src/lib/ui/cn';

const activeBarHeights = new Map<HTMLElement, number>();

function publishMaxHeight(): void {
  const height = Math.max(0, ...activeBarHeights.values());
  if (height > 0) document.documentElement.style.setProperty('--mobile-action-bar-height', `${height}px`);
  else document.documentElement.style.removeProperty('--mobile-action-bar-height');
}

/**
 * Publisher wrapper for a fixed, bottom-anchored mobile primary-action bar.
 * Its rendered height (including padding such as the device safe-area inset) is
 * shared with the toast host. Visibility and docking are determined by actual layout, so CSS
 * breakpoints and conditional rendering remain the source of truth.
 *
 * Concurrent bars publish their maximum occupied height; every publisher is
 * removed on unmount and a hidden (`display: none`) bar publishes zero.
 */
export const MobileActionBar: React.FC<React.HTMLAttributes<HTMLDivElement> & {
  /** Dock below medium screens and flow with the form on larger screens. */
  dock?: 'medium';
}> = ({
  dock,
  children,
  className,
  ...props
}) => {
  const barRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;

    const update = () => {
      // Only a bar docked to the viewport occupies the bottom inset; one that flows with the page at a wider width does not.
      activeBarHeights.set(bar, getComputedStyle(bar).position === 'fixed' ? bar.getBoundingClientRect().height : 0);
      publishMaxHeight();
    };

    update();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(update);
      observer.observe(bar);
      return () => {
        observer.disconnect();
        activeBarHeights.delete(bar);
        publishMaxHeight();
      };
    }

    // Without ResizeObserver, window resize is a best-effort approximation of element resizing.
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('resize', update);
      activeBarHeights.delete(bar);
      publishMaxHeight();
    };
  }, []);

  return (
    <div
      {...props}
      ref={barRef}
      data-mobile-action-bar=""
      className={cn(
        dock === 'medium' && 'fixed inset-x-0 bottom-[var(--phone-nav-height)] z-20 border-t border-border bg-card p-3 md:static md:border-0 md:bg-transparent md:p-0',
        className,
      )}
    >
      {children}
    </div>
  );
};

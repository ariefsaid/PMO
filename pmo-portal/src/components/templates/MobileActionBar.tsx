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
  /** Choose the breakpoint and presentation of the shared dock. */
  dock?: 'medium' | 'small' | 'phone' | 'form' | 'card';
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
      // The form bar is fixed to the window foot but spans only the content area: it stays clear of the sidebar and the assistant panel.
      if (dock === 'form') {
        const main = bar.closest('main');
        if (main) {
          const { left } = main.getBoundingClientRect();
          bar.style.setProperty('--form-bar-left', `${left}px`);
          bar.style.setProperty('--form-bar-right', `${Math.max(0, window.innerWidth - left - main.clientWidth)}px`);
        }
      }
    };

    update();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(update);
      observer.observe(bar);
      const main = dock === 'form' ? bar.closest('main') : null;
      if (main) observer.observe(main);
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
  }, [dock]);

  return (
    <div
      {...props}
      ref={barRef}
      data-mobile-action-bar=""
      className={cn(
        dock && dock !== 'card' && 'fixed inset-x-0 bottom-[var(--phone-nav-height)] border-t border-border bg-card p-3',
        // The foot of a form card: it follows the form and sticks to the screen foot (above the phone navigation) while the card is taller than the screen.
        dock === 'card' && 'sticky bottom-[var(--phone-nav-height)] z-20 rounded-b-card border-t border-border bg-card p-3 sm:bottom-0',
        dock === 'medium' && 'z-20 md:static md:border-0 md:bg-transparent md:p-0',
        dock === 'small' && 'z-20 sm:static sm:z-auto sm:border-0 sm:bg-transparent sm:p-0',
        // The form bar stays fixed to the window foot at every width, so a short form shows it in the first screen. From sm it spans the content area only.
        dock === 'form' && 'z-20 sm:bottom-0 sm:left-[var(--form-bar-left,0px)] sm:right-[var(--form-bar-right,0px)] sm:border-t sm:p-3',
        dock === 'phone' && 'z-40 shadow-sm sm:hidden',
        className,
      )}
    >
      {children}
    </div>
  );
};

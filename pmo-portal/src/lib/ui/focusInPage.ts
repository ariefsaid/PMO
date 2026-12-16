import type React from 'react';

/**
 * Follows an in-page "#id" link by moving focus to that element and scrolling it into view, so the route stays put
 * and a keyboard or screen reader user lands where the link points. Without the target it leaves the browser's own
 * hash jump alone. The target needs tabIndex={-1}.
 */
export function focusInPage(event: React.MouseEvent<HTMLAnchorElement>, href: string) {
  const target = document.getElementById(href.slice(1));
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView?.({ block: 'start' });
  target.focus({ preventScroll: true });
}

import { startTransition, useEffect, useState } from 'react';
import { afterPaintIdle } from '@/src/lib/afterPaintIdle';
import { listScrollRestorePending } from '@/src/lib/listReturnContext';
import { rowReturnPending } from '@/src/lib/rowReturnPlace';

/**
 * Whether a heavy part, such as a table, may be drawn now (#3512). False until the screen has once been drawn with `ready`
 * true, so what a person acts on (a button, a form, a drawer) shows first. React then draws the part in the background and
 * stops for a click. `last` also waits until the browser has nothing else to do, but not longer than half a second, so a
 * table lower on the page does not hold up the one above it. Once true it stays true. Going back to a remembered place draws the part at once: it gives the page its height.
 */
export function useAfterDraw(ready = true, last = false): boolean {
  const [drawn, setDrawn] = useState(() => ready && (listScrollRestorePending() || rowReturnPending()));
  useEffect(() => {
    if (!ready || drawn) return undefined;
    const draw = () => startTransition(() => setDrawn(true));
    // A browser with no idle time to report draws it right after the first draw.
    if (last && typeof requestIdleCallback === 'function') return afterPaintIdle(draw, 500);
    draw();
    return undefined;
  }, [ready, drawn, last]);
  return drawn;
}

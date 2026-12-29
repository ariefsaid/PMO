import React, { useEffect, useState } from 'react';
import { loadingCopy } from '../src/lib/i18n/loading';
import { useOfflineFrame } from '../src/auth/offlineFrame';

/**
 * In-layout loading fallback shown while a lazy route chunk is fetching.
 * Rendered inside the app shell (after Sidebar/Header) so layout doesn't jump.
 * role="status" makes it accessible per WCAG AA (live region for screen readers).
 *
 * Colour comes from DESIGN.md tokens only: the label is `muted-foreground` (10.96:1 on the
 * canvas, 12.01:1 on a card) — it was Tailwind `gray-500`, which measured 4.41:1 on the
 * canvas and failed AA. The spinner is `primary` (4.74:1 on the canvas, a graphical mark).
 */
export const LoadingFallback: React.FC = () => {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, []);
  const noConnection = useOfflineFrame();
  const copy = loadingCopy();
  return (
  <div
    role="status"
    aria-label={copy.page}
    data-loading-feedback="route"
    className="flex items-center justify-center h-full w-full min-h-[200px]"
  >
    <div className="flex flex-col items-center gap-3 text-muted-foreground">
      <svg
        className="motion-safe:animate-spin h-8 w-8 text-primary"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <circle
          className="opacity-25"
          cx="12"
          cy="12"
          r="10"
          stroke="currentColor"
          strokeWidth="4"
        />
        <path
          className="opacity-75"
          fill="currentColor"
          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
        />
      </svg>
      <span className="text-sm font-medium">{noConnection ? copy.waitingConnection : slow ? copy.slow : copy.loading}</span>
    </div>
  </div>
  );
};

export default LoadingFallback;

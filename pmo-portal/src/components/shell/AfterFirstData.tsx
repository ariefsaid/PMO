import React, { useContext, useEffect, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';

import { AfterFirstDataContext } from './afterFirstDataContext';

/**
 * Holds secondary reads until the opening screen has content and its queries settle, or the browser is idle after a slow start.
 */
export const AfterFirstData: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useContext(QueryClientContext);
  const [ready, setReady] = useState(!queryClient);
  useEffect(() => {
    if (!queryClient || ready) return;
    let frame = 0;
    let idle: number | undefined;
    const open = () => { unsubscribe(); observer.disconnect(); cancelAnimationFrame(frame); clearTimeout(slowStart); if (idle !== undefined) cancelIdleCallback(idle); setReady(true); };
    const contentReady = () => {
      const main = document.querySelector('main');
      const statuses = main?.querySelectorAll('[role="status"]') ?? [];
      return !queryClient.isFetching() && !!main?.querySelector('h1:not(.sr-only)') && !main.querySelector('[aria-busy="true"], .animate-pulse, [data-testid*="loading"], [data-testid*="skeleton"]') && !Array.from(statuses).some((status) => /loading|memuat/i.test(status.textContent ?? ''));
    };
    const check = () => {
      if (!contentReady()) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (contentReady()) open();
      });
    };
    const unsubscribe = queryClient.getQueryCache().subscribe(() => check());
    const observer = new MutationObserver(check);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const slowStart = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(open);
    }, 4000);
    check();
    return () => { unsubscribe(); observer.disconnect(); cancelAnimationFrame(frame); clearTimeout(slowStart); if (idle !== undefined) cancelIdleCallback(idle); };
  }, [queryClient, ready]);
  return <AfterFirstDataContext.Provider value={ready}>{children}</AfterFirstDataContext.Provider>;
};

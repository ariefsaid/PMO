import React, { useContext, useEffect, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';

import { AfterFirstDataContext } from './afterFirstDataContext';

/**
 * Holds secondary reads until the opening screen's marked first content is ready, or an unmarked screen settles.
 */
export const AfterFirstData: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useContext(QueryClientContext);
  const [ready, setReady] = useState(!queryClient);
  useEffect(() => {
    if (!queryClient || ready) return;
    let frame = 0;
    const open = () => { unsubscribe(); observer.disconnect(); cancelAnimationFrame(frame); setReady(true); };
    const contentReady = () => {
      const main = document.querySelector('main');
      const firstContent = main?.querySelector('[data-first-content]');
      if (firstContent) return firstContent.getAttribute('data-first-content') === 'ready';
      const statuses = main?.querySelectorAll('[role="status"]') ?? [];
      return !queryClient.isFetching() && !!main?.querySelector('h1:not(.sr-only)') && !main.querySelector('[aria-busy="true"], .animate-pulse, [data-slot="skeleton"], [data-testid*="loading"], [data-testid*="skeleton"]') && !Array.from(statuses).some((status) => /loading|memuat/i.test(status.textContent ?? ''));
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
    check();
    return () => { unsubscribe(); observer.disconnect(); cancelAnimationFrame(frame); };
  }, [queryClient, ready]);
  return <AfterFirstDataContext.Provider value={ready}>{children}</AfterFirstDataContext.Provider>;
};

import { type ReactNode, useEffect } from 'react';
import { preloadNamespaces } from './index';

/** Request this route's catalogues without holding its page or data reads behind them. */
export function RouteCatalogues({ children, namespaces }: { children: ReactNode; namespaces: readonly string[] }) {
  const key = [...new Set(namespaces)].filter(Boolean).join('\u0000');
  useEffect(() => {
    if (!key) return;
    void Promise.resolve(preloadNamespaces(key.split('\u0000'))).catch(() => undefined);
  }, [key]);
  return children;
}

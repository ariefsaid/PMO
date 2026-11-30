import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** A downloaded page may render only once its first-paint catalogues can answer translation calls. */
export function RouteCatalogues({ children, namespaces }: { children: ReactNode; namespaces: readonly string[] }) {
  useTranslation([...namespaces], { useSuspense: true });
  return children;
}

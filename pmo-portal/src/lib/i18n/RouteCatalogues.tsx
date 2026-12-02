import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** react-i18next spreads the list into a hook dependency array, whose length must not change between renders. */
const SLOTS = 2;

/** A downloaded page may render only once its first-paint catalogues can answer translation calls. */
export function RouteCatalogues({ children, namespaces }: { children: ReactNode; namespaces: readonly string[] }) {
  // Pad with the first name (a repeat is a no-op) so signing in, which adds a catalogue, keeps the length fixed.
  useTranslation(Array.from({ length: Math.max(SLOTS, namespaces.length) }, (_, i) => namespaces[i] ?? namespaces[0]), { useSuspense: true });
  return children;
}

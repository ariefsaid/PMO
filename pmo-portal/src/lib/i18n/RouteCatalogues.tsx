import { type ReactNode, useEffect, useState } from 'react';
import { i18next } from './index';

/**
 * The languages a catalogue must answer in before the page may paint: the active resolution chain
 * (the language plus any enabled fallback), never a language the instance has not asked for.
 */
function gateLanguages(): string[] {
  if (i18next.languages?.length) return [...i18next.languages];
  const current = i18next.resolvedLanguage ?? i18next.language;
  return current ? [current] : [];
}

/**
 * A namespace is settled once it can answer translation calls:
 *  - its bundle is in the store;
 *  - its read failed (-1) or landed empty (0) — the English source string is the fallback, not a wait;
 *  - it finished (2);
 * while a read in flight (1) and a namespace nobody has requested yet both keep the page waiting.
 */
function isSettled(namespace: string): boolean {
  const languages = gateLanguages();
  if (languages.length === 0) return true;
  const connector = i18next.services.backendConnector;
  // No catalogue backend on the instance: no read can ever land, so waiting is a hang, not a gate.
  // i18next's own `hasLoadedNamespace` says the same (no backend ⇒ ready) and the page renders its
  // English source strings. Unit instances and a backend that failed to register both land here.
  if (!connector?.backend) return true;
  const state = (connector.state ?? {}) as Record<string, number | undefined>;
  return languages.every((language) => {
    if (i18next.hasResourceBundle(language, namespace)) return true;
    const load = state[`${language}|${namespace}`];
    return load !== undefined && load !== 1;
  });
}

/**
 * Load ONLY the namespaces the fence names and resolve when those settle. The backend connector
 * de-duplicates against the boot wave already in flight; its 8 s per-read limit means a catalogue
 * that never answers still lets the page paint (English, FR-L10N-041) rather than holding it.
 */
function loadOnly(namespaces: readonly string[]): Promise<void> {
  return new Promise<void>((resolve) => {
    // Before the provider's first init there is no language or connector yet: hold the page until
    // the instance exists, then let the retry render gate on its own namespaces.
    if (!i18next.isInitialized) {
      const onInitialized = () => {
        i18next.off('initialized', onInitialized);
        resolve();
      };
      i18next.on('initialized', onInitialized);
      return;
    }
    i18next.services.backendConnector.load(gateLanguages(), [...namespaces], () => resolve());
  });
}

/**
 * A downloaded page may render only once its first-paint catalogues can answer translation calls.
 *
 * ⚑ #3392: it waits for the catalogues IT names, never for i18next's whole `options.ns` wave.
 * react-i18next's suspense path calls `i18next.loadNamespaces`, which waits for every namespace in
 * `options.ns` (the 15 speculative shell catalogues included), so holding one catalogue the page
 * never uses delayed its first data read by the 8 s read limit. Both fences (`AppRoutes`, `RoutedApp`)
 * go through here, so this is the one gate.
 */
export function RouteCatalogues({ children, namespaces }: { children: ReactNode; namespaces: readonly string[] }) {
  // A language switch starts new reads in the new language; re-check then so a page never paints
  // ahead of its own catalogue in the language now selected.
  const [, rerender] = useState(0);
  useEffect(() => {
    const onLanguageChanged = () => rerender((n) => n + 1);
    i18next.on('languageChanged', onLanguageChanged);
    return () => { i18next.off('languageChanged', onLanguageChanged); };
  }, []);

  // Before the provider's init there is no language to answer in yet — not knowing the language is
  // not permission to paint ahead of it, so the page waits for init and re-checks on the retry.
  const pending = i18next.isInitialized
    ? [...new Set(namespaces)].filter((namespace) => namespace && !isSettled(namespace))
    : [...new Set(namespaces)].filter(Boolean);
  if (pending.length > 0) throw loadOnly(pending);
  return children;
}

import { FALLBACK_LOCALE } from '@/src/lib/locale/resolveLocale';

export const CATALOGUE_LOCALE_KEY = 'pmo:catalogue-locale';

/** Only English and Indonesian catalogue files are shipped; other languages fall back to English. */
function catalogueLanguage(locale: string | null | undefined): string | undefined {
  if (!locale || !/^[a-z]{2,3}(?:-[a-z0-9]+)*$/i.test(locale)) return undefined;
  return locale.split('-')[0].toLowerCase() === 'id' ? 'id' : FALLBACK_LOCALE;
}

/** A network hint only; the profile and organisation still decide the displayed language. */
export function initialCatalogueLanguage(): string {
  let stored: string | null = null;
  try { stored = localStorage.getItem(CATALOGUE_LOCALE_KEY); } catch { /* Storage can be disabled. */ }
  const browserLanguage = typeof navigator === 'undefined' ? undefined : (navigator.languages?.[0] ?? navigator.language);
  return catalogueLanguage(stored) ?? catalogueLanguage(browserLanguage) ?? FALLBACK_LOCALE;
}

/** Remember the resolved signed-in language for the next document, where storage is available. */
export function rememberCatalogueLanguage(locale: string): void {
  try { localStorage.setItem(CATALOGUE_LOCALE_KEY, locale); } catch { /* Storage can be disabled. */ }
}

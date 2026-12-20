import { getActiveLocale } from '../../locale/activeLocale';
import en from './en.json';
import id from './id.json';

// A Suspense fallback must be able to render before the first catalogue arrives.
// A caller that renders inside i18next passes its language, so the copy follows the page language.
export function loadingCopy(language?: string) {
  // Either source naming Bahasa wins: the two agree in the app, and a missing one never forces English.
  const bahasa = language?.toLowerCase().startsWith('id') || getActiveLocale().locale === 'id';
  return bahasa ? id : en;
}

/** Fill `{{name}}` slots in one loading-copy line. The section name is the only thing that varies. */
export function fillCopy(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values[key] ?? ''));
}

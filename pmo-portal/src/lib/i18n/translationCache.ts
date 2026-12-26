import type { i18n as I18nInstance } from 'i18next';
import { getOrgTerms } from './orgTerms';

/** ponytail: emptied when full, not least-recently-used; a page uses a few hundred texts. */
const LIMIT = 5_000;

/** Every option as text, or undefined when one holds an object or a function whose content a key cannot carry. */
function keyOf(key: unknown, options: unknown): string | undefined {
  if (typeof key !== 'string' || typeof options !== 'object' || options === null) return undefined;
  let text = key;
  for (const name in options) {
    const value = (options as Record<string, unknown>)[name];
    if (value === undefined) continue;
    const list = Array.isArray(value) && value.every((item) => typeof item === 'string');
    if (typeof value === 'object' && value !== null && !list) return undefined;
    if (typeof value === 'function') return undefined;
    text += `\u0000${name}\u0001${typeof value}\u0001${list ? (value as string[]).join('\u0002') : String(value)}`;
  }
  return text;
}

/**
 * The same text is worked out once (#3757). A list asks for the same few words in every row, and i18next resolves each
 * request again in full: that was a tenth to a seventh of the browser's work on a page. The answers are dropped when the
 * language, the English fallback, the organisation's terms or a catalogue changes.
 */
export function cacheTranslations(instance: I18nInstance): void {
  const { translator, store } = instance as unknown as {
    translator: { translate: (...args: unknown[]) => unknown };
    store: { on: (event: string, run: () => void) => void };
  };
  const original = translator.translate;
  const answers = new Map<string, string>();
  const clear = () => answers.clear();
  store.on('added', clear);
  store.on('removed', clear);
  let language: unknown;
  let fallback: unknown;
  let terms: unknown;
  translator.translate = function (...args) {
    const cacheKey = instance.isInitialized && args.length === 2 ? keyOf(args[0], args[1]) : undefined;
    if (cacheKey === undefined) return original.apply(this, args);
    if (language !== instance.language || fallback !== instance.options.fallbackLng || terms !== getOrgTerms()) {
      language = instance.language;
      fallback = instance.options.fallbackLng;
      terms = getOrgTerms();
      clear();
    }
    const known = answers.get(cacheKey);
    if (known !== undefined) return known;
    const answer = original.apply(this, args);
    if (typeof answer === 'string') {
      if (answers.size >= LIMIT) clear();
      answers.set(cacheKey, answer);
    }
    return answer;
  };
}

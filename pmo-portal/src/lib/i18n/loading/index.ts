import { getActiveLocale } from '../../locale/activeLocale';
import en from './en.json';
import id from './id.json';

// A Suspense fallback must be able to render before the first catalogue arrives.
export function loadingCopy() {
  return getActiveLocale().locale === 'id' ? id : en;
}

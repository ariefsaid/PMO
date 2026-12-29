import { formatCurrency } from '@/src/lib/format';
import en from './locales/en.json';
import id from './locales/id.json';
import type { GalleryLanguage, GalleryText, Sample } from './galleryTypes';

/** The gallery keeps its wording here, not in public/locales: a production build copies that folder, and #2494 keeps the gallery out of it. */
export const GALLERY_TEXT: Record<GalleryLanguage, GalleryText> = { en, id };

export const LONG_AMOUNT = 9_876_543_210_123;

/** Call this after the page's number format is set, so the amount follows the language switch. */
export function sampleFor(language: GalleryLanguage): Sample {
  const text = GALLERY_TEXT[language];
  return { w: text.words, long: text.longText, amount: LONG_AMOUNT, money: formatCurrency(LONG_AMOUNT, 'IDR'), noop: () => undefined };
}

import { describe, expect, it } from 'vitest';
import en from '@/public/locales/en/siteReport.json';
import id from '@/public/locales/id/siteReport.json';

/** #3861: the daily report names each of its quantity and amount columns differently, in both languages. */
describe('daily report column names', () => {
  it.each([['en', en], ['id', id]])('are all different in %s', (_locale, words) => {
    const names = [words.progress.quantity, words.progress.amount, words.consumables.quantity];
    expect(new Set(names).size).toBe(names.length);
  });
});

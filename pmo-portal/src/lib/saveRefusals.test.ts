import { describe, expect, it } from 'vitest';
import en from '@/public/locales/en/refusals.json';
import id from '@/public/locales/id/refusals.json';
import { NOT_SAVED_CODE, NOT_SAVED_MESSAGE, assertSaved } from '@/src/lib/appError';
import { parseRefusal } from '@/src/lib/refusals';

// #3799/#3797: the sentences a person reads when a save changed nothing, or the record changed after it was opened.
describe('save refusal sentences', () => {
  it.each(['SAV_NOT_SAVED', 'SAV_CHANGED', 'SAV_CHANGED_detail', 'SAV_RELOAD'])('%s reads in English and Indonesian', (key) => {
    expect((en as Record<string, string>)[key]).toMatch(/\S/);
    expect((id as Record<string, string>)[key]).toMatch(/\S/);
    expect((id as Record<string, string>)[key]).not.toBe((en as Record<string, string>)[key]);
  });
  it('assertSaved refuses no rows with the catalogue code, and passes one row', () => {
    expect(() => assertSaved([])).toThrowError(expect.objectContaining({ code: NOT_SAVED_CODE, message: NOT_SAVED_MESSAGE }));
    expect(() => assertSaved(null)).toThrow();
    expect(() => assertSaved([{ id: '1' }])).not.toThrow();
    expect(parseRefusal({ message: NOT_SAVED_MESSAGE })?.code).toBe('SAV_NOT_SAVED');
  });
});

import i18next from 'i18next';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { AppError } from '@/src/lib/appError';

describe('the classifier shows the save sentences in the active language', () => {
  const lines = (code: string) => classifyMutationError(new AppError(`${code}: x`, 'SAV02'), undefined, { suppressCapture: true });
  it('reads English, then Indonesian, from the refusals catalogue', async () => {
    i18next.addResourceBundle('en', 'refusals', en as Record<string, string>, true, true);
    i18next.addResourceBundle('id', 'refusals', id as Record<string, string>, true, true);
    await i18next.changeLanguage('en');
    expect(lines('SAV_CHANGED').headline).toBe((en as Record<string, string>).SAV_CHANGED);
    await i18next.changeLanguage('id');
    expect(lines('SAV_CHANGED').headline).toBe((id as Record<string, string>).SAV_CHANGED);
    expect(lines('SAV_CHANGED').detail).toBe((id as Record<string, string>).SAV_CHANGED_detail);
    expect(lines('SAV_NOT_SAVED').headline).toBe((id as Record<string, string>).SAV_NOT_SAVED);
    await i18next.changeLanguage('en');
  });
});

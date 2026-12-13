// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_LOCALE_KEY, initialCatalogueLanguage, rememberCatalogueLanguage } from './bootstrapLocale';

beforeEach(() => { localStorage.removeItem(CATALOGUE_LOCALE_KEY); });
afterEach(() => { localStorage.removeItem(CATALOGUE_LOCALE_KEY); vi.restoreAllMocks(); });

describe('the early catalogue language hint', () => {
  it('uses the last resolved language before the browser preference', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
    rememberCatalogueLanguage('id-ID');
    expect(initialCatalogueLanguage()).toBe('id');
  });

  it('uses the browser language when no session language was saved', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['id-ID']);
    expect(initialCatalogueLanguage()).toBe('id');
  });

  it('uses the browser when storage is unavailable and falls back for unsupported languages', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-FR']);
    expect(initialCatalogueLanguage()).toBe('en');
    expect(() => rememberCatalogueLanguage('id')).not.toThrow();
  });
});

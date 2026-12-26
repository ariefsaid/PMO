import { afterEach, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { orgTermsPlugin } from './index';
import { setOrgTerms } from './orgTerms';

afterEach(() => setOrgTerms({}));

async function start() {
  const instance = i18next.createInstance();
  await instance.use(orgTermsPlugin).init({
    lng: 'en', fallbackLng: 'en', ns: ['common', 'late'], defaultNS: 'common', interpolation: { escapeValue: false },
    resources: { en: { common: { open: 'Open work order', n: '{{count}} rows', who: 'By {{name}}' } }, id: { common: { open: 'Buka perintah kerja' } } },
  });
  const extend = vi.spyOn((instance as unknown as { translator: { extendTranslation: () => unknown } }).translator, 'extendTranslation');
  return { instance, extend };
}

describe('one text is worked out once', () => {
  it('(P) the second request for the same text does no work', async () => {
    const { instance, extend } = await start();
    const t = instance.getFixedT(null, 'common');
    expect([t('open', 'Open'), t('open', 'Open')]).toEqual(['Open work order', 'Open work order']);
    expect(extend).toHaveBeenCalledTimes(1);
  });
  it('(P) values are part of the request', async () => {
    const { instance } = await start();
    const t = instance.getFixedT(null, 'common');
    expect([t('n', { count: 1 }), t('n', { count: 2 }), t('who', { name: 'Ani' }), t('who', { name: 'Budi' })]).toEqual(['1 rows', '2 rows', 'By Ani', 'By Budi']);
  });
  it('(P) a new language, new organisation terms and a catalogue that arrives each give the new text', async () => {
    const { instance } = await start();
    const t = instance.getFixedT(null, ['common', 'late']);
    expect([t('open', 'Open'), t('late:title', 'Default title')]).toEqual(['Open work order', 'Default title']);
    setOrgTerms({ en: { workOrder: { singular: 'job', plural: 'jobs' } } });
    expect(t('open', 'Open')).toBe('Open job');
    instance.addResourceBundle('en', 'late', { title: 'Real title' });
    expect(t('late:title', 'Default title')).toBe('Real title');
    await instance.changeLanguage('id');
    expect(t('open', 'Open')).toBe('Buka perintah kerja');
  });
  it('(P) the direct call with a default and values keeps the values', async () => {
    const { instance } = await start();
    expect(instance.t('missing', 'By {{name}}', { name: 'Ani' })).toBe('By Ani');
    expect(i18next.t('missing', 'By {{name}}', { name: 'Ani' })).toBe('By Ani');
  });
});

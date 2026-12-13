import { describe, expect, it } from 'vitest';
import { inlineEnglishFallbacks } from './inlineEnglishFallback';

const catalogues = {
  common: { cancel: 'Cancel', items: 'Items', heading: 'General' },
  commonPages: { help: { title: 'Help and support' } },
  finance: { heading: 'Finance', items_one: '{{count}} item', items_other: '{{count}} items' },
};

describe('English source strings for unloaded catalogues', () => {
  it('embeds the English default beside each static translation call without an existing default', () => {
    const source = `function Page() {
      const { t } = useTranslation('finance');
      const { t: common } = useTranslation();
      return [t('heading'), t('items', { count: 2 }), common('cancel'), common('help.title'), t('heading', 'Existing'), t(dynamic)];
    }`;
    const out = inlineEnglishFallbacks(source, '/app/Page.tsx', catalogues)!;
    expect(out).toContain(`t('heading', "Finance")`);
    expect(out).toContain(`t('items', { count: 2 , defaultValue_one: "{{count}} item", defaultValue_other: "{{count}} items"})`);
    expect(out).toContain(`common('cancel', "Cancel")`);
    expect(out).toContain(`common('help.title', "Help and support")`);
    expect(out).toContain(`t('heading', 'Existing')`);
    expect(out).toContain('t(dynamic)');
  });

  it('respects a static namespace override and leaves a dynamic override alone', () => {
    const source = `function Page() { const { t } = useTranslation('finance'); return [t('heading', { ns: 'common' }), t('heading', { ns: selected })]; }`;
    const out = inlineEnglishFallbacks(source, '/app/Page.tsx', catalogues)!;
    expect(out).toContain(`t('heading', { ns: 'common' , defaultValue: "General"})`);
    expect(out).toContain(`t('heading', { ns: selected })`);
  });

  it('keeps unrelated functions and calls with their own default unchanged', () => {
    const source = `function helper(t) { return t('heading'); }\nfunction Page() { const { t } = useTranslation('finance'); return t('heading', { defaultValue: 'Existing' }); }`;
    expect(inlineEnglishFallbacks(source, '/app/Page.tsx', catalogues)).toBeNull();
    const nested = `function Page() { const { t } = useTranslation('finance'); function helper(t) { return t('heading'); } return helper; }`;
    expect(inlineEnglishFallbacks(nested, '/app/Page.tsx', catalogues)).toBeNull();
    const shadowed = `function Page() { const { t } = useTranslation('finance'); { const t = format; t('heading'); } }`;
    expect(inlineEnglishFallbacks(shadowed, '/app/Page.tsx', catalogues)).toBeNull();
    const destructured = `function Page() { const { t } = useTranslation('finance'); function helper({ t }) { return t('heading'); } return helper; }`;
    expect(inlineEnglishFallbacks(destructured, '/app/Page.tsx', catalogues)).toBeNull();
  });
});

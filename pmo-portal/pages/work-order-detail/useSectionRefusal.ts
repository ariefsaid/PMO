import { useTranslation } from 'react-i18next';
import { useRefusalText } from '@/src/lib/refusals';
import { useTerms } from '@/src/lib/i18n/terms';

export interface SectionRefusal { headline: string; detail?: string }

/**
 * Plain words for a refused section write. A rule the database names (`WOS_*`) reads from the `refusals` catalogue;
 * this adds the two Postgres constraint cases (a reused code, a record still pointing at the section). `terms` are the
 * organisation's words for the entity, so no screen spells them. The code is the only unique value of a section, so a 23505
 * of a `section` save is always a reused code; the other section writes save a different table (#2984).
 */
export function useSectionRefusal(writes?: 'section'): (err: unknown) => SectionRefusal {
  const { t } = useTranslation('workOrderSections');
  const terms = useTerms();
  const refusal = useRefusalText();
  const vars = { section: terms.section.toLowerCase(), sections: terms.sections.toLowerCase() };
  return (err) => {
    const code = (err as { code?: unknown } | null)?.code;
    if (code === '23505' && writes === 'section') {
      return { headline: t('errors.duplicateCode', 'That code is already used on this work order'), detail: t('errors.duplicateCodeSub', 'Codes stay reserved, even for archived {{sections}}. Choose another.', vars) };
    }
    if (code === '23503') return { headline: t('errors.inUse', 'In use'), detail: t('errors.inUseSub', 'Records still point at this {{section}}. Archive it instead.', vars) };
    const r = refusal(err);
    return { headline: r.headline, detail: r.detail || undefined };
  };
}

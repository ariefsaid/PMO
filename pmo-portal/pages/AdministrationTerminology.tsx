import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import React, { useEffect, useState } from 'react';
import { usePermission } from '@/src/auth/usePermission';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { resetOrgTerm, saveOrgTerm, validateOverride } from '@/src/lib/db/orgTerminology';
import { ORG_TERMINOLOGY_KEY, useOrgTerminology } from '@/src/hooks/useOrgTerminology';
import AdministrationRoleNames from './AdministrationRoleNames';
import { shippedTerm, TERM_KEYS, TERM_LOCALES, type TermForms, type TermKey, type TermLocale } from '@/src/lib/i18n/orgTerms';

/**
 * Administration › Terminology (#2529). The Admin renames the fixed set of PMO terms, in English
 * and Bahasa Indonesia, singular and plural. Saving re-renders every screen through the i18next
 * terminology plugin. RLS is the write authority; write controls follow the Admin permission
 * (ADR-0016), and read-only viewers can inspect the settings.
 *
 * The "shipped" column is built from the registry, NOT from `t()`, so a rename never rewrites the
 * label that tells the Admin what is being renamed.
 */

const LOCALE_NAME: Record<TermLocale, string> = { en: 'English', id: 'Bahasa Indonesia' };

type Draft = { singular: string; plural: string };
const draftOf = (current?: TermForms): Draft => ({ singular: current?.singular ?? '', plural: current?.plural ?? '' });
const isDirty = (draft: Draft, current?: TermForms) => draft.singular !== (current?.singular ?? '') || draft.plural !== (current?.plural ?? '');

/** One term, both languages, ONE save: the card saves whichever languages were changed (a blanked language goes back to its
 *  default wording) and Reset returns both. */
const TermCard: React.FC<{ termKey: TermKey; current?: Partial<Record<TermLocale, TermForms>> }> = ({ termKey, current }) => {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const canEdit = usePermission()('edit', 'user');
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState<Record<TermLocale, Draft>>({ en: draftOf(current?.en), id: draftOf(current?.id) });
  useEffect(() => {
    setDrafts({ en: draftOf(current?.en), id: draftOf(current?.id) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset the drafts only when a saved wording changes
  }, [current?.en?.singular, current?.en?.plural, current?.id?.singular, current?.id?.plural]);
  const edit = (locale: TermLocale, field: keyof Draft, value: string) => setDrafts((d) => ({ ...d, [locale]: { ...d[locale], [field]: value } }));

  const refresh = () => qc.invalidateQueries({ queryKey: ORG_TERMINOLOGY_KEY });
  const save = useMutation({
    mutationFn: async () => {
      for (const locale of TERM_LOCALES) {
        const draft = drafts[locale];
        if (!isDirty(draft, current?.[locale])) continue;
        if (draft.singular.trim() === '') { if (current?.[locale]) await resetOrgTerm(termKey, locale); continue; }
        await saveOrgTerm({ key: termKey, locale, singular: draft.singular, plural: draft.plural || draft.singular });
      }
    },
    onSuccess: () => {
      toast(t('administration:terminology.saved', 'Terminology saved'), undefined, 'success');
    },
    onError: (e) => {
      setDrafts({ en: draftOf(current?.en), id: draftOf(current?.id) });
      toast(classifyMutationError(e).headline, undefined, 'error');
    },
    onSettled: refresh,
  });
  const reset = useMutation({
    mutationFn: async () => { for (const locale of TERM_LOCALES) if (current?.[locale]) await resetOrgTerm(termKey, locale); },
    onSuccess: () => {
      toast(t('administration:terminology.resetDone', 'Back to the default wording'), undefined, 'success');
    },
    onError: (e) => {
      setDrafts({ en: draftOf(current?.en), id: draftOf(current?.id) });
      toast(classifyMutationError(e).headline, undefined, 'error');
    },
    onSettled: refresh,
  });

  const busy = save.isPending || reset.isPending;
  const dirty = TERM_LOCALES.some((l) => isDirty(drafts[l], current?.[l]));
  const invalid = TERM_LOCALES.some((l) => drafts[l].singular.trim() !== '' && validateOverride({ key: termKey, locale: l, singular: drafts[l].singular, plural: drafts[l].plural || drafts[l].singular }) !== null);
  const hasOverride = TERM_LOCALES.some((l) => Boolean(current?.[l]));
  const pageSave = useSettingsSaveEntry(canEdit ? { dirty, invalid, busy, save: () => save.mutateAsync() } : null);
  const wide = false;
  const shippedEn = shippedTerm('en', termKey);
  const shippedId = shippedTerm('id', termKey);
  const title = i18n.resolvedLanguage?.startsWith('id') ? shippedId.singular : shippedEn.singular;
  return (
    <div role="listitem" data-testid={`term-card-${termKey}`}>
      <SettingRow
        label={title}
        help={hasOverride ? `${t('administration:terminology.default', 'Default')}: ${shippedEn.singular} / ${shippedEn.plural} · ${shippedId.singular} / ${shippedId.plural}` : undefined}
      >
        <div className="w-full min-w-0 space-y-3">
          {TERM_LOCALES.map((locale) => {
            const shipped = shippedTerm(locale, termKey);
            return (
              <div key={locale} className="min-w-0 space-y-2" data-testid={`term-row-${termKey}-${locale}`}>
                <p className="text-control font-medium">{LOCALE_NAME[locale]}</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <TextField label={t('administration:terminology.singular', 'Singular')} hideLabel={wide} disabled={!canEdit || busy} value={drafts[locale].singular}
                      placeholder={shipped.singular} maxLength={60} onChange={(v) => edit(locale, 'singular', v)} fullWidth />
                  </div>
                  <div className="min-w-0">
                    <TextField label={t('administration:terminology.plural', 'Plural')} hideLabel={wide} disabled={!canEdit || busy} value={drafts[locale].plural}
                      placeholder={shipped.plural} maxLength={60} onChange={(v) => edit(locale, 'plural', v)} fullWidth />
                  </div>
                </div>
              </div>
            );
          })}
          {canEdit ? (
            <div className="flex gap-2">
              {!pageSave && <Button variant={dirty ? 'primary' : 'outline'} disabled={!dirty || invalid || busy} onClick={() => save.mutate()}>
                {t('administration:terminology.save', 'Save')}
              </Button>}
              <Button variant="ghost" size="sm" disabled={!hasOverride || busy} onClick={() => reset.mutate()}>
                {t('administration:terminology.reset', 'Reset')}
              </Button>
            </div>
          ) : null}
        </div>
      </SettingRow>
    </div>
  );
};

type TerminologyView = 'terms' | 'roles';

const AdministrationTerminology: React.FC = () => {
  const { t } = useTranslation();
  const { data, isLoading, isError, refetch } = useOrgTerminology();
  const [view, setView] = useState<TerminologyView>('terms');
  return (
    <div data-testid="administration-panel-terminology" className="min-w-0 space-y-4">
      <ViewToggle<TerminologyView> semantics="toggle" ariaLabel={t('administration:terminology.viewLabel', 'What to rename')} value={view} onChange={setView}
        options={[
          { value: 'terms', label: t('administration:terminology.viewTerms', 'Terms') },
          { value: 'roles', label: t('administration:terminology.viewRoles', 'Role names') },
        ]} />
      {view === 'roles' ? <AdministrationRoleNames /> : (
        <>
          <SettingsSection
            title={t('administration:terminology.viewTerms', 'Terms')}
            description={t('administration:terminology.intro', 'Rename these terms to match how your organisation talks. The new wording replaces the default everywhere it is shown, in each language, and is used exactly as you type it.')}
            notice={<>
              {isLoading ? <ListState variant="loading" /> : null}
              {isError ? <ListState variant="error" onRetry={() => void refetch()} /> : null}
            </>}
          >
            {!isLoading && !isError ? (
              <div role="list" aria-label={t('administration:terminology.viewTerms', 'Terms')} className="divide-y divide-border">
                {TERM_KEYS.map((key) => (
                  <TermCard key={key} termKey={key} current={{ en: data?.en?.[key], id: data?.id?.[key] }} />
                ))}
              </div>
            ) : null}
          </SettingsSection>
        </>
      )}
    </div>
  );
};

export default AdministrationTerminology;

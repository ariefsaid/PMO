import { safeTrack } from '@/src/lib/analytics';
import { createJobAttempt } from '@/src/lib/analytics/jobs';
import { SettingsSaveContext, useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import React, { useContext, useEffect, useRef, useState } from 'react';
import { usePermission } from '@/src/auth/usePermission';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { AdminReadOnlyScope } from '@/src/components/admin/AdminReadOnlyScope';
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
const LOCATION: Record<TermKey, 'workOrders' | 'projects' | 'stock' | 'purchasing' | 'billing' | 'site' | 'people'> = {
  workOrder: 'workOrders', project: 'projects', clientSuppliedStock: 'stock', purchaseRequest: 'purchasing', discipline: 'projects', materialRequest: 'stock',
  billOfQuantities: 'projects', contractItem: 'projects', dailyRevenue: 'site', acceptedQuantity: 'site', costVariation: 'projects', deliveryNote: 'purchasing',
  stockCount: 'stock', imprest: 'purchasing', standIn: 'people', progressClaim: 'billing', serviceRequest: 'workOrders', purchaseOrder: 'purchasing',
  dailySiteReport: 'site', surveyQuantity: 'site', quantityChangeRequest: 'site', workOrderTransfer: 'stock', billingPlan: 'billing', billingStep: 'billing',
  handoverCertificate: 'workOrders', stockTransfer: 'stock', stockReceipt: 'stock', stockReturn: 'stock', reservation: 'stock', crew: 'people', roster: 'people',
  issue: 'projects', checkpoint: 'site', milestone: 'projects', dailyTarget: 'site', rootCause: 'site', safetyRecordType: 'site', candidateWorkOrder: 'workOrders', closeOut: 'workOrders', workOrderPlan: 'workOrders',
  stageRequested: 'stock', stageSetAside: 'stock', stageReceived: 'stock', stageIssued: 'stock', stageReturned: 'stock', stageTransferred: 'stock', stageClosing: 'stock', materialReconciliation: 'stock',
};
const LOCATION_FALLBACK = {
  workOrders: 'Shown in work order screens.', projects: 'Shown in project screens.', stock: 'Shown in material and stock screens.',
  purchasing: 'Shown in purchasing and expense screens.', billing: 'Shown in billing screens.', site: 'Shown in site reporting screens.', people: 'Shown in people and assignment screens.',
} as const;

type Draft = { singular: string; plural: string };
const draftOf = (current?: TermForms): Draft => ({ singular: current?.singular ?? '', plural: current?.plural ?? '' });
const isDirty = (draft: Draft, current?: TermForms) => draft.singular !== (current?.singular ?? '') || draft.plural !== (current?.plural ?? '');

/** One term, both languages, ONE save: the card saves whichever languages were changed (a blanked language goes back to its
 *  default wording) and Reset returns both. */
const TermCard: React.FC<{ termKey: TermKey; current?: Partial<Record<TermLocale, TermForms>> }> = ({ termKey, current }) => {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const canEdit = usePermission()('edit', 'user');
  const administrationSave = useContext(SettingsSaveContext)?.administration ?? false;
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState<Record<TermLocale, Draft>>({ en: draftOf(current?.en), id: draftOf(current?.id) });
  const previous = useRef<Record<TermLocale, Draft>>({ en: draftOf(current?.en), id: draftOf(current?.id) });
  useEffect(() => {
    const next = { en: draftOf(current?.en), id: draftOf(current?.id) };
    const before = previous.current;
    setDrafts((draft) => ({
      en: !administrationSave || !isDirty(draft.en, before.en) ? next.en : draft.en,
      id: !administrationSave || !isDirty(draft.id, before.id) ? next.id : draft.id,
    }));
    previous.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the saved wording and the save flag reset the baseline, so a new object with the same words does not
  }, [current?.en?.singular, current?.en?.plural, current?.id?.singular, current?.id?.plural, administrationSave]);
  const started = useRef(false);
  const [attempt] = useState(() => createJobAttempt('CF-HR-5'));
  useEffect(() => () => attempt.cancel(), [attempt]);
  const edit = (locale: TermLocale, field: keyof Draft, value: string) => {
    if (!started.current) {
      started.current = true;
      safeTrack(() => attempt.start());
    }
    setDrafts((d) => ({ ...d, [locale]: { ...d[locale], [field]: value } }));
  };

  const refresh = () => qc.invalidateQueries({ queryKey: ORG_TERMINOLOGY_KEY });
  const save = useMutation({
    mutationFn: async () => {
      for (const locale of TERM_LOCALES) {
        const draft = drafts[locale];
        if (!isDirty(draft, current?.[locale])) continue;
        if (draft.singular.trim() === '') { if (current?.[locale]) await resetOrgTerm(termKey, locale); continue; }
        const plural = draft.plural || draft.singular;
        await saveOrgTerm({ key: termKey, locale, singular: draft.singular, plural });
        if (administrationSave) setDrafts((all) => ({ ...all, [locale]: { ...draft, plural } }));
      }
    },
    onSuccess: () => {
      if (started.current) safeTrack(() => attempt.done());
      started.current = false;
      if (!administrationSave) toast(t('administration:terminology.saved', 'Terminology saved'), undefined, 'success');
    },
    onError: (e) => {
      if (!administrationSave) {
        started.current = false;
        attempt.cancel();
        setDrafts({ en: draftOf(current?.en), id: draftOf(current?.id) });
      }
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
  const pageSave = useSettingsSaveEntry(canEdit ? { dirty, invalid, busy, save: () => save.mutateAsync(), reset: () => { started.current = false; attempt.cancel(); setDrafts({ en: draftOf(current?.en), id: draftOf(current?.id) }); } } : null);
  const shippedEn = shippedTerm('en', termKey);
  const shippedId = shippedTerm('id', termKey);
  const title = i18n.resolvedLanguage?.startsWith('id') ? shippedId.singular : shippedEn.singular;
  return (
    <div role="listitem" data-testid={`term-card-${termKey}`}>
      <SettingRow
        className="md:grid-cols-[minmax(0,0.18fr)_minmax(0,0.82fr)]"
        label={title}
        help={<>{t(`administration:terminology.locations.${LOCATION[termKey]}`, LOCATION_FALLBACK[LOCATION[termKey]])}{hasOverride && <span className="block">{t('administration:terminology.default', 'Default')}: {shippedEn.singular} / {shippedEn.plural} · {shippedId.singular} / {shippedId.plural}</span>}</>}
      >
        <div className="grid w-full min-w-0 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:gap-1">
          {TERM_LOCALES.map((locale) => {
            const shipped = shippedTerm(locale, termKey);
            const singularChanged = pageSave && drafts[locale].singular !== (current?.[locale]?.singular ?? '');
            const pluralChanged = pageSave && drafts[locale].plural !== (current?.[locale]?.plural ?? '');
            return (
              <div key={locale} className="min-w-0 space-y-2" data-testid={`term-row-${termKey}-${locale}`}>
                <p className="text-control font-medium md:hidden">{LOCALE_NAME[locale]}</p>
                <div className="grid grid-cols-2 gap-2 md:gap-1 md:[&_label]:sr-only">
                  <div className="min-w-0">
                    <TextField label={t('administration:terminology.singular', 'Singular')} className="md:px-1" disabled={!canEdit || busy} value={drafts[locale].singular}
                      placeholder={shipped.singular} title={drafts[locale].singular || shipped.singular} maxLength={60} onChange={(v) => edit(locale, 'singular', v)} fullWidth />
                    <SettingsChangedMark changed={singularChanged} />
                  </div>
                  <div className="min-w-0">
                    <TextField label={t('administration:terminology.plural', 'Plural')} className="md:px-1" disabled={!canEdit || busy} value={drafts[locale].plural}
                      placeholder={shipped.plural} title={drafts[locale].plural || shipped.plural} maxLength={60} onChange={(v) => edit(locale, 'plural', v)} fullWidth />
                    <SettingsChangedMark changed={pluralChanged} />
                  </div>
                </div>
              </div>
            );
          })}
          {canEdit ? (
            <div className="flex items-start gap-2">
              {!pageSave && <Button variant={dirty ? 'primary' : 'outline'} disabled={!dirty || invalid || busy} onClick={() => save.mutate()}>
                {t('administration:terminology.save', 'Save')}
              </Button>}
              <Button variant="ghost" size="sm" className="px-1 text-muted-foreground underline underline-offset-2" disabled={!hasOverride || busy} onClick={() => administrationSave ? setDrafts({ en: draftOf(), id: draftOf() }) : reset.mutate()}>
                {t('administration:terminology.reset', 'Reset')}
              </Button>
            </div>
          ) : <span aria-hidden="true" className="hidden w-10 md:block" />}
        </div>
      </SettingRow>
    </div>
  );
};

type TerminologyView = 'terms' | 'roles';

const AdministrationTerminology: React.FC = () => {
  const { t } = useTranslation();
  const readOnly = !usePermission()('edit', 'user');
  const { data, isLoading, isError, refetch } = useOrgTerminology();
  const [view, setView] = useState<TerminologyView>('terms');
  const saveContext = useContext(SettingsSaveContext);
  return (
    <AdminReadOnlyScope readOnly={readOnly}><div data-testid="administration-panel-terminology" className="min-w-0 space-y-4">
      <ViewToggle<TerminologyView> semantics="toggle" ariaLabel={t('administration:terminology.viewLabel', 'What to rename')} value={view} onChange={(next) => saveContext?.administration ? saveContext.guard(() => setView(next)) : setView(next)}
        options={[
          { value: 'terms', label: t('administration:terminology.viewTerms', 'Terms') },
          { value: 'roles', label: t('administration:terminology.viewRoles', 'Role names') },
        ]} />
      {view === 'roles' ? <AdministrationRoleNames /> : (
        <>
          <SettingsSection
            title={t('administration:terminology.viewTerms', 'Terms')}
            notice={<>
              {isLoading ? <ListState variant="loading" /> : null}
              {isError ? <ListState variant="error" section={t('administration:terminology.viewTerms', 'Terms')} onRetry={() => void refetch()} /> : null}
            </>}
          >
            {!isLoading && !isError ? (
              <div role="list" aria-label={t('administration:terminology.viewTerms', 'Terms')} className="divide-y divide-border">
                <div aria-hidden="true" className="hidden gap-6 px-4 py-3 text-control text-muted-foreground md:grid md:grid-cols-[minmax(0,0.18fr)_minmax(0,0.82fr)]">
                  <span>{t('administration:terminology.term', 'Term')}</span>
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1">
                    <div className="grid grid-cols-2 gap-1"><span>{t('administration:terminology.englishSingular', 'English singular')}</span><span>{t('administration:terminology.englishPlural', 'English plural')}</span></div>
                    <div className="grid grid-cols-2 gap-1"><span>{t('administration:terminology.indonesianSingular', 'Indonesian singular')}</span><span>{t('administration:terminology.indonesianPlural', 'Indonesian plural')}</span></div>
                    <span className="w-10" />
                  </div>
                </div>
                {TERM_KEYS.map((key) => (
                  <TermCard key={key} termKey={key} current={{ en: data?.en?.[key], id: data?.id?.[key] }} />
                ))}
              </div>
            ) : null}
          </SettingsSection>
        </>
      )}
    </div></AdminReadOnlyScope>
  );
};

export default AdministrationTerminology;

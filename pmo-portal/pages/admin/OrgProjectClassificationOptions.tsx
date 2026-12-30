import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import type { ProjectClassificationOptions } from '@/src/lib/db/orgs';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormGrid } from '@/src/components/blocks/form';
import { TextArea } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { CLASSIFICATION_MAX_LENGTH, parseClassificationOptions } from '@/src/lib/projectClassification';
import { useProjectClassificationOptions, PROJECT_CLASSIFICATION_OPTIONS_KEY } from '@/src/hooks/useProjectClassificationOptions';

export default function OrgProjectClassificationOptions() {
  const { t } = useTranslation();
  const may = usePermission();
  const { toast } = useToast();
  const qc = useQueryClient();
  const query = useProjectClassificationOptions();
  // Only the list this person changed. The other one follows the stored list, so a save cannot put an old one back (#2989).
  const [draft, setDraft] = useState<Partial<Record<keyof ProjectClassificationOptions, string>>>({});
  const mutation = useMutation({
    mutationFn: (value: Partial<ProjectClassificationOptions>) => repositories.orgSettings.setProjectClassificationOptions(value),
    onSuccess: () => qc.invalidateQueries({ queryKey: [PROJECT_CLASSIFICATION_OPTIONS_KEY] }),
  });
  const stored = { serviceLines: query.data?.serviceLines.join('\n') ?? '', sectors: query.data?.sectors.join('\n') ?? '' };
  const values = { ...stored, ...draft };
  const edit = (list: keyof ProjectClassificationOptions, text: string) => setDraft(({ [list]: _old, ...rest }) => (text === stored[list] ? rest : { ...rest, [list]: text }));
  const listChanged = (list: keyof ProjectClassificationOptions) => parseClassificationOptions(values[list]).join('\n') !== stored[list];
  const changedLists = (): Partial<ProjectClassificationOptions> => ({
    ...(listChanged('serviceLines') ? { serviceLines: parseClassificationOptions(values.serviceLines) } : {}),
    ...(listChanged('sectors') ? { sectors: parseClassificationOptions(values.sectors) } : {}),
  });
  const tooLong = (text: string) => parseClassificationOptions(text).some((option) => option.length > CLASSIFICATION_MAX_LENGTH);
  const lengthError = t('projectClassification.tooLong', 'Use {{max}} characters or fewer.', { max: CLASSIFICATION_MAX_LENGTH });
  const serviceLinesError = tooLong(values.serviceLines) ? lengthError : undefined;
  const sectorsError = tooLong(values.sectors) ? lengthError : undefined;
  const unchanged = !query.data || (!listChanged('serviceLines') && !listChanged('sectors'));
  const pageSave = useSettingsSaveEntry(may('manage', 'orgProjectClassification') && query.data ? {
    dirty: !unchanged, invalid: Boolean(serviceLinesError || sectorsError), busy: mutation.isPending,
    reset: () => setDraft({}),
    save: async () => {
      try {
        await mutation.mutateAsync(changedLists());
        setDraft({});
      } catch (error) {
        const { headline, detail } = classifyMutationError(error);
        toast(headline, detail, 'warning');
        throw error;
      }
    },
  } : null);
  if (!query.data) return query.isError
    ? <ListState variant="error" title={t('projectClassification.loadError', 'Classification options could not be loaded.')} retryLabel={t('admin.retry', 'Retry')} onRetry={() => void query.refetch()} />
    : <ListState variant="loading" rows={2} />;
  const serviceLinesChanged = pageSave && listChanged('serviceLines');
  const sectorsChanged = pageSave && listChanged('sectors');
  const save = async () => {
    try {
      await mutation.mutateAsync(changedLists());
      setDraft({});
      toast(t('projectClassification.saved', 'Classification options saved'), t('projectClassification.retained', 'Existing project classifications stay recorded.'), 'success');
    } catch (error) {
      const { headline, detail } = classifyMutationError(error);
      toast(headline, detail, 'warning');
    }
  };
  return <section aria-labelledby="org-project-classification-heading" className="grid gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6">
    <div>
      <h2 id="org-project-classification-heading" className="text-group font-semibold">{t('projectClassification.title', 'Classification')}</h2>
      <p className="mt-1 text-control text-muted-foreground">{t('projectClassification.setupHelp', 'Service lines and sectors on project forms. Removing one keeps it on existing projects.')}</p>
    </div>
    <div className="min-w-0 space-y-4">{may('manage', 'orgProjectClassification') ? <>
      <FormGrid>
        <div className="min-w-0"><TextArea id="org-service-lines" label={t('projectClassification.serviceLines', 'Service lines')} value={values.serviceLines}
          onChange={(text) => edit('serviceLines', text)} disabled={mutation.isPending} rows={6}
          error={serviceLinesError} helper={t('projectClassification.onePerLine', 'One option per line. Leave empty to offer no options.')} /><SettingsChangedMark changed={serviceLinesChanged} /></div>
        <div className="min-w-0"><TextArea id="org-sectors" label={t('projectClassification.sectors', 'Sectors')} value={values.sectors}
          onChange={(text) => edit('sectors', text)} disabled={mutation.isPending} rows={6}
          error={sectorsError} helper={t('projectClassification.onePerLine', 'One option per line. Leave empty to offer no options.')} /><SettingsChangedMark changed={sectorsChanged} /></div>
      </FormGrid>
      {!pageSave && <Button onClick={() => void save()} disabled={mutation.isPending || unchanged || Boolean(serviceLinesError || sectorsError)}>{t('projectClassification.save', 'Save options')}</Button>}
    </> : <>
      <dl className="space-y-4 text-sm">
        <div><dt className="text-muted-foreground">{t('projectClassification.serviceLines', 'Service lines')}</dt><dd className="break-words">{query.data.serviceLines.join(', ') || t('projectClassification.notSet', 'Not set')}</dd></div>
        <div><dt className="text-muted-foreground">{t('projectClassification.sectors', 'Sectors')}</dt><dd className="break-words">{query.data.sectors.join(', ') || t('projectClassification.notSet', 'Not set')}</dd></div>
      </dl>
      <AdminOnlyNotice className="text-muted-foreground">{t('projectClassification.adminOnly', 'Only an Admin can change these options.')}</AdminOnlyNotice>
    </>}</div>
  </section>;
}

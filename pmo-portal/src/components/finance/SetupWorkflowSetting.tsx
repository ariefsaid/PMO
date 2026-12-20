import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { useSetupWorkflows } from '@/src/hooks/useSetupWorkflows';
import { Switch } from '@/src/components/blocks/Switch';
import { Card, CardPad } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';

/** The existing Admin-only setup control uses the shared Administration save bar. */
export const SetupWorkflowSetting: React.FC = () => {
  const { t } = useTranslation('financeHub');
  const mayConfigure = usePermission()('configure', 'setupWorkflowSettings');
  const setting = useSetupWorkflows(mayConfigure);
  const [draft, setDraft] = React.useState<boolean | null>(null);
  useSettingsSaveEntry(mayConfigure ? {
    dirty: draft !== null && draft !== setting.enabled,
    busy: setting.isSaving,
    reset: () => { setDraft(null); setting.reset(); },
    save: async () => { if (draft !== null) { await setting.setEnabledAsync(draft); setDraft(null); } },
  } : null);
  if (!mayConfigure) return null;
  return <Card role="region" aria-label={t('setupWorkflows.title', 'Setup workflows')}><CardPad>
    {setting.isLoadError || (setting.isError && !setting.isSaveError) ? <ListState variant="error" title={t('setupWorkflows.error', 'Could not load or save this setting. Try again.')} onRetry={() => void setting.refetch()} /> : setting.isLoading ? <ListState variant="loading" rows={1} /> : <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p id="setup-workflows-label" className="text-control font-medium text-foreground">{t('setupWorkflows.label', 'Enable setup workflows')}</p><p id="setup-workflows-help" className="mt-1 text-control text-muted-foreground">{t('setupWorkflows.help', 'Allow work-order imports and show the opening balances overview for this organisation.')}</p></div>
        <Switch checked={draft ?? setting.enabled} onChange={(value) => { setting.reset(); setDraft(value); }} labelledBy="setup-workflows-label" describedBy="setup-workflows-help" disabled={setting.isSaving} />
      </div>
      {draft !== null && draft !== setting.enabled && <p className="mt-1 text-control text-muted-foreground">{t('administration:pageSave.changed', 'Changed')}</p>}
      {setting.isSaveError && <p role="alert" className="mt-2 text-control text-destructive">{t('setupWorkflows.error', 'Could not load or save this setting. Try again.')}</p>}
    </>}
  </CardPad></Card>;
};

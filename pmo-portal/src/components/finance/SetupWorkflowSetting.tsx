import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { useSetupWorkflows } from '@/src/hooks/useSetupWorkflows';
import { Switch } from '@/src/components/blocks/Switch';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';

/** The existing Admin-only setup control uses the shared Administration save bar. */
export const SetupWorkflowSetting: React.FC = () => {
  const { t } = useTranslation(['administration', 'financeHub']);
  const may = usePermission();
  const mayConfigure = may('configure', 'setupWorkflowSettings');
  // A role that may open Administration but not change this reads the saved value. It never writes.
  const mayView = mayConfigure || may('view', 'setupWorkflowSettings');
  const setting = useSetupWorkflows(mayView);
  const [draft, setDraft] = React.useState<boolean | null>(null);
  useSettingsSaveEntry(mayConfigure ? {
    dirty: draft !== null && draft !== setting.enabled,
    busy: setting.isSaving,
    reset: () => { setDraft(null); setting.reset(); },
    save: async () => { if (draft !== null) { await setting.setEnabledAsync(draft); setDraft(null); } },
  } : null);
  if (!mayView) return null;
  return <Card role="region" aria-label={t('administration:setupWorkflows.settings', 'Settings')}><CardHead>{t('administration:setupWorkflows.settings', 'Settings')}</CardHead><CardPad>
    {!mayConfigure && <p className="mb-3 text-control text-muted-foreground">{t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.')}</p>}
    {setting.isLoadError || (setting.isError && !setting.isSaveError) ? <ListState variant="error" title={t('administration:setupWorkflows.loadError', '{{section}} could not be loaded.', { section: t('administration:setupWorkflows.title', 'Work order import and opening balances') })} sub={t('administration:setupWorkflows.loadErrorSub', 'Check the connection or the server.')} onRetry={() => void setting.refetch()} /> : setting.isLoading ? <ListState variant="loading" rows={1} /> : <>
      <div className="flex flex-col gap-3 md:grid md:grid-cols-2 md:gap-6">
        <div className="min-w-0"><p id="setup-workflows-label" className="text-control font-medium text-foreground">{t('administration:setupWorkflows.label', 'Work order import and opening balances')}</p><p id="setup-workflows-help" className="mt-1 text-control text-muted-foreground">{t('financeHub:setupWorkflows.help', 'Allow work-order imports and show the opening balances overview for this organisation.')}</p></div>
        <div className="flex items-center gap-2"><Switch checked={draft ?? setting.enabled} onChange={(value) => { setting.reset(); setDraft(value); }} labelledBy="setup-workflows-label" describedBy="setup-workflows-help" disabled={!mayConfigure || setting.isSaving} /><span className="text-control">{(draft ?? setting.enabled) ? t('administration:setupWorkflows.on', 'On') : t('administration:setupWorkflows.off', 'Off')}</span><SettingsChangedMark changed={draft !== null && draft !== setting.enabled} /></div>
      </div>
      {setting.isSaveError && <p role="alert" className="mt-2 text-control text-destructive">{t('administration:pageSave.rowFailed', 'This setting was not saved. Try again.')}</p>}
    </>}
  </CardPad></Card>;
};

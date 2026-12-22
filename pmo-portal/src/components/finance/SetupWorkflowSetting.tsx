import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { useSetupWorkflows } from '@/src/hooks/useSetupWorkflows';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { Switch } from '@/src/components/blocks/Switch';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingsReadOnlyNotice, SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';

/** The existing Admin-only setup control uses the shared Administration save bar. Other roles see it read-only. */
export const SetupWorkflowSetting: React.FC = () => {
  const { t } = useTranslation(['administration', 'financeHub']);
  const may = usePermission();
  const mayConfigure = may('configure', 'setupWorkflowSettings');
  // A read-only role reads the value only where it already may: the Finance hub reads it under this same permission.
  const mayRead = mayConfigure || may('view', 'openingBalance');
  // Admin names come from the shared profile cache, and only for a role that can already view the user directory.
  const mayReadUsers = !mayConfigure && may('view', 'user');
  const admins = useAssignableProfiles({ enabled: mayReadUsers, role: 'Admin' }).data?.filter((profile) => profile.status === 'active' && profile.full_name) ?? [];
  const setting = useSetupWorkflows(mayRead);
  const [draft, setDraft] = React.useState<boolean | null>(null);
  useSettingsSaveEntry(mayConfigure ? {
    dirty: draft !== null && draft !== setting.enabled,
    busy: setting.isSaving,
    reset: () => { setDraft(null); setting.reset(); },
    save: async () => { if (draft !== null) { await setting.setEnabledAsync(draft); setDraft(null); } },
  } : null);
  const adminOnly = t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.');
  const names = mayReadUsers && admins.length ? admins.map((profile) => profile.full_name).join(', ') : null;
  const notice = mayConfigure ? undefined : <SettingsReadOnlyNotice>{names ? `${adminOnly} ${t('administration:setupWorkflows.admins', { defaultValue: 'Admin to ask: {{names}}.', names })}` : adminOnly}</SettingsReadOnlyNotice>;
  const checked = draft ?? setting.enabled;
  const showSwitch = mayRead;
  return <SettingsSection title={t('administration:setupWorkflows.settings', 'Settings')} notice={notice}>
    {!showSwitch && <SettingRow label={t('administration:setupWorkflows.label', 'Work order import and opening balances')} help={t('financeHub:setupWorkflows.help', 'When on: work-order import from a file and the opening balances overview in Finance.')}><span aria-hidden="true" className="min-h-11 text-control text-muted-foreground">—</span></SettingRow>}
    {showSwitch && (setting.isLoadError || (setting.isError && !setting.isSaveError) ? <ListState variant="error" title={t('administration:setupWorkflows.loadError', '{{section}} could not be loaded.', { section: t('administration:setupWorkflows.title', 'Work order import and opening balances') })} sub={t('administration:setupWorkflows.loadErrorSub', 'Check the connection or the server.')} onRetry={() => void setting.refetch()} /> : setting.isLoading ? <ListState variant="loading" rows={1} /> : <>
      <SettingRow label={t('administration:setupWorkflows.label', 'Work order import and opening balances')} help={<span id="setup-workflows-help">{t('financeHub:setupWorkflows.help', 'When on: work-order import from a file and the opening balances overview in Finance.')}</span>}>
        <div className="flex min-h-11 items-center gap-3">
          <Switch checked={checked} onChange={(value) => { setting.reset(); setDraft(value); }} label={t('administration:setupWorkflows.label', 'Work order import and opening balances')} describedBy="setup-workflows-help" disabled={!mayConfigure || setting.isSaving} />
          <span className="text-control text-foreground">{checked ? t('administration:setupWorkflows.on', 'On') : t('administration:setupWorkflows.off', 'Off')}</span>
          <SettingsChangedMark changed={draft !== null && draft !== setting.enabled} />
        </div>
        {setting.isSaveError && <p role="alert" className="text-control text-destructive-text">{t('administration:pageSave.rowFailed', 'This setting was not saved. Try again.')}</p>}
      </SettingRow>
    </>)}
  </SettingsSection>;
};

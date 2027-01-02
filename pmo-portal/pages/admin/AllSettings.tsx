import React from 'react';
import { AdministrationAllSettingsFrame } from '../Administration';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { SettingsPage } from '@/src/components/templates/SettingsPage';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { ORG_SETTINGS, ORG_SETTING_GROUPS, orgSettingKeys, type OrgSettingGroup, type OrgSettingKey } from '@/src/lib/orgSettingsCatalogue';
import type { OrgSwitchKey } from '@/src/lib/repositories/orgSwitches';
import { orgSettingGroupLabels, orgSettingText } from '@/src/lib/orgSettingsText';
import { STATUS_HOOKS, type StatusKey } from './allSettingsStatus';

/**
 * Administration › All settings (#2746). Every organisation switch and setting group, by the job it enables, with whether it is
 * on and a link to where it is changed. The list is the catalogue (`orgSettingsCatalogue.ts`); nothing here is written by hand
 * per setting. A row shows on/off only where a cheap read exists (the switch module, or `allSettingsStatus.ts`); the rest are a link.
 */
const Status: React.FC<{ on: boolean | undefined }> = ({ on }) => {
  const { t } = useTranslation();
  if (on === undefined) return null;
  return <StatusPill variant="neutral">{on ? t('allSettings.on', 'On') : t('allSettings.off', 'Off')}</StatusPill>;
};

/** A read that failed shows no state, even when an older answer is still cached. */
const useReadSwitch = (key: OrgSwitchKey) => { const q = useOrgSwitch(key); return q.isError ? undefined : q.data; };

const MigratedStatus: React.FC<{ switchKey: OrgSwitchKey }> = ({ switchKey }) => (
  <Status on={useReadSwitch(switchKey)} />
);

const MappedStatus: React.FC<{ settingKey: StatusKey }> = ({ settingKey }) => {
  const useStatus = STATUS_HOOKS[settingKey];
  return <Status on={useStatus()} />;
};

const hasStatusHook = (key: OrgSettingKey): key is StatusKey => key in STATUS_HOOKS;

const Row: React.FC<{ settingKey: OrgSettingKey; name: string; summary: string }> = ({ settingKey, name, summary }) => {
  const { t } = useTranslation();
  const entry: (typeof ORG_SETTINGS)[OrgSettingKey] = ORG_SETTINGS[settingKey];
  return (
    <li className="flex min-h-11 flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <Link to={entry.route} className="font-medium text-foreground underline-offset-2 hover:underline focus-visible:underline">{name}</Link>
        <p className="text-control text-muted-foreground">{summary}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3 text-control text-muted-foreground">
        {'alwaysOn' in entry ? <StatusPill variant="neutral">{t('allSettings.alwaysOn', 'On for everyone')}</StatusPill>
          : 'switch' in entry ? <MigratedStatus switchKey={entry.switch} /> : hasStatusHook(settingKey) ? <MappedStatus settingKey={settingKey} /> : null}
        <span>{entry.writers.map((role) => t(`admin.roles.${({ 'Project Manager': 'projectManager' } as Record<string, string>)[role] ?? role.toLowerCase()}`, role)).join(', ')}</span>
      </div>
    </li>
  );
};

/** A setting that is listed only while its switch is on (`hiddenWhileOff`). Its words load with the row, so the other rows never wait for them. */
const ReleasedRow: React.FC<{ settingKey: OrgSettingKey }> = ({ settingKey }) => {
  const { t } = useTranslation(['common', 'paymentRequests']);
  return <Row settingKey={settingKey} {...orgSettingText(t)[settingKey]} />;
};
const HiddenWhileOffRow: React.FC<{ settingKey: OrgSettingKey; switchKey: OrgSwitchKey }> = ({ settingKey, switchKey }) => (
  useReadSwitch(switchKey) === true ? <ReleasedRow settingKey={settingKey} /> : null
);

export default function AllSettings() {
  const { t } = useTranslation(['common', 'billingSteps', 'workInHand']);
  const canView = usePermission()('view', 'user');
  const text = orgSettingText(t);
  const groups = orgSettingGroupLabels(t);
  return (
    <AdministrationAllSettingsFrame><SettingsPage
      showNavigation={false}
      title={t('allSettings.title', 'All settings')}
      navLabel={t('allSettings.navLabel', 'Settings sections')}
      readOnlyNotice={canView && t('administration:allSettings.readOnly', 'View only. Open a setting to see who can change it.')}
    >
      {!canView ? (
        <GateNotice variant="blocked">
          {t('admin.access.denied', "Administration is an Admin, Executive, or platform Operator area. You don't have access.")}
        </GateNotice>
      ) : (
        ORG_SETTING_GROUPS.map((group: OrgSettingGroup) => {
          const keys = orgSettingKeys.filter((k) => ORG_SETTINGS[k].group === group);
          return (
            <SettingsSection key={group} headingId={`all-settings-${group}`} title={groups[group]}>
              <ul className="divide-y divide-border px-4">
                {keys.map((k) => {
                  const entry: (typeof ORG_SETTINGS)[OrgSettingKey] = ORG_SETTINGS[k];
                  return 'hiddenWhileOff' in entry
                    ? <HiddenWhileOffRow key={k} settingKey={k} switchKey={entry.switch} />
                    : <Row key={k} settingKey={k} name={text[k].name} summary={text[k].summary} />;
                })}
              </ul>
            </SettingsSection>
          );
        })
      )}
    </SettingsPage></AdministrationAllSettingsFrame>
  );
}

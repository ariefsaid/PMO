import React from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsGroup, SettingsGroups } from '@/src/components/admin/SettingsGroup';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { SectionName } from '@/src/components/admin/SectionName';
import People from '../People';
import OrgAttendanceTimeRoles from '../OrgAttendanceTimeRoles';
import OrgBuiltInRoles from '../OrgBuiltInRoles';
import type { PanelProps } from './types';

/** Administration › People. Its own chunk (#3243). */
export default function PeoplePanel({ label }: PanelProps) {
  const { t } = useTranslation();
  return (
    <div data-testid="administration-panel-people" className="min-w-0">
      <SectionName name={label('people')} />
      <People />
      <div className="mt-8">
        <SettingsGroups>
          <SettingsGroup id="people-settings" title={t('administration:adminShell.settingsGroups.peopleSettings', 'Settings')}>
            <OrgAttendanceTimeRoles />
            <ModuleGate module="modulePeopleCrews"><OrgBuiltInRoles /></ModuleGate>
          </SettingsGroup>
        </SettingsGroups>
      </div>
    </div>
  );
}

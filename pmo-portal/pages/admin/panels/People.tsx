import React from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsGroups } from '@/src/components/admin/SettingsGroup';
import { AdminSection, SettingSlot } from '../SettingSlot';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { SectionName } from '@/src/components/admin/SectionName';
import { Link } from 'react-router';
import OrgAttendanceTimeRoles from '../OrgAttendanceTimeRoles';
import OrgBuiltInRoles from '../OrgBuiltInRoles';
import type { PanelProps } from './types';

/** Administration › People. Its own chunk (#3243). */
export default function PeoplePanel({ label }: PanelProps) {
  const { t } = useTranslation();
  return (
    <div data-testid="administration-panel-people" className="min-w-0">
      <SectionName name={label('people')} />
      {/* #3275: Administration keeps the people SETTINGS only — the register itself is HR › People. */}
      <p className="mb-4 text-sm text-muted-foreground">{t('administration:people.listMoved', 'The people register is its own list now, under HR in the menu.')}</p>
      <Link to="/people" className="touch-target inline-flex min-h-9 items-center rounded-sm font-medium text-primary-text underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" data-testid="administration-people-list-link">
        {t('administration:people.openList', 'Open the people list')}
      </Link>
      <div className="mt-8">
        <SettingsGroups>
          <AdminSection id="people-settings" title={t('administration:adminShell.settingsGroups.peopleSettings', 'Settings')}>
            <SettingSlot><OrgAttendanceTimeRoles /></SettingSlot>
            <ModuleGate module="modulePeopleCrews"><SettingSlot><OrgBuiltInRoles /></SettingSlot></ModuleGate>
          </AdminSection>
        </SettingsGroups>
      </div>
    </div>
  );
}

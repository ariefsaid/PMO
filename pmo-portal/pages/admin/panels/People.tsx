import React from 'react';
import { useTranslation } from 'react-i18next';
import { AdminReadOnlyScope } from '@/src/components/admin/AdminReadOnlyScope';
import { usePermission } from '@/src/auth/usePermission';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { SectionName } from '@/src/components/admin/SectionName';
import { Link } from 'react-router';
import { AdministrationActions } from '@/src/components/admin/AdministrationActions';
import OrgAttendanceTimeRoles from '../OrgAttendanceTimeRoles';
import OrgBuiltInRoles from '../OrgBuiltInRoles';
import type { PanelProps } from './types';

/** Administration › People. Its own chunk (#3243). */
export default function PeoplePanel({ label }: PanelProps) {
  const { t } = useTranslation();
  const readOnly = !usePermission()('manage', 'orgAccounting');
  return (
    <div data-testid="administration-panel-people" className="min-w-0">
      <SectionName name={label('people')} />
      {/* #3275: Administration keeps the people SETTINGS only — the register itself is HR › People. */}
      <AdministrationActions>
        <Link to="/people" className="touch-target inline-flex min-h-9 items-center rounded-sm text-control font-medium text-primary-text underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" data-testid="administration-people-list-link">
          {t('administration:people.openList', 'Open the people list')}
        </Link>
      </AdministrationActions>
      <p className="mb-4 text-control text-muted-foreground">{t('administration:people.listMoved', 'The people register is its own list now, under HR in the menu.')}</p>
      <div className="mt-6">
        <AdminReadOnlyScope readOnly={readOnly}>
          <div id="people-settings" tabIndex={-1} data-settings-group className="scroll-mt-4 min-w-0 space-y-6 focus:outline-none">
            <OrgAttendanceTimeRoles />
            <ModuleGate module="modulePeopleCrews"><OrgBuiltInRoles /></ModuleGate>
          </div>
        </AdminReadOnlyScope>
      </div>
    </div>
  );
}

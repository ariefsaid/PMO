import React from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsGroup, SettingsGroups } from '@/src/components/admin/SettingsGroup';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { SectionName } from '@/src/components/admin/SectionName';
import { OrgSwitchSetting } from '@/src/components/admin/OrgSwitchSetting';
import { settingsGroupLabel } from '../settingsGroups';
import OrgProjectNumberPattern from '../OrgProjectNumberPattern';
import OrgProjectClassificationOptions from '../OrgProjectClassificationOptions';
import OrgStageNames from '../OrgStageNames';
import CostDisciplines from '../CostDisciplines';
import SiteReportLists from '../SiteReportLists';
import DailyReportValidateRoles from '../DailyReportValidateRoles';
import SiteCheckpointTemplate from '../SiteCheckpointTemplate';
import SafetyLists from '../SafetyLists';
import NonWorkingDatesCard from '../NonWorkingDatesCard';
import OrgAttendanceTarget from '../OrgAttendanceTarget';
import OrgPerformanceIndices from '../OrgPerformanceIndices';
import WorkOrderLists from '../WorkOrderLists';
import WorkOrderCheckTemplate from '../WorkOrderCheckTemplate';
import WorkOrderCloseoutTemplate from '../WorkOrderCloseoutTemplate';
import RevenuePlanSettings from '../RevenuePlanSettings';
import OrgWorkInHandCapacity from '../OrgWorkInHandCapacity';
import OrgIssueTypes from '../OrgIssueTypes';
import IssueClosingReportSettings from '../IssueClosingReportSettings';
import type { PanelProps } from './types';

/** Administration › Project setup. Its own chunk (#3243). */
export default function ProjectsPanel({ label }: PanelProps) {
  const { t } = useTranslation(['common', 'siteReport']);
  return (
    <div data-testid="administration-panel-projects" className="min-w-0">
      <SectionName name={label('projects')} />
      <SettingsGroups>
        <SettingsGroup id="projects-numbering" title={settingsGroupLabel(t, 'projects-numbering')}>
          <OrgProjectNumberPattern />
          <OrgProjectClassificationOptions />
          <OrgStageNames />
          <CostDisciplines />
        </SettingsGroup>
        <SettingsGroup id="projects-site" title={settingsGroupLabel(t, 'projects-site')}>
          <SiteReportLists />
          <DailyReportValidateRoles />
          <OrgSwitchSetting setting="qsReportRevenue"
            label={t('siteReport:revenue.qsAccess', 'Quantity Surveyors see validated daily report revenue')}
            helper={t('siteReport:revenue.qsAccessHelp', 'Shows frozen rates and amounts for one validated report. Other revenue and cost permissions stay unchanged.')} />
          <SiteCheckpointTemplate />
          <ModuleGate module="moduleSiteDay"><SafetyLists /></ModuleGate>
          <NonWorkingDatesCard />
          <OrgAttendanceTarget />
          <ModuleGate module="moduleSiteDay"><OrgPerformanceIndices /></ModuleGate>
        </SettingsGroup>
        <SettingsGroup id="projects-work-orders" title={settingsGroupLabel(t, 'projects-work-orders')}>
          <WorkOrderLists />
          <WorkOrderCheckTemplate />
          <WorkOrderCloseoutTemplate />
          <ModuleGate module="moduleBillingExtras"><RevenuePlanSettings /></ModuleGate>
          <OrgWorkInHandCapacity />
        </SettingsGroup>
        <SettingsGroup id="projects-issues" title={settingsGroupLabel(t, 'projects-issues')}>
          <OrgIssueTypes />
          <IssueClosingReportSettings />
        </SettingsGroup>
      </SettingsGroups>
    </div>
  );
}

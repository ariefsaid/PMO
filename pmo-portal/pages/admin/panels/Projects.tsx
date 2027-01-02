import React from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { SettingsGroups } from '@/src/components/admin/SettingsGroup';
import { AdminSection, SettingSlot } from '../SettingSlot';
import { ModuleGate } from '@/src/components/admin/ModuleGate';
import { SectionName } from '@/src/components/admin/SectionName';
import { OrgSwitchSetting } from '@/src/components/admin/OrgSwitchSetting';
import { AdminReadOnlyScope } from '@/src/components/admin/AdminReadOnlyScope';
import { usePermission } from '@/src/auth/usePermission';
import { settingsGroupForHash, settingsGroupLabel } from '@/src/lib/admin/settingsGroups';
import OrgProjectNumberPattern from '../OrgProjectNumberPattern';
import OrgProjectClassificationOptions from '../OrgProjectClassificationOptions';
import OrgStageNames from '../OrgStageNames';
import CostDisciplines from '../CostDisciplines';
import CostCategories from '../CostCategories';
import CostCategoryMapping from '../CostCategoryMapping';
import SiteReportLists from '../SiteReportLists';
import LineColumns from '../LineColumns';
import DailyReportValidateRoles from '../DailyReportValidateRoles';
import SiteCheckpointTemplate from '../SiteCheckpointTemplate';
import SafetyLists from '../SafetyLists';
import NonWorkingDatesCard from '../NonWorkingDatesCard';
import CostGroupsCard from '../dailyProfit/CostGroupsCard';
import FuelPriceCard from '../dailyProfit/FuelPriceCard';
import OrgAttendanceTarget from '../OrgAttendanceTarget';
import OrgPerformanceIndices from '../OrgPerformanceIndices';
import WorkOrderLists from '../WorkOrderLists';
import WorkOrderTypes from '../WorkOrderTypes';
import WorkOrderCloseoutTemplate from '../WorkOrderCloseoutTemplate';
import RevenuePlanSettings from '../RevenuePlanSettings';
import OrgWorkInHandCapacity from '../OrgWorkInHandCapacity';
import OrgIssueTypes from '../OrgIssueTypes';
import IssueClosingReportSettings from '../IssueClosingReportSettings';
import type { PanelProps } from './types';

/** Administration › Project setup. Its own chunk (#3243). */
export default function ProjectsPanel({ label }: PanelProps) {
  const { t } = useTranslation(['common', 'siteReport']);
  const activeGroup = settingsGroupForHash('projects', useLocation().hash);
  const readOnly = !usePermission()('manage', 'orgAccounting');
  return (
    <div data-testid="administration-panel-projects" className="min-w-0">
      <SectionName name={label('projects')} />
      <AdminReadOnlyScope readOnly={readOnly} renderNotice={false}>
      <SettingsGroups>
        <AdminSection hidden={activeGroup !== 'projects-numbering'} id="projects-numbering" title={settingsGroupLabel(t, 'projects-numbering')} description={t('administration:adminShell.settingsGroups.numberingDescription', 'Set project numbers and lists.')} note={readOnly ? t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.') : undefined}>
          <SettingSlot><OrgProjectNumberPattern /></SettingSlot>
          <SettingSlot><OrgProjectClassificationOptions /></SettingSlot>
          <SettingSlot><OrgStageNames /></SettingSlot>
          <SettingSlot><CostDisciplines /></SettingSlot>
          <SettingSlot><CostCategories /></SettingSlot>
          <SettingSlot><CostCategoryMapping /></SettingSlot>
        </AdminSection>
        <AdminSection hidden={activeGroup !== 'projects-site'} id="projects-site" title={settingsGroupLabel(t, 'projects-site')} description={t('administration:adminShell.settingsGroups.siteDescription', 'Manage daily site report settings.')}>
          <SettingSlot><SiteReportLists /></SettingSlot>
          <SettingSlot><LineColumns /></SettingSlot>
          <SettingSlot><DailyReportValidateRoles /></SettingSlot>
          <SettingSlot>
            <OrgSwitchSetting setting="qsReportRevenue" deferSave
              label={t('siteReport:revenue.qsAccess', 'Quantity Surveyors see validated daily report revenue')}
              helper={t('siteReport:revenue.qsAccessHelp', 'Shows frozen rates and amounts for one validated report. Other revenue and cost permissions stay unchanged.')} controlPosition="end" />
          </SettingSlot>
          <SettingSlot><SiteCheckpointTemplate /></SettingSlot>
          <ModuleGate module="moduleSiteDay"><SettingSlot><SafetyLists /></SettingSlot></ModuleGate>
          <SettingSlot><NonWorkingDatesCard /></SettingSlot>
          <SettingSlot><CostGroupsCard /></SettingSlot>
          <SettingSlot><FuelPriceCard /></SettingSlot>
          <SettingSlot><OrgAttendanceTarget /></SettingSlot>
          <ModuleGate module="moduleSiteDay"><SettingSlot><OrgPerformanceIndices /></SettingSlot></ModuleGate>
        </AdminSection>
        <AdminSection hidden={activeGroup !== 'projects-work-orders'} id="projects-work-orders" title={settingsGroupLabel(t, 'projects-work-orders')} description={t('administration:adminShell.settingsGroups.workOrdersDescription', 'Manage work order settings.')}>
          <SettingSlot><WorkOrderLists /></SettingSlot>
          <SettingSlot><WorkOrderTypes /></SettingSlot>
          <SettingSlot><WorkOrderCloseoutTemplate /></SettingSlot>
          <ModuleGate module="moduleBillingExtras"><SettingSlot><RevenuePlanSettings /></SettingSlot></ModuleGate>
          <SettingSlot><OrgWorkInHandCapacity /></SettingSlot>
        </AdminSection>
        <AdminSection hidden={activeGroup !== 'projects-issues'} id="projects-issues" title={settingsGroupLabel(t, 'projects-issues')} description={t('administration:adminShell.settingsGroups.issuesDescription', 'Manage issue types and reporting.')}>
          <SettingSlot><OrgIssueTypes /></SettingSlot>
          <SettingSlot><IssueClosingReportSettings /></SettingSlot>
        </AdminSection>
      </SettingsGroups>
      </AdminReadOnlyScope>
    </div>
  );
}

/** Administration › Fuel price, for Finance. It shares the chunk of Project setup, which shows the same card to an Admin. */
export function FuelPricePanel() {
  return <div data-testid="administration-panel-fuel-price" className="min-w-0"><FuelPriceCard /></div>;
}

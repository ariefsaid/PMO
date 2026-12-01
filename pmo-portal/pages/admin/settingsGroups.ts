import type { TFunction } from 'i18next';
import type { AdministrationSection } from './sectionLabels';

/** The setting groups on the two long setup pages, by job (#1126). The side navigation links to each one. */
export type SettingsGroupId =
  | 'accounting-tax' | 'accounting-approvals' | 'accounting-orders' | 'accounting-posting'
  | 'projects-numbering' | 'projects-site' | 'projects-work-orders' | 'projects-issues';

export const SETTINGS_GROUPS: Partial<Record<AdministrationSection, ReadonlyArray<SettingsGroupId>>> = {
  accounting: ['accounting-tax', 'accounting-approvals', 'accounting-orders', 'accounting-posting'],
  projects: ['projects-numbering', 'projects-site', 'projects-work-orders', 'projects-issues'],
};

export const settingsGroupLabel = (t: TFunction, id: SettingsGroupId): string => {
  switch (id) {
    case 'accounting-tax': return t('administration:adminShell.settingsGroups.accountingTax', 'Tax and fiscal year');
    case 'accounting-approvals': return t('administration:adminShell.settingsGroups.accountingApprovals', 'Approvals and checks');
    case 'accounting-orders': return t('administration:adminShell.settingsGroups.accountingOrders', 'Purchase orders');
    case 'accounting-posting': return t('administration:adminShell.settingsGroups.accountingPosting', 'Costs and account mapping');
    case 'projects-numbering': return t('administration:adminShell.settingsGroups.projectsNumbering', 'Numbering and project lists');
    case 'projects-site': return t('administration:adminShell.settingsGroups.projectsSite', 'Daily site reports');
    case 'projects-work-orders': return t('administration:adminShell.settingsGroups.projectsWorkOrders', 'Work orders');
    case 'projects-issues': return t('administration:adminShell.settingsGroups.projectsIssues', 'Issues');
  }
};

import type { TFunction } from 'i18next';
import type { AdministrationSection } from '@/src/components/shell/navRegistry';

/** The setting groups on the two long setup pages, by job (#1126). The side navigation links to each one. */
export type SettingsGroupId =
  | 'accounting-tax' | 'accounting-approvals' | 'accounting-payment-requests' | 'accounting-orders' | 'accounting-posting'
  | 'projects-numbering' | 'projects-site' | 'projects-work-orders' | 'projects-issues';

export const SETTINGS_GROUPS: Partial<Record<AdministrationSection, ReadonlyArray<SettingsGroupId>>> = {
  accounting: ['accounting-tax', 'accounting-approvals', 'accounting-payment-requests', 'accounting-orders', 'accounting-posting'],
  projects: ['projects-numbering', 'projects-site', 'projects-work-orders', 'projects-issues'],
};

export const settingsGroupLabel = (t: TFunction, id: SettingsGroupId): string => {
  switch (id) {
    case 'accounting-tax': return t('administration:adminShell.settingsGroups.accountingTax', 'Tax and fiscal year');
    case 'accounting-approvals': return t('administration:adminShell.settingsGroups.accountingApprovals', 'Spend approvals');
    case 'accounting-payment-requests': return t('shell.nav.paymentRequests', 'Payment requests');
    case 'accounting-orders': return t('administration:adminShell.settingsGroups.accountingOrders', 'Purchasing rules');
    case 'accounting-posting': return t('administration:adminShell.settingsGroups.accountingPosting', 'Costs and account mapping');
    case 'projects-numbering': return t('administration:adminShell.settingsGroups.projectsNumbering', 'Numbering and project lists');
    case 'projects-site': return t('administration:adminShell.settingsGroups.projectsSite', 'Daily site reports');
    case 'projects-work-orders': return t('administration:adminShell.settingsGroups.projectsWorkOrders', 'Work orders');
    case 'projects-issues': return t('administration:adminShell.settingsGroups.projectsIssues', 'Issues');
  }
};

/** Historic setting anchors keep their original URLs and select the section that owns them. */
const LEGACY_ANCHORS: Partial<Record<SettingsGroupId, readonly string[]>> = {
  'accounting-tax': ['org-tax-default', 'org-tax-default-select', 'org-fiscal-year', 'org-fiscal-year-heading', 'org-fiscal-year-select', 'withholding-account-heading', 'vendor-tax-accounts-heading', 'down-payment-item-heading'],
  'accounting-approvals': ['spend-approvers', 'procurement-gates-heading', 'org-three-way-match', 'three-way-match-heading', 'org-claim-over-cap', 'org-claim-over-cap-heading', 'work-order-checklist'],
  'accounting-payment-requests': ['payment-requests', 'payment-request-steps', 'payment-history'],
  'accounting-orders': ['org-hide-prices', 'org-hide-prices-heading', 'order-roles-heading', 'po-print-settings-heading', 'payment-channels-heading', 'line-planning-heading', 'order-needed-by-heading'],
  'accounting-posting': ['stock-issue-cost-heading', 'budget-account-map', 'expense-account-map'],
  'projects-numbering': ['org-project-number-pattern', 'org-project-number-pattern-input', 'org-project-classification-heading', 'org-service-lines', 'org-sectors', 'stage-names', 'stage-names-heading'],
  'projects-site': ['site-report-lists', 'site-report-lists-heading', 'line-columns', 'line-columns-heading', 'daily-report-validate-roles', 'daily-report-validate-roles-heading', 'site-checkpoints', 'site-checkpoints-heading', 'safety-records', 'safety-records-heading', 'non-working-dates', 'non-working-dates-heading', 'daily-profit-cost-groups', 'daily-profit-cost-groups-heading', 'daily-profit-fuel-cost', 'daily-profit-fuel-cost-heading', 'attendance-target', 'attendance-target-heading', 'org-performance-indices'],
  'projects-work-orders': ['work-order-types', 'work-order-types-heading', 'revenue-plan-settings', 'revenue-plan-settings-heading', 'work-in-hand-capacity', 'work-in-hand-capacity-heading'],
  'projects-issues': ['issue-types', 'issue-types-heading', 'issue-closing-report-settings', 'issue-closing-report-heading'],
};

export function settingsGroupForHash(section: 'accounting' | 'projects', hash: string): SettingsGroupId {
  let anchor = hash.startsWith('#') ? hash.slice(1) : hash;
  try { anchor = decodeURIComponent(anchor); } catch { /* A malformed legacy fragment uses the default section. */ }
  const groups = SETTINGS_GROUPS[section]!;
  return groups.find((group) => group === anchor || LEGACY_ANCHORS[group]?.includes(anchor)) ?? groups[0];
}

/** The accounting page has no menu parent: its crumb names the open page, as the menu item and the title do. */
export function withAccountingGroupCrumb<P extends { label: string }>(parts: P[], pathname: string, hash: string, t: TFunction): P[] {
  if (pathname !== '/administration/accounting' || parts.length === 0) return parts;
  const label = settingsGroupLabel(t, settingsGroupForHash('accounting', hash));
  return [...parts.slice(0, -1), { label } as P];
}

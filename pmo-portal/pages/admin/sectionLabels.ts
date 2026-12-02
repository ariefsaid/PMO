import type { TFunction } from 'i18next';

/**
 * Administration's sections and their labels (#3243). The shell and each section panel read the same
 * labels, so a panel is its own chunk and never imports the shell back.
 */
export type AdministrationSection =
  | 'users'
  | 'people'
  | 'document-types'
  | 'clearance'
  | 'integrations'
  | 'modules'
  | 'accounting'
  | 'projects'
  | 'task-templates'
  | 'plan'
  | 'credits'
  | 'exchange-rates'
  | 'terminology'
  | 'document-categories'
  | 'cost-attribution'
  | 'scheduled-reports'
  | 'usage'
  | 'features';

/** English defaults for the shell's labels — the translatable source (i18next-parser convention). */
export const SECTION_LABEL_DEFAULTS: Record<AdministrationSection, string> = {
  users: 'Users',
  people: 'People',
  'document-types': 'Document types',
  clearance: 'Clearance',
  integrations: 'Organization integrations',
  modules: 'Modules',
  accounting: 'Accounting setup',
  projects: 'Project setup',
  'task-templates': 'Task templates',
  plan: 'Your plan',
  credits: 'Credits',
  'exchange-rates': 'Exchange rates',
  terminology: 'Terminology',
  'document-categories': 'Document categories',
  'cost-attribution': 'Cost attribution',
  'scheduled-reports': 'Scheduled reports',
  usage: 'Usage',
  features: 'Features',
};

/**
 * Section labels resolved through i18n. Reference every key STATICALLY: the completeness gate
 * (scripts/check-i18n-completeness.mjs) collects only literal `t('key')` references, so a computed
 * `t(\`admin.nav.${id}\`)` would make each key look orphaned (same documented rule as Rail.tsx).
 */
export const buildSectionLabels = (t: TFunction): Record<AdministrationSection, string> => ({
  users: t('admin.nav.users', SECTION_LABEL_DEFAULTS.users),
  people: t('administration:people.navLabel', SECTION_LABEL_DEFAULTS.people),
  'document-types': t('administration:documentTypesNav', SECTION_LABEL_DEFAULTS['document-types']),
  clearance: t('administration:clearance.navLabel', SECTION_LABEL_DEFAULTS.clearance),
  integrations: t('admin.nav.integrations', SECTION_LABEL_DEFAULTS.integrations),
  modules: t('administration:admin.modulesNav', SECTION_LABEL_DEFAULTS.modules),
  accounting: t('admin.nav.accounting', SECTION_LABEL_DEFAULTS.accounting),
  projects: t('admin.nav.projects', SECTION_LABEL_DEFAULTS.projects),
  'task-templates': t('administration:taskTemplatesNav', SECTION_LABEL_DEFAULTS['task-templates']),
  plan: t('plans:yourPlan.navLabel', SECTION_LABEL_DEFAULTS.plan),
  credits: t('admin.nav.credits', SECTION_LABEL_DEFAULTS.credits),
  'exchange-rates': t('admin.nav.exchangeRates', SECTION_LABEL_DEFAULTS['exchange-rates']),
  terminology: t('administration:terminology.nav', SECTION_LABEL_DEFAULTS.terminology),
  'document-categories': t('administration:documentCategories.nav', SECTION_LABEL_DEFAULTS['document-categories']),
  'cost-attribution': t('costAttribution:title', SECTION_LABEL_DEFAULTS['cost-attribution']),
  'scheduled-reports': t('emailNotifications:scheduled.title', SECTION_LABEL_DEFAULTS['scheduled-reports']),
  usage: t('admin.nav.usage', SECTION_LABEL_DEFAULTS.usage),
  features: t('admin.nav.features', SECTION_LABEL_DEFAULTS.features),
});

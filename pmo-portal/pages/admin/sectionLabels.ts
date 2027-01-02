import type { TFunction } from 'i18next';

/**
 * Administration's sections and their labels (#3243). The shell and each section panel read the same
 * labels, so a panel is its own chunk and never imports the shell back.
 */
import { ADMINISTRATION_SECTIONS, type AdministrationSection } from '@/src/components/shell/navRegistry';

export type { AdministrationSection } from '@/src/components/shell/navRegistry';

/** English defaults shared with navigation and breadcrumbs. */
export const SECTION_LABEL_DEFAULTS = Object.fromEntries(
  ADMINISTRATION_SECTIONS.map(({ id, label }) => [id, label]),
) as Record<AdministrationSection, string>;

/**
 * Section labels resolved through i18n. Reference every key STATICALLY: the completeness gate
 * (scripts/check-i18n-completeness.mjs) collects only literal `t('key')` references, so a computed
 * `t(\`admin.nav.${id}\`)` would make each key look orphaned (same documented rule as Rail.tsx).
 */
export const buildSectionLabels = (t: TFunction): Record<AdministrationSection, string> => ({
  users: t('admin.nav.users', SECTION_LABEL_DEFAULTS.users),
  people: t('shell.nav.people', SECTION_LABEL_DEFAULTS.people),
  'document-types': t('administration:documentTypesNav', SECTION_LABEL_DEFAULTS['document-types']),
  'email-notifications': t('emailNotifications:title', SECTION_LABEL_DEFAULTS['email-notifications']),
  integrations: t('admin.nav.integrations', SECTION_LABEL_DEFAULTS.integrations),
  'setup-workflows': t('administration:setupWorkflows.title', SECTION_LABEL_DEFAULTS['setup-workflows']),
  'purchase-types': t('administration:adminShell.workLinks.purchaseTypes', SECTION_LABEL_DEFAULTS['purchase-types']),
  'material-requests': t('administration:adminShell.workLinks.materialRequests', SECTION_LABEL_DEFAULTS['material-requests']),
  'stock-transfers': t('administration:stockTransfers.title', SECTION_LABEL_DEFAULTS['stock-transfers']),
  'stock-receiving': t('administration:stockReceiving.title', SECTION_LABEL_DEFAULTS['stock-receiving']),
  'site-clearance': t('administration:peopleSite.clearance', SECTION_LABEL_DEFAULTS['site-clearance']),
  'leave-phone': t('administration:peopleSite.leavePhone', SECTION_LABEL_DEFAULTS['leave-phone']),
  'quantity-limit': t('administration:peopleSite.quantityLimit', SECTION_LABEL_DEFAULTS['quantity-limit']),
  'equipment-plan': t('administration:adminShell.workLinks.equipmentPlan', SECTION_LABEL_DEFAULTS['equipment-plan']),
  'equipment-targets': t('administration:adminShell.workLinks.equipmentTargets', SECTION_LABEL_DEFAULTS['equipment-targets']),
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
  'labour-cost': t('administration:labourCost.title', SECTION_LABEL_DEFAULTS['labour-cost']),
  'fuel-price': t('administration:fuelPrice.title', SECTION_LABEL_DEFAULTS['fuel-price']),
  'scheduled-reports': t('emailNotifications:scheduled.title', SECTION_LABEL_DEFAULTS['scheduled-reports']),
  usage: t('admin.nav.usage', SECTION_LABEL_DEFAULTS.usage),
  features: t('admin.nav.features', SECTION_LABEL_DEFAULTS.features),
});

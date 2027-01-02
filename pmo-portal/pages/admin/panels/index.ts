import type { ComponentType } from 'react';
import { preloadNamespaces } from '@/src/lib/i18n';
import { lazyWithPreload, type PreloadableLazy } from '@/src/lib/lazyWithPreload';
import type { AdministrationSection } from '../sectionLabels';
import type { PanelProps } from './types';

/**
 * One chunk per section (#3243). The shell used to import every section's settings components, so a
 * cold open of Accounting setup fetched 169 JS chunks — the Users directory, People, crews, projects,
 * work orders, journals, Odoo and the chart library — for a screen that shows none of them. A section's
 * panel is now its own chunk, loaded when that section opens.
 */
export const SECTION_PANELS: Record<AdministrationSection, PreloadableLazy<ComponentType<PanelProps>>> = {
  users: lazyWithPreload(() => import('./Users')),
  people: lazyWithPreload(() => import('./People')),
  'document-types': lazyWithPreload(() => import('./DocumentTypes')),
  'email-notifications': lazyWithPreload(() => import('./EmailNotifications')),
  integrations: lazyWithPreload(() => import('./Integrations')),
  'setup-workflows': lazyWithPreload(() => import('./SetupWorkflows')),
  'purchase-types': lazyWithPreload(() => import('./PurchaseTypes')),
  'material-requests': lazyWithPreload(() => import('./MaterialRequests')),
  'stock-transfers': lazyWithPreload(() => import('./StockTransfers')),
  'stock-receiving': lazyWithPreload(() => import('./StockReceiving')),
  'site-clearance': lazyWithPreload(() => import('./ClearanceSettings')),
  'leave-phone': lazyWithPreload(() => import('./PeopleSettings')),
  'quantity-limit': lazyWithPreload(() => import('./QuantityLimit')),
  'equipment-plan': lazyWithPreload(() => import('./EquipmentPlan')),
  'equipment-targets': lazyWithPreload(() => import('./EquipmentTargets')),
  modules: lazyWithPreload(() => import('./Modules')),
  accounting: lazyWithPreload(() => import('./Accounting')),
  projects: lazyWithPreload(() => import('./Projects')),
  'task-templates': lazyWithPreload(() => import('./TaskTemplates')),
  plan: lazyWithPreload(() => import('./Plan')),
  credits: lazyWithPreload(() => import('./Credits')),
  'exchange-rates': lazyWithPreload(() => import('./ExchangeRates')),
  terminology: lazyWithPreload(() => import('./Terminology')),
  'document-categories': lazyWithPreload(() => import('./DocumentCategories')),
  'cost-attribution': lazyWithPreload(() => import('./CostAttribution')),
  'labour-cost': lazyWithPreload(() => import('./CostAttribution').then((m) => ({ default: m.LabourCostPanel }))),
  'fuel-price': lazyWithPreload(() => import('./Projects').then((m) => ({ default: m.FuelPricePanel }))),
  'scheduled-reports': lazyWithPreload(() => import('./ScheduledReports')),
  usage: lazyWithPreload(() => import('./Usage')),
  features: lazyWithPreload(() => import('./Features')),
};

/** Project setup and Fuel price share one code file, so they start the same text files. */
const PROJECT_SETUP_NAMESPACES = ['closeout', 'crews', 'dailyProfit', 'refusals', 'siteReport', 'workInHand', 'workOrderCost', 'workOrderRevenuePlan', 'workOrders'] as const;

/** The text files of a section, beside those that every section shares (the `/administration/:section` row in routePreload.ts). */
export const SECTION_NAMESPACES: Partial<Record<AdministrationSection, readonly string[]>> = {
  people: ['myHome'],
  'setup-workflows': ['financeHub'],
  'purchase-types': ['purchaseTypes'],
  'material-requests': ['materialRequests', 'refusals'],
  'document-categories': ['refusals'],
  'stock-transfers': ['stock'],
  'stock-receiving': ['stock'],
  'leave-phone': ['crewTools', 'crews'],
  'quantity-limit': ['quantityChanges'],
  'equipment-plan': ['equipmentPlans'],
  'equipment-targets': ['equipment'],
  'cost-attribution': ['labourCost', 'projects', 'refusals', 'workOrderPva'],
  'labour-cost': ['labourCost', 'projects', 'refusals', 'workOrderPva'],
  'fuel-price': PROJECT_SETUP_NAMESPACES,
  modules: ['finance', 'materialRequests'],
  accounting: ['billingSteps', 'paymentRequests', 'paymentRequestsSettings', 'paymentRequestsSteps', 'paymentRequestsImport', 'import', 'refusals'],
  projects: PROJECT_SETUP_NAMESPACES,
};

/** A path segment from `/administration/:section`, or nothing when it is not a section this build has. */
export function administratorSectionFor(section: string | undefined): AdministrationSection | undefined {
  return section !== undefined && section in SECTION_PANELS ? (section as AdministrationSection) : undefined;
}

/**
 * Start (or join) the section's panel download. The route rule calls it as soon as the URL matches, so a
 * cold open fetches the shell and the panel together instead of one render apart (#3243).
 */
export function preloadAdministrationSection(section: string | undefined): void {
  const found = administratorSectionFor(section);
  if (!found) return;
  void SECTION_PANELS[found].preload();
  void preloadNamespaces(SECTION_NAMESPACES[found] ?? []);
}

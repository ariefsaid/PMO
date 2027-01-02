/**
 * Organisation switches (#2746, ADR-0121): the on/off organisation settings, one entry each. An entry says where the
 * value is read and written (the switch's existing server pair, or an `organizations` column written under its column
 * grant and the Admin update policy), which `can()` entity gates the card, the roles its server write accepts, and the
 * query roots that depend on it. Storage, gates and validation stay in the database: this is the one front-end seam.
 */
import { supabase } from '@/src/lib/supabase/client';
import type { Tables, TablesUpdate } from '@/src/lib/supabase/database.types';
import { assertWriteLanded, toAppError } from '@/src/lib/appError';
import type { Entity } from '@/src/auth/policy';
import type { Role } from '@/src/auth/AuthContext';
import { getVisibleOrganizationId } from '@/src/lib/db/organizations';
import { wrap } from './repositoryErrors';
import { readOrgColumns, readOrgColumnsStrict } from '@/src/lib/db/orgSettingsBatch';

// The repositories behind a switch load on first read/write, not with the shell: this module sits in the entry chunk
// (Rail hooks), and six whole domain repositories would ride along with it. Same functions, same registry data.
const crews = () => import('./crews').then((m) => m.crewLoanRepository);
const builtInRoles = () => import('./builtInRoles').then((m) => m.builtInRolesRepository);
const disciplineProfit = () => import('./disciplineProfit').then((m) => m.disciplineProfitRepository);
const safetyDays = () => import('./safetyDays').then((m) => m.safetyDayRepository);
const stockWoTransfer = () => import('./stockWorkOrderTransfer').then((m) => m.stockWorkOrderTransferRepository);
const workOrderBillingSteps = () => import('./workOrderBillingSteps').then((m) => m.workOrderBillingStepsRepository);
const hidePrices = () => import('./hidePrices').then((m) => m.hidePricesRepository);
const claimOverCap = () => import('./claimOverCap').then((m) => m.claimOverCapRepository);
const procurement = () => import('./index').then((m) => m.repositories.procurement);
const paymentRequests = () => import('./index').then((m) => m.repositories.paymentRequests);

// Picked from the organizations Row, so a renamed column fails typecheck here.
type OrgColumn = keyof Pick<Tables<'organizations'>,
  | 'qs_report_revenue_enabled' | 'pcm_scheduled_reports_enabled' | 'management_views_enabled' | 'clearance_checklist_enabled'
  | 'work_order_checklist_enabled' | 'module_people_crews' | 'module_site_day' | 'module_stock' | 'module_purchasing_extras' | 'module_billing_extras'
  | 'payment_requests_enabled'>;

export type OrgModuleKey = 'modulePeopleCrews' | 'moduleSiteDay' | 'moduleStock' | 'modulePurchasingExtras' | 'moduleBillingExtras';

export interface OrgSwitch {
  source: { read: () => Promise<boolean>; write: (on: boolean) => Promise<unknown> } | { column: OrgColumn };
  manage: Entity;
  /** The module the feature lives in: the module off reads the switch as off (UI only). Absent for a module switch itself. */
  module?: OrgModuleKey;
  /** Hidden while a connected ERP owns the stock: the database refuses the feature there (UI only). */
  pmoStockOnly?: true;
  writers: readonly Role[];
  /** Query roots refetched after a change (what the switch's old mutation refreshed). */
  refreshes?: readonly string[];
}

export const ORG_SWITCHES = {
  qsReportRevenue: { source: { column: 'qs_report_revenue_enabled' }, manage: 'siteReportLists', writers: ['Admin'], refreshes: ['daily-site-reports'] },
  pcmScheduledReports: { source: { column: 'pcm_scheduled_reports_enabled' }, manage: 'orgEmailNotifications', writers: ['Admin'], refreshes: ['scheduledReports'] },
  managementViews: { source: { column: 'management_views_enabled' }, manage: 'orgAccounting', writers: ['Admin'] },
  crewLoans: { source: { read: () => crews().then((r) => r.enabled()), write: (on) => crews().then((r) => r.setEnabled(on)) }, module: 'modulePeopleCrews', manage: 'orgAccounting', writers: ['Admin'] },
  clearance: { source: { column: 'clearance_checklist_enabled' }, module: 'modulePeopleCrews', manage: 'clearanceItem', writers: ['Admin'], refreshes: ['clearance'] },
  builtInRoles: { source: { read: () => builtInRoles().then((r) => r.getEnabled()), write: (on) => builtInRoles().then((r) => r.setEnabled(on)) }, module: 'modulePeopleCrews', manage: 'orgAccounting', writers: ['Admin'] },
  disciplineProfit: { source: { read: () => disciplineProfit().then((r) => r.isEnabled()), write: (on) => disciplineProfit().then((r) => r.setEnabled(on)) }, module: 'moduleBillingExtras', manage: 'orgAccounting', writers: ['Admin'] },
  safetyRecords: { source: { read: () => safetyDays().then((r) => r.isEnabled()), write: (on) => safetyDays().then((r) => r.setEnabled(on)) }, module: 'moduleSiteDay', manage: 'safetyLists', writers: ['Admin'], refreshes: ['safety-days'] },
  stockWoTransfers: { source: { read: () => stockWoTransfer().then((r) => r.enabled()), write: (on) => stockWoTransfer().then((r) => r.setEnabled(on)) }, module: 'moduleStock', pmoStockOnly: true, manage: 'warehouse', writers: ['Admin'] },
  workOrderChecklist: { source: { read: () => readColumn('work_order_checklist_enabled'), write: (on) => workOrderBillingSteps().then((r) => r.setWorkOrderChecklistEnabled(on)) }, manage: 'orgAccounting', writers: ['Admin'] },
  hidePrices: { source: { read: () => hidePrices().then((r) => r.getEnabled()), write: (on) => hidePrices().then((r) => r.setEnabled(on)) }, manage: 'orgAccounting', writers: ['Admin'] },
  // Not stored as a boolean: the date it was turned on, and a mode. The setter of each keeps its own rule and refusal.
  orderNeededBy: { source: { read: () => readStored('po_needed_by_required_from', Boolean), write: (on) => procurement().then((r) => r.setPoNeededByRequired(on)) }, manage: 'orgAccounting', writers: ['Admin'] },
  claimOverCap: { source: { read: () => readStored('claim_quantity_over_cap', (mode) => mode === 'block'), write: (on) => claimOverCap().then((r) => r.set(on ? 'block' : 'warn')) }, manage: 'orgAccounting', writers: ['Admin'], refreshes: ['org-claim-over-cap'] },
  // Written by its own function: the server refuses it while the checks are not released (PR_NOT_READY) or a connected system owns purchases.
  paymentRequests: { source: { read: () => readColumn('payment_requests_enabled'), write: (on) => paymentRequests().then((r) => r.saveSettings({ enabled: on })) }, manage: 'orgAccounting', writers: ['Admin'], refreshes: ['payment-requests', 'payment-lists'] },
  // The five modules (#2746): UI only, one check per module; no database guard reads them.
  modulePeopleCrews: { source: { column: 'module_people_crews' }, manage: 'orgAccounting', writers: ['Admin'] },
  moduleSiteDay: { source: { column: 'module_site_day' }, manage: 'orgAccounting', writers: ['Admin'] },
  moduleStock: { source: { column: 'module_stock' }, manage: 'orgAccounting', writers: ['Admin'] },
  modulePurchasingExtras: { source: { column: 'module_purchasing_extras' }, manage: 'orgAccounting', writers: ['Admin'] },
  moduleBillingExtras: { source: { column: 'module_billing_extras' }, manage: 'orgAccounting', writers: ['Admin'] },
} satisfies Record<string, OrgSwitch>;

export type OrgSwitchKey = keyof typeof ORG_SWITCHES;
/** The five modules, in the order the Administration card lists them. */
export const ORG_MODULES: readonly OrgModuleKey[] = ['modulePeopleCrews', 'moduleSiteDay', 'moduleStock', 'modulePurchasingExtras', 'moduleBillingExtras'];
export const orgSwitch = (key: OrgSwitchKey): OrgSwitch => ORG_SWITCHES[key];

async function readColumn(column: OrgColumn): Promise<boolean> {
  const { data, error } = await readOrgColumns([column]);
  if (error) throw toAppError(error);
  return data?.[column] === true;
}

/** A column that is not a boolean, read as on or off. Two visible organisations is an error, as in the feature's own reader. */
async function readStored(column: keyof Pick<Tables<'organizations'>, 'po_needed_by_required_from' | 'claim_quantity_over_cap'>, isOn: (stored: unknown) => boolean): Promise<boolean> {
  const { data, error } = await readOrgColumnsStrict([column]);
  if (error) throw toAppError(error);
  return isOn(data?.[column]);
}

async function writeColumn(column: OrgColumn, on: boolean): Promise<void> {
  const id = await getVisibleOrganizationId();
  const patch: TablesUpdate<'organizations'> = {};
  patch[column] = on;
  const { data, error } = await supabase.from('organizations').update(patch).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertWriteLanded(data, 'You do not have permission to change this setting.');
}

export const orgSwitchRepository = {
  read: (key: OrgSwitchKey): Promise<boolean> => {
    const s = orgSwitch(key).source;
    return wrap(() => ('column' in s ? readColumn(s.column) : s.read()));
  },
  write: (key: OrgSwitchKey, on: boolean): Promise<void> => {
    const s = orgSwitch(key).source;
    return wrap(async () => { await ('column' in s ? writeColumn(s.column, on) : s.write(on)); });
  },
};

/**
 * Where an answer source chip may link (#3448). A record type opens its list page, never one
 * record. A guide opens its page on the published user guide. Anything else has no link.
 */
import type { AnswerSource } from '@/src/lib/agent/runtime/port';

/** Record type (catalog key) to the page that lists it. Each page is a menu page, or sits under one. */
export const RECORD_LIST_PATH: Readonly<Record<string, string>> = {
  projects: '/projects',
  companies: '/companies',
  contacts: '/contacts',
  procurements: '/procurement',
  procurement_invoices: '/finance/payables',
  stock_items: '/stock',
  stock_documents: '/stock/documents',
  stock_movements: '/stock/ledger',
  stock_transfers: '/stock/transfers',
  stock_reorder_levels: '/stock/reorder',
  daily_site_reports: '/site-reports',
  equipment_assets: '/equipment/assets',
  incidents: '/incidents',
  meetings: '/meetings',
  expense_claims: '/expenses',
  imprest_floats: '/imprest',
  material_requests: '/material-requests',
  timesheets: '/timesheets',
  journal_entries: '/journals',
  crews: '/crews',
  profiles: '/people',
  tasks: '/my-tasks',
  work_orders: '/work-orders',
  stock_on_hand: '/stock',
  person_clearances: '/clearance',
  purchase_requests: '/procurement',
  sales_invoices: '/finance/receivables/invoices',
  incoming_payments: '/finance/receivables/payments',
  progress_claims: '/finance/receivables',
};

/**
 * Catalog record types with no list page of their own (child rows, setup data, or pages outside the menu).
 * A type that is neither here nor in RECORD_LIST_PATH fails the catalog test, so a new type gets a decision.
 */
export const NO_LIST_PAGE: readonly string[] = [
  'quantity_change_requests',
  'absence_reports',
  'approval_chain_steps',
  'attendance_days',
  'boq_items',
  'budget_line_items',
  'budget_versions',
  'claim_billing_stages',
  'claim_retention',
  'client_requisitions',
  'cost_disciplines',
  'crew_members',
  'crm_activities',
  'document_categories',
  'equipment_plans',
  'equipment_status_days',
  'equipment_usage_entries',
  'expense_claim_lines',
  'fx_rates',
  'headcount_days',
  'imprest_plans',
  'manpower_needs',
  'material_request_lines',
  'milestones',
  'notifications',
  'organizations',
  'overdue_work',
  'payments',
  'po_variations',
  'procurement_documents',
  'procurement_items',
  'procurement_quotations',
  'procurement_receipts',
  'procurement_status_events',
  'project_documents',
  'project_stage_entries',
  'purchase_orders',
  'retention_releases',
  'rfqs',
  'safety_days',
  'safety_fitness_checks',
  'safety_permits',
  'safety_toolbox_talks',
  'site_checkpoints',
  'spend_approvers',
  'stock_document_lines',
  'stock_reservations',
  'stock_warehouses',
  'subcontract_certificates',
  'survey_records',
  'third_party_inspections',
  'tm_claims',
  'vendor_withholding_slip_bills',
  'work_order_acceptances',
  'work_order_billing_steps',
  'work_order_lines',
];

/** Where the user guide is published. Fixed: a source never supplies a host. */
const GUIDE_HOST = 'https://docs.pmo-portal.com/';
/** A guide page as the catalog names it: `folder/page.md`, no leading slash, no dots but the last one. */
const GUIDE_PAGE = /^(?!\/)(?!.*\/\/)[A-Za-z0-9_\-/]+\.md$/;

/**
 * The published address of a guide page, or undefined for a path that is not a plain relative `.md` path.
 * Same address rule as docs-site/scripts/sync-guide.mjs: drop `.md`, drop a trailing README, end with a slash.
 * The app cannot tell which pages have an Indonesian version, so it always links the English page.
 */
export function guideUrl(path: unknown): string | undefined {
  if (typeof path !== 'string' || !GUIDE_PAGE.test(path)) return undefined;
  const slug = path.replace(/\.md$/, '').replace(/(^|\/)README$/, '');
  return `${GUIDE_HOST}${slug ? `${slug}/` : ''}`;
}

/** A list page the reader may open: a page the menu offers them, or one under it. */
const mayOpen = (path: string, allowed: ReadonlySet<string>): boolean =>
  allowed.has(path) || [...allowed].some((base) => base !== '/' && path.startsWith(`${base}/`));

export interface SourceLink {
  href: string;
  /** True for the guide site: open it in a new tab. */
  external: boolean;
}

/** The link for a chip, or undefined. `allowedPaths` holds the menu pages this reader may open. */
export function sourceLink(source: AnswerSource, allowedPaths: ReadonlySet<string>): SourceLink | undefined {
  if (source.kind === 'record') {
    const path = Object.hasOwn(RECORD_LIST_PATH, source.key) ? RECORD_LIST_PATH[source.key] : undefined;
    return path && mayOpen(path, allowedPaths) ? { href: path, external: false } : undefined;
  }
  const href = guideUrl(source.path);
  return href ? { href, external: true } : undefined;
}

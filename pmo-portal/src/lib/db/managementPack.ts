import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import type { Tables } from '@/src/lib/supabase/database.types';

/**
 * #765 — facts for the monthly management pack (ADR-0076). One SECURITY INVOKER RPC: RLS scopes the org,
 * the server normalises every amount to NET of tax and buckets invoices by `invoice_date` month. The time
 * series is derived client-side by `buildManagementPack` (src/lib/reports/managementPack.ts).
 */

/** First-of-month ISO dates (`YYYY-MM-01`). Omitted → server default (org timezone, FR-MMP-002). */
export interface ManagementPackRange {
  from?: string | null;
  to?: string | null;
}

export interface PackFactsProject {
  id: string;
  name: string;
  pmo_project_number: string | null;
  code: string | null;
  status: string;
  currency: string;
  /** Contract value NET of tax (0197's formula, computed server-side). */
  contract_net: number;
  start_date: string | null;
  end_date: string | null;
  project_manager_id: string | null;
  client_name: string | null;
  /** Manager's full name; null with no manager or when RLS hides the profile. Absent on a pre-3019 server. */
  project_manager_name?: string | null;
  /**
   * On an on-hand status and not archived (the Contract on hand set). The pack also returns projects
   * only because they were billed in the window; those carry false. Left to bill counts only true.
   */
  on_hand: boolean;
}

/**
 * Derived from the view the RPC reads (0250 §8), so a change to it reaches the typechecker. A view's columns
 * are all nullable to the generated types; the RPC drops rows with a null `net` (0251) and groups on the
 * invoice currency, so those two are narrowed here and `month`/`invoice_count` are the RPC's own aggregates.
 */
export type PackFactsInvoiced = Pick<Tables<'sales_invoice_work_billed'>, 'project_id'> & {
  currency: NonNullable<Tables<'sales_invoice_work_billed'>['currency']>;
  month: string;
  net: NonNullable<Tables<'sales_invoice_work_billed'>['net']>;
  invoice_count: number;
  /** 3111: the Other billing inside `net` and `invoice_count`. It is revenue but does not use up the contract. Absent on an older server. */
  other_net?: number;
  other_count?: number;
};

/** The RPC groups pre-range facts by project and currency, like invoiced but without month. Reusing the derived
 * type keeps the shared view's deliberate currency/net narrowing aligned across both aggregates. */
export type PackFactsInvoicedBefore = Omit<PackFactsInvoiced, 'month'>;

/** Billed work before the range on projects the pack does not list (closed or archived), per currency. */
export interface PackFactsInvoicedHistory {
  currency: string;
  net: number;
  invoice_count: number;
}

/** Dated work invoices with no net (no amount yet), per currency and month, through the as-at month. */
export interface PackFactsUnpriced {
  currency: string;
  month: string;
  invoice_count: number;
}

/** 3122: the same invoices with their project (null = no project), for the projects that the pack lists. */
export interface PackFactsUnpricedByProject extends PackFactsUnpriced {
  project_id: string | null;
}

export interface PackFactsProgress {
  project_id: string;
  month: string;
  pct_complete: number;
  entered_at: string;
  entered_by_name: string | null;
}

/** 0810: per-line earned value (net, in the project currency) as at the end of `month`, for projects with contract lines. */
export interface PackFactsEarned {
  project_id: string;
  month: string;
  earned_value: number;
}

/** 3019: submitted invoices per project and currency (`''` for no currency; null project = unassigned), paired ERP copies excluded. */
export interface PackFactsInvoiceCount {
  project_id: string | null;
  currency: string;
  invoice_count: number;
}

export interface ManagementPackFacts {
  from: string;
  to: string;
  timezone: string;
  org_currency: string;
  undated_invoice_count: number;
  projects: PackFactsProject[];
  invoiced: PackFactsInvoiced[];
  invoiced_before: PackFactsInvoicedBefore[];
  progress: PackFactsProgress[];
  /** Absent on a pre-0810 server; treated as no contract-line projects. */
  earned?: PackFactsEarned[];
  /** Absent on a pre-0908 server; treated as none. */
  invoiced_history?: PackFactsInvoicedHistory[];
  /** Absent on a pre-0908 server; treated as none. */
  unpriced?: PackFactsUnpriced[];
  /** Absent on a pre-3122 server; a project row then cannot say that its invoiced figure is unknown. */
  unpriced_by_project?: PackFactsUnpricedByProject[];
  /** Absent on a pre-3019 server; the page then shows invoice counts as unavailable. */
  invoice_counts?: PackFactsInvoiceCount[];
}

export interface ProjectProgressInput {
  projectId: string;
  /** `YYYY-MM-01`; the server also normalises any day to the first. */
  month: string;
  pctComplete: number;
  note: string | null;
}

const ARRAY_KEYS = ['projects', 'invoiced', 'invoiced_before', 'progress'] as const;

/** Narrow the RPC's jsonb to the facts shape. A malformed body is an error, never an empty pack. */
export function parseManagementPackFacts(data: unknown): ManagementPackFacts {
  const d = data as Partial<ManagementPackFacts> | null;
  const beforeFacts = d != null && typeof d === 'object' ? d.invoiced_before : undefined;
  const beforeCountsValid = Array.isArray(beforeFacts) && beforeFacts.every((fact: unknown) => {
    if (fact === null || typeof fact !== 'object' || Array.isArray(fact)) return false;
    const invoiceCount = (fact as Record<string, unknown>).invoice_count;
    return typeof invoiceCount === 'number' && Number.isFinite(invoiceCount) && Number.isInteger(invoiceCount) && invoiceCount >= 0;
  });
  const ok =
    d != null &&
    typeof d === 'object' &&
    typeof d.from === 'string' &&
    typeof d.to === 'string' &&
    typeof d.timezone === 'string' &&
    typeof d.org_currency === 'string' &&
    typeof d.undated_invoice_count === 'number' &&
    ARRAY_KEYS.every((k) => Array.isArray(d[k])) &&
    beforeCountsValid;
  if (!ok) throw new AppError('The management pack response was malformed', 'pack-malformed');
  return d as ManagementPackFacts;
}

export async function getManagementPackFacts(range: ManagementPackRange = {}): Promise<ManagementPackFacts> {
  const args: { p_from?: string; p_to?: string } = {};
  if (range.from) args.p_from = range.from;
  if (range.to) args.p_to = range.to;
  const { data, error } = await supabase.rpc('get_management_pack', args);
  if (error) throw toAppError(error);
  return parseManagementPackFacts(data);
}

export async function recordProjectProgress(input: ProjectProgressInput): Promise<void> {
  const args: { p_project_id: string; p_month: string; p_pct_complete: number; p_note?: string } = {
    p_project_id: input.projectId,
    p_month: input.month,
    p_pct_complete: input.pctComplete,
  };
  const note = input.note?.trim();
  if (note) args.p_note = note;
  const { error } = await supabase.rpc('record_project_progress', args);
  if (error) throw toAppError(error);
}

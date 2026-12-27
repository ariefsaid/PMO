import { toAppError } from '@/src/lib/appError';
import { supabase } from '@/src/lib/supabase/client';
import { BY_IDS_CHUNK } from './limits';
import type { Tables } from '@/src/lib/supabase/database.types';

/**
 * The full opportunity row for the detail page (Director decision 2). Selects
 * directly from `projects` — snake_case, consumed as the DB shape (no
 * `as unknown as` camelCase bridge). org_id is NEVER sent: RLS
 * (org_id = auth_org_id()) scopes the read. Surfaces both project identifiers, the PM join,
 * `customer_contract_ref`, `contract_date`, `decided_at` that the pipeline RPC
 * does not project.
 */
/**
 * ⚑ THE COLUMN LIST IS THE CONTRACT, so it is data rather than a string literal — `AC-SP-210`
 * asserts it covers every field `pages/project-detail/**` reads off the record.
 *
 * **Why that gate exists.** The active-projects query is `select('*')`; this one is an explicit
 * list. Any column the detail page formats that is named there and not here reaches the PRE-WIN
 * lens as `undefined` while the on-hand lens looks perfect. That has now shipped twice on this one
 * path — the unqualified `profiles` embed (see below), and `currency`, whose absence made
 * `formatCurrency(contract, project.currency)` throw inside `ProjectDetailHeader` and took the
 * whole page down behind the error boundary. Neither was visible to a mocked unit test (the mock returns whatever the
 * test hands it). The compiler now checks every name in the select (see `Joined`).
 *
 * `budget` / `spent` are deliberately absent: a pre-win record has neither, and `ProjectDetail`
 * defaults them to 0.
 */
export const OPPORTUNITY_COLUMNS = [
  'id',
  'name',
  'short_name',
  'code',
  'pmo_project_number',
  'status',
  'client_id',
  'project_manager_id',
  'end_client_id',
  'service_line', 'sector', 'location', 'award_type', 'bidding_entity',
  'contract_value',
  // The money-shape columns. `currency` is required by every formatCurrency call on the header;
  // the tax trio travels with it so the contract figure keeps its basis (OD-TAX-1 — a money value
  // whose inclusive/exclusive status is unknown cannot be disambiguated later).
  'currency',
  'tax_treatment',
  'tax_amount',
  'tax_rate',
  'tax_base_numerator',
  'tax_base_denominator',
  'customer_contract_ref',
  'contract_date',
  'decided_at',
  'start_date',
  'end_date',
] as const;

export type OpportunityRow = Pick<
  Tables<'projects'>,
  (typeof OPPORTUNITY_COLUMNS)[number]
> & {
  client: { name: string; short_name?: string | null } | null;
  /** The end customer, when set (#758) — nullable like client. */
  end_client: { name: string; short_name?: string | null } | null;
  pm: { full_name: string } | null;
};

/** The column list as one literal text type, so the generated types check every name in it. */
type Joined<T extends readonly string[]> = T extends readonly [infer A extends string, ...infer Rest extends readonly string[]]
  ? Rest extends readonly [] ? A : `${A}, ${Joined<Rest>}`
  : '';

// ⚑ Constraint-qualified: `projects` now has TWO FKs to `companies` (client_id + end_client_id,
// migration 0223) and TWO to `profiles` (project_manager_id + contract_value_set_by), and
// PostgREST rejects an ambiguous embed. This is the PRE-WIN fallback path, so leaving any of
// these unqualified breaks the canonical detail route for every pipeline record.
const SELECT = `${OPPORTUNITY_COLUMNS.join(', ') as Joined<typeof OPPORTUNITY_COLUMNS>}, client:companies!projects_client_id_fkey(name, short_name), end_client:companies!projects_end_client_id_fkey(name, short_name), pm:profiles!projects_project_manager_id_fkey(full_name)` as const;

/** Fetch one opportunity by id, or null when absent / not visible to the caller. */
export async function getOpportunity(id: string): Promise<OpportunityRow | null> {
  const { data, error } = await supabase
    .from('projects')
    .select(SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throw toAppError(error);
  return (data as OpportunityRow) ?? null;
}

/** Opportunities readable by the caller among `ids`; inaccessible ids are simply absent. Reads in chunks. */
export async function getOpportunitiesByIds(ids: readonly string[]): Promise<OpportunityRow[]> {
  const unique = [...new Set(ids)];
  const out: OpportunityRow[] = [];
  for (let i = 0; i < unique.length; i += BY_IDS_CHUNK) {
    const { data, error } = await supabase.from('projects').select(SELECT).in('id', unique.slice(i, i + BY_IDS_CHUNK));
    if (error) throw toAppError(error);
    out.push(...((data as OpportunityRow[]) ?? []));
  }
  return out;
}

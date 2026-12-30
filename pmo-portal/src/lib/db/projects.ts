import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { rankSearchRows, searchWordFilters } from '@/src/lib/searchWords';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import { assertWritableCurrency } from '@/src/lib/currencyWrite';
import { updateFromOpened } from './openedWrite';
import type { Tables, TablesUpdate } from '@/src/lib/supabase/database.types';
import { ON_HAND_STATUSES, INTERNAL_STATUSES } from './projectTransitions';
import type { TaxTreatment } from './procurementLifecycle';
import type { ProjectClassification } from '../projectClassification';

// #513: `TaxTreatment` is the ONE two-value domain shared by every table that carries the four tax
// columns (`procurement_invoices` 0196, `sales_invoices`/`work_orders` 0187/0188, and now `projects`
// 0197). Re-exported rather than re-declared — a second copy is a second thing to keep in step with
// the CHECK constraint.
export type { TaxTreatment };

/**
 * The active Projects (delivery) list partition (Model B, ADR-0020): on-hand ∪ internal.
 * A pre-win pipeline/lost record is NOT here — it lives in the Sales Pipeline — so the two
 * lists are disjoint stage partitions of the one `projects` table. `listProjects()` defaults
 * to this scope; a caller wanting a specific status (e.g. a future "Lost" filter) passes
 * `params.status` to override.
 */
export const ACTIVE_PROJECT_STATUSES: readonly ProjectStatus[] = [
  ...ON_HAND_STATUSES,
  ...INTERNAL_STATUSES,
] as ProjectStatus[];

export type ProjectRow = Tables<'projects'>;

export interface ProjectVatEditability {
  eligible: boolean;
  reason: 'vat-live-invoice' | 'vat-command-pending' | null;
  hasInvoices: boolean;
}

export async function getProjectVatEditability(id: string): Promise<ProjectVatEditability> {
  const { data: raw, error } = await supabase.rpc('get_project_vat_editability', { p_id: id });
  if (error) throwWrite(error as PostgrestErrorLike);
  const data = raw as Partial<ProjectVatEditability> | null;
  if (!data || typeof data.eligible !== 'boolean' || typeof data.hasInvoices !== 'boolean'
      || ![null, 'vat-live-invoice', 'vat-command-pending'].includes(data.reason as string | null)) {
    throw new Error('Project VAT editability is unavailable');
  }
  return data as ProjectVatEditability;
}
export type ProjectStatus = ProjectRow['status'];

/** A project row with client + PM names resolved in SQL (kills render-time .find(), F-7). */
export type ProjectWithRefs = ProjectRow & {
  client: { name: string; short_name?: string | null } | null;
  /** The end customer, when set (#758) — a nullable FK resolved by name in SQL. */
  end_client: { name: string; short_name?: string | null } | null;
  pm: { full_name: string } | null;
  /** #3708: who last set the contract value, read with one project only: it names the person a waiting value waits on. */
  value_author?: { full_name: string } | null;
};

// ⚑ The `profiles` embed MUST name its constraint. `projects` has had TWO foreign keys to
// `profiles` since 0177 added `contract_value_set_by` (the money-SoD witness) alongside
// `project_manager_id`, and PostgREST refuses an ambiguous embed rather than guessing — so the
// unqualified `pm:profiles(full_name)` this used to be turned EVERY projects query into an error.
// Not a slow page: 'Projects could not be loaded.'. 19 e2e specs went red across projects, tasks,
// timesheets, documents, kanban and the pipeline, because they all list projects somewhere.
//
// ADDING A FOREIGN KEY IS A BREAKING CHANGE TO EVERY UNQUALIFIED EMBED OF ITS TARGET. Nothing
// below e2e can catch it: unit tests mock the Supabase client so the embed string is never
// resolved against a real schema, and pgTAP tests SQL rather than PostgREST. `projects` now has
// TWO FKs to `companies` (client_id + end_client_id, migration 0223) and TWO to `profiles`, so
// EVERY company embed here MUST be FK-qualified or PostgREST returns PGRST201. The guard in
// supabase/tests asserts the schema stays multi-FK for both pairs (AC-EMBED-001/002/003).
const SELECT =
  '*, client:companies!projects_client_id_fkey(name, short_name), end_client:companies!projects_end_client_id_fkey(name, short_name), pm:profiles!projects_project_manager_id_fkey(full_name)';

/** Shape of a PostgREST/Postgres error we surface (only the fields we read). */
interface PostgrestErrorLike {
  message: string;
  code?: string;
  details?: string;
}

/** Re-throws an `AppError` preserving the Postgres error `code` for `classifyMutationError`. */
function throwWrite(error: PostgrestErrorLike): never {
  throw toAppError(error);
}

/**
 * The only two statuses a project/opportunity may be CREATED in, unless it is recorded as already won
 * (`RECORDED_WON_STATUSES` below, #3708) (Director decision,
 * crud-components §9.1): a sales `Leads` opportunity or an `Internal Project`. An
 * on-hand/won project is reached ONLY via the `transition_project` win path — never
 * created directly — so the state-machine seam stays intact. Used by the create form
 * options and re-checked in `createProject` before any insert.
 *
 * WHERE THE RULE IS ENFORCED (migration 0173, docs/specs/project-create-sod.spec.md): in the
 * DATABASE — a BEFORE INSERT trigger on `public.projects` rejects a non-origination status, and
 * `authenticated` holds no INSERT privilege on `decided_at`/`customer_contract_ref`/
 * `contract_date`. That is the authority. Until 0173 this docstring claimed the TypeScript check
 * below was "defence in depth"; it was not — the DB had no guard at all, so a check running in the
 * browser in front of a public PostgREST endpoint was the ONLY defence, and one `curl` bypassed it
 * (a PM could create a project already won, at any contract value, with a forged decision date, and
 * no audit row). The check below is now what it always should have been: a UX fast-path that fails
 * before the round trip and with a better sentence than the backend's, never the enforcement layer.
 */
export const PROJECT_ORIGINATION_STATUSES: readonly ProjectStatus[] = [
  'Leads',
  'Internal Project',
];

/**
 * #3708: the two first statuses of a project recorded as already won (a contract signed before PMO). This is the one
 * exception to the rule above, and the database holds it: the same trigger (3047) accepts a won status only together
 * with `recorded_as_won`, a contract reference and a contract date that is not in the future.
 */
export const RECORDED_WON_STATUSES: readonly ProjectStatus[] = ['Won, Pending KoM', 'Ongoing Project'];

/**
 * The tax facts a STATED contract value must carry (#513, migration 0197).
 *
 * Snake_case, unlike the camelCase `SetProjectContractValueInput` below, because these members are
 * inserted as COLUMNS by `createProject` (like its `client_id`/`contract_value` neighbours), where
 * the RPC input names PARAMETERS. Same four facts, two writers, each named after what it writes.
 */
export interface ProjectContractTaxColumns {
  /** Does `contract_value` already include `tax_amount`? Not inferable later — state it. */
  tax_treatment: TaxTreatment;
  /** Total tax on the contract value, in the project's currency. 0 = no tax; never "unknown". */
  tax_amount: number;
  /** Authored tax percentage (e.g. 11 for PPN 11%). null = not recorded — never 0%. */
  tax_rate?: number | null;
  tax_base_numerator?: number;
  tax_base_denominator?: number;
  /** ERPNext taxes-and-charges template name; absent for a standalone org. */
  tax_template?: string | null;
}

/** The create-form fields that have nothing to do with the contract value. */
interface CreateProjectBase extends ProjectClassification {
  name: string;
  /** Optional display identity; contractual `name` remains required. */
  short_name?: string | null;
  /** An origination status (Leads / Internal Project), or a `RECORDED_WON_STATUSES` one together with `won`. */
  status: ProjectStatus;
  /** #3708: the project was already won before PMO was in use. */
  won?: { customer_contract_ref: string; contract_date: string };
  /** Optional, separately supplied Client Project Code (OD-ID-1). */
  code?: string | null;
  /** Editable PMO proposal; omitted writers use the database minting fallback. */
  pmo_project_number?: string;
  client_id: string | null;
  /** The end customer, nullable (#758) — the company the work is ultimately for. Optional because
   *  the import descriptor (src/lib/import/*, out of scope for #758) builds `CreateProjectInput`
   *  without it; the create form supplies it explicitly (undefined → not sent → NULL). */
  end_client_id?: string | null;
  project_manager_id: string | null;
  /** DD-R1125-15: reads this project's money as its manager does. Omitted leaves it unset. */
  deputy_manager_id?: string | null;
  /** #1794: a currency chosen for this project. Omitted, the database applies the organisation's default. */
  currency?: string;
  start_date: string | null;
  end_date: string | null;
}

/**
 * The fields a create-deal form supplies. org_id is NEVER among them — RLS stamps it.
 *
 * #513 — WHY THIS IS A UNION rather than four more required members. `createProject` INSERTs
 * straight into `projects`, so it meets 0197's constraint head-on:
 *
 *     check (contract_value = 0 or (tax_treatment is not null and tax_amount is not null))
 *
 * "You may not record a contract value without saying what it means." That is a CONDITIONAL rule,
 * and the type mirrors it exactly: the literal-`0` branch needs no basis (a lead, an internal
 * project, anything pre-win states nothing and is asked nothing), and every other branch requires
 * one. Four flat required members would have been the easy shape and the wrong one — it would force
 * a tax treatment onto a row with no value to describe, which is not a fact, it is ceremony, and it
 * is what the migration header explicitly refused for the DB.
 *
 * The safety property falls out of TypeScript's own rules and is the whole point: a `contract_value`
 * whose type is plain `number` (a parsed form field, a spreadsheet cell — anything not provably 0 at
 * compile time) does NOT match the `0` branch, so it MUST supply the basis or fail `tsc`. Only a
 * literal `0` is exempt. A caller can never send a non-zero value with no basis and have it compile,
 * which is the P0001/23514 that would otherwise land in front of a user mid-import.
 *
 * ⚑ The zero branch carries `Partial<ProjectContractTaxColumns>` rather than nothing, and that is
 * load-bearing in two ways, neither of them a loosening: stating a basis at 0 is legal (net and
 * gross are the same number there, so it cannot be wrong), and `keyof` a union is the INTERSECTION
 * of its members' keys — without the optional members the tax columns would vanish from
 * `keyof CreateProjectInput` and the import descriptor could not name them as fields.
 */
export type CreateProjectInput = CreateProjectBase &
  (
    | ({ contract_value: 0 } & Partial<ProjectContractTaxColumns>)
    | ({ contract_value: number } & ProjectContractTaxColumns)
  );

/** The editable header fields (name/code/client/PM/dates). NOT contract_value (SoD) / status (RPC). */
export interface ProjectHeaderInput extends ProjectClassification {
  name: string;
  /** Omitted preserves the existing alias; null/blank clears it. */
  short_name?: string | null;
  code: string | null;
  client_id: string | null;
  /** The end customer, nullable (#758) — editable alongside the client. */
  end_client_id?: string | null;
  project_manager_id: string | null;
  /** DD-R1125-15: the project's deputy project manager; omitted preserves it. */
  deputy_manager_id?: string | null;
  start_date: string | null;
  end_date: string | null;
  /** #1275: the client's default tax article for this project's receipts (pre-fill only). Omitted preserves it. */
  receipt_withholding_article?: 'pph23' | 'pph4_2' | null;
}

/**
 * List projects for the caller's org. org_id is NEVER sent — RLS (org_id = auth_org_id())
 * scopes rows (FR-DAL-004).
 *
 * Model B (ADR-0020): by default the list is the ACTIVE Projects partition (on-hand ∪
 * internal) — a single `.in('status', [...])` filter — so a pre-win pipeline/lost deal is
 * NOT in the active Projects list (it lives in the Sales Pipeline). A caller wanting a
 * specific status (e.g. a future "Lost" filter) passes `params.status` to override the
 * default partition with a precise `.eq('status', …)`. Every default and explicit status
 * scope is live-only via `.is('archived_at', null)`; explicit id and client-history reads
 * use their separate functions and retain their own archive semantics.
 *
 * ⚑ #1774 — this is the WHOLE project table's active scope, so it pages (`fetchAllPages`):
 * PostgREST truncates at 1,000 rows silently, and an org with more than 1,000 live projects
 * would have shown a short list with no error. Paging needs a TOTAL order, so the rows come
 * back ordered by `id` (nothing depended on the previous, unspecified order).
 */
export async function listProjects(
  params?: { status?: ProjectRow['status']; statuses?: ProjectRow['status'][]; pmId?: string },
  client: typeof supabase = supabase,
  orgId?: string,
): Promise<ProjectWithRefs[]> {
  const data = await fetchAllPages<ProjectWithRefs>((from, to) => {
    // `any` is a localized escape hatch: PostgREST's TypeScript builder types
    // make it difficult to accumulate `.eq()`/`.in()` chains conditionally without
    // widening the type here. The pattern is intentional and contained — do not
    // propagate `any` beyond this function.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = client.from('projects').select(SELECT);
    if (orgId) q = q.eq('org_id', orgId);
    if (params?.statuses?.length) {
      // Multi-status override (e.g. the Lost column = Loss Tender + Declined, #774).
      q = q.in('status', params.statuses as string[]);
    } else if (params?.status) {
      // Explicit override → a precise single-status filter (e.g. the Lost partition).
      q = q.eq('status', params.status);
    } else {
      // Default → the active Projects partition (on-hand ∪ internal), disjoint from the pipeline.
      q = q.in('status', ACTIVE_PROJECT_STATUSES as string[]);
    }
    q = q.is('archived_at', null);
    if (params?.pmId) q = q.eq('project_manager_id', params.pmId);
    return q.order('id', { ascending: true }).range(from, to);
  });
  return data;
}

/** The columns a project picker reads; no joins. Currency and tax basis serve the work-order create picker (#3350). */
export type ProjectPickerOption = Pick<ProjectRow, 'id' | 'name' | 'short_name' | 'code' | 'status' | 'project_manager_id'
  | 'currency' | 'tax_treatment' | 'tax_rate' | 'tax_base_numerator' | 'tax_base_denominator'>;
const PROJECT_PICKER_COLUMNS = 'id,name,short_name,code,status,project_manager_id,currency,tax_treatment,tax_rate,tax_base_numerator,tax_base_denominator';

/**
 * Picker read: the same rows as `listProjects()` (active partition, unarchived, ordered by `id`
 * for total-order paging, #1774) but only the columns pickers use and none of the three joins.
 */
export async function listProjectPickerOptions(client: typeof supabase = supabase): Promise<ProjectPickerOption[]> {
  return fetchAllPages<ProjectPickerOption>((from, to) =>
    client
      .from('projects')
      .select(PROJECT_PICKER_COLUMNS)
      .in('status', ACTIVE_PROJECT_STATUSES)
      .is('archived_at', null)
      .order('id', { ascending: true })
      .range(from, to),
  );
}

/** One type-ahead page of a project picker; small so each keystroke reads a bounded page, never the catalogue. */
export const PROJECT_SEARCH_PAGE_SIZE = 25;

/**
 * Server-searched, paged project picker read (#3553): the same active, unarchived scope as
 * `listProjectPickerOptions`, narrowed on the SERVER by name, short name or code before the range, so a
 * match beyond page one is found without downloading the list. Order is name then id (a total order, so an
 * OFFSET page cannot repeat or skip a row). One extra row is read to learn `hasMore` without a count.
 * RLS decides which projects are readable; a read error throws and is never an empty page.
 */
export async function searchProjectPickerOptions(
  input: { query: string; offset: number; statuses?: readonly ProjectStatus[]; anyStage?: boolean },
  client: typeof supabase = supabase,
): Promise<{ rows: ProjectPickerOption[]; hasMore: boolean }> {
  const term = input.query.trim();
  // `anyStage` keeps a picker whose original source was the whole project identity list (every stage, archived too).
  let q = client.from('projects').select(PROJECT_PICKER_COLUMNS);
  if (!input.anyStage) q = q.in('status', input.statuses?.length ? input.statuses : ACTIVE_PROJECT_STATUSES).is('archived_at', null);
  // #3581: every typed word must match the name, short name or code ("kemang tower" finds "Kemang Office Tower").
  for (const filter of searchWordFilters(term, ['name', 'short_name', 'code'])) q = q.or(filter);
  const { data, error } = await q.order('name', { ascending: true }).order('id', { ascending: true })
    .range(input.offset, input.offset + PROJECT_SEARCH_PAGE_SIZE);
  if (error) throw toAppError(error);
  const rows = (data ?? []) as ProjectPickerOption[];
  const page = rankSearchRows(rows.slice(0, PROJECT_SEARCH_PAGE_SIZE), term, (r) => r.code, (r) => [r.name, r.short_name]);
  return { rows: page, hasMore: rows.length > PROJECT_SEARCH_PAGE_SIZE };
}

/** What a closed picker needs to name a project it was handed by id: no code, status or joins. */
export type ProjectIdentity = Pick<ProjectRow, 'id' | 'name' | 'short_name' | 'project_manager_id'>;

/**
 * Display identities of the named projects only (a saved choice, or the sites a few warehouses point to): one
 * `in` read, bounded by the ids asked for and capped at 100 of them. No stage or archive filter, so a closed or
 * archived project a record still points to keeps its name; RLS decides readability, and an id the reader cannot
 * read is simply absent from the answer. A read error throws and is never an empty answer.
 */
export async function listProjectIdentitiesByIds(ids: readonly string[], client: typeof supabase = supabase): Promise<ProjectIdentity[]> {
  const unique = [...new Set(ids)].slice(0, 100);
  if (unique.length === 0) return [];
  const { data, error } = await client.from('projects').select('id,name,short_name,project_manager_id').in('id', unique).limit(unique.length);
  if (error) throw toAppError(error);
  return (data ?? []) as ProjectIdentity[];
}

/**
 * Every project's id + name, at ANY stage (on-hand, internal, pipeline or lost) — the
 * cross-org identity lookup behind record search and the pipeline's project labels.
 *
 * ⚑ #1774 — the whole table, so it pages: the 1,000-row response cap would otherwise cut
 * the identity map short and make existing projects look unknown. Ordered by `id` so the
 * scan is total (the previous read had no order at all).
 */
export async function listProjectIdentity(): Promise<Array<Pick<ProjectRow, 'id' | 'name' | 'client_id'>>> {
  return fetchAllPages<Pick<ProjectRow, 'id' | 'name' | 'client_id'>>((from, to) =>
    supabase.from('projects').select('id,name,client_id').order('id', { ascending: true }).range(from, to),
  );
}

/** Read only project numbers for an explicit dashboard card set in one request. */
export async function listProjectNumbers(ids: readonly string[]): Promise<Array<Pick<ProjectRow, 'id' | 'pmo_project_number'>>> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return [];
  const { data, error } = await supabase
    .from('projects')
    .select('id,pmo_project_number')
    .in('id', uniqueIds)
    .limit(uniqueIds.length);
  if (error) throw toAppError(error);
  return (data ?? []) as Array<Pick<ProjectRow, 'id' | 'pmo_project_number'>>;
}

export async function getProject(id: string, client: typeof supabase = supabase, orgId?: string): Promise<ProjectWithRefs | null> {
  const query = client.from('projects').select(`${SELECT}, value_author:profiles!projects_contract_value_set_by_fkey(full_name)`).eq('id', id);
  const { data, error } = await (orgId ? query.eq('org_id', orgId) : query).maybeSingle();
  if (error) throw toAppError(error);
  return (data as ProjectWithRefs) ?? null;
}

/**
 * Create a new opportunity (AC-PRJ-003). org_id is NEVER sent — the column default +
 * the `projects_write` WITH CHECK (org_id = auth_org_id() AND role in the 4 write-roles)
 * are the authority. The origination status is constrained to Leads / Internal Project
 * (an on-hand/won project is reached only via `transition_project`); the check below is a
 * UX fast-path that fails before the round trip with a better sentence than the backend's —
 * the ENFORCEMENT is migration 0173's BEFORE INSERT trigger + the narrowed column-level
 * INSERT grant, which also stop the same request made outside this function. See the
 * PROJECT_ORIGINATION_STATUSES docstring. Returns the new row. Throws an `AppError` (code
 * preserved, e.g. `42501` when a non-write-role is denied) on failure.
 */
export async function createProject(input: CreateProjectInput): Promise<ProjectRow> {
  if (!(input.won ? RECORDED_WON_STATUSES : PROJECT_ORIGINATION_STATUSES).includes(input.status)) {
    throw new AppError(
      `Invalid origination status "${input.status}". A project can only be created as a Lead or an Internal Project; an on-hand project is reached by winning a deal.`,
      'P0001',
    );
  }
  if (input.currency !== undefined) assertWritableCurrency(input.currency);
  // #513: the basis travels WITH the value or not at all. The `in` narrowing is what the union
  // (see CreateProjectInput) buys us — a non-zero value cannot reach here without one, so there is
  // no `?? 'exclusive'` to write and no P0001 to hit. 0197 grants INSERT on all four columns.
  const tax =
    input.tax_treatment !== undefined && input.tax_amount !== undefined
      ? {
          tax_treatment: input.tax_treatment,
          tax_amount: input.tax_amount,
          tax_rate: input.tax_rate ?? null,
          tax_template: input.tax_template ?? null,
          ...(input.tax_base_numerator !== undefined ? { tax_base_numerator: input.tax_base_numerator } : {}),
          ...(input.tax_base_denominator !== undefined ? { tax_base_denominator: input.tax_base_denominator } : {}),
        }
      : {};
  const { data, error } = await supabase
    .from('projects')
    .insert({
      name: input.name,
      ...(input.short_name !== undefined ? { short_name: input.short_name?.trim() || null } : {}),
      status: input.status,
      ...(input.won ? { recorded_as_won: true, ...input.won } : {}),
      ...(input.code !== undefined ? { code: input.code } : {}),
      ...(input.pmo_project_number !== undefined ? { pmo_project_number: input.pmo_project_number } : {}),
      client_id: input.client_id,
      end_client_id: input.end_client_id,
      project_manager_id: input.project_manager_id,
      ...(input.deputy_manager_id !== undefined ? { deputy_manager_id: input.deputy_manager_id } : {}),
      contract_value: input.contract_value,
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      start_date: input.start_date,
      end_date: input.end_date,
      ...(input.service_line !== undefined ? { service_line: input.service_line } : {}),
      ...(input.sector !== undefined ? { sector: input.sector } : {}),
      ...(input.location !== undefined ? { location: input.location } : {}),
      ...(input.award_type !== undefined ? { award_type: input.award_type } : {}),
      ...(input.bidding_entity !== undefined ? { bidding_entity: input.bidding_entity } : {}),
      ...tax,
    })
    .select()
    .single();
  if (error) throwWrite(error);
  return data as ProjectRow;
}

/**
 * List projects for a given client company (AC-IFW-COMPANY-01). Returns all projects where
 * `client_id = clientId`, across all statuses (pipeline + delivery), so the company record
 * shows the full work history. org_id is NEVER sent — RLS (projects_select: org_id =
 * auth_org_id()) scopes rows. No new RLS or migration — the existing select policy covers this.
 */
/** Propose a PMO-owned number for a selected client; the RPC derives org and actor from the JWT. */
export async function proposeProjectNumber(clientId: string): Promise<string> {
  const { data, error } = await supabase.rpc('propose_project_number', { p_client_id: clientId });
  if (error) throwWrite(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new AppError('The project number service returned no proposal. Try again.', 'P0001');
  }
  return data;
}

export async function listProjectsByClient(clientId: string): Promise<ProjectWithRefs[]> {
  const { data, error } = await supabase
    .from('projects')
    .select(SELECT)
    .eq('client_id', clientId);
  if (error) throw toAppError(error);
  return (data ?? []) as ProjectWithRefs[];
}

/**
 * Update a project's HEADER fields (name/code/client/PM/dates) by id (AC-PRJ-004). org_id
 * is NEVER sent — `projects_write` scopes the update to the caller's org and gates the role.
 * Deliberately excludes `contract_value` (SoD-gated → `setProjectContractValue` RPC) and the
 * RPC-only `status`/`decided_at`/`customer_contract_ref`/`contract_date` columns (0008 grant).
 * Throws an `AppError` (code preserved) on failure.
 */
export async function updateProjectHeader(id: string, input: ProjectHeaderInput, opened?: Partial<ProjectHeaderInput>): Promise<void> {
  await updateFromOpened({
    id, opened, notFound: 'Project not found or you do not have permission to edit it.',
    write: (patch) => supabase.from('projects').update(patch as TablesUpdate<'projects'>),
    read: (columns, rowId) => supabase.from('projects').select(columns).eq('id', rowId).maybeSingle(),
    next: {
      name: input.name,
      ...(input.short_name !== undefined ? { short_name: input.short_name?.trim() || null } : {}),
      code: input.code,
      client_id: input.client_id,
      end_client_id: input.end_client_id,
      project_manager_id: input.project_manager_id,
      ...(input.deputy_manager_id !== undefined ? { deputy_manager_id: input.deputy_manager_id } : {}),
      start_date: input.start_date,
      end_date: input.end_date,
      ...(input.service_line !== undefined ? { service_line: input.service_line } : {}),
      ...(input.sector !== undefined ? { sector: input.sector } : {}),
      ...(input.location !== undefined ? { location: input.location } : {}),
      ...(input.award_type !== undefined ? { award_type: input.award_type } : {}),
      ...(input.bidding_entity !== undefined ? { bidding_entity: input.bidding_entity } : {}),
      ...(input.receipt_withholding_article !== undefined ? { receipt_withholding_article: input.receipt_withholding_article } : {}),
    },
  });
}

/** Update an open opportunity's independent % Get estimate. */
export async function updateProjectGetProbability(id: string, probability: number): Promise<void> {
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new Error('Get probability must be between 0 and 1.');
  }
  const { data, error } = await supabase
    .from('projects')
    .update({ get_probability: probability })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error as PostgrestErrorLike);
  assertWriteLanded(data, 'Project not found or you do not have permission to edit it.');
}

/** Update an open opportunity's per-project % Go override. */
export async function updateProjectGoProbability(id: string, probability: number): Promise<void> {
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new Error('Go probability must be between 0 and 1.');
  }
  const { data, error } = await supabase
    .from('projects')
    .update({ go_probability: probability })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error as PostgrestErrorLike);
  assertWriteLanded(data, 'Project not found or you do not have permission to edit it.');
}

/**
 * Soft-archive a project by stamping `archived_at` (AC-PRJ-005) so it drops out of the
 * default and explicit-status `listProjects` scopes via their `archived_at IS NULL` filter
 * (ADR-0018). org_id is NEVER sent — `projects_write` scopes the update; the `archived_at`
 * column UPDATE grant comes from 0012. Throws an `AppError` (code preserved).
 */
export async function archiveProject(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('projects')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Project not found or you do not have permission to archive it.');
}

/**
 * Hard-delete a project by id (AC-PRJ-007). org_id is NEVER sent — RLS scopes the row.
 * Throws an `AppError` (code preserved) so the caller can classify the toast.
 *
 * GATING NOTE (FE stricter than RLS — flagged, not a bug): the FE gate
 * `can('delete','project')` is Admin-only (rbac-visibility §K). The current server
 * `projects_write` policy (0002) is `FOR ALL` to the 4 write-roles, so it does NOT yet
 * restrict DELETE to Admin the way `companies_admin_delete` (0013) / `project_documents`
 * (0017) do. The FE hide is therefore the only Admin-only narrowing today — a deliberate
 * UI stricture, never the security boundary. The matching `projects_admin_delete`
 * restrictive policy + pgTAP are a SERVER gap to close (see report). A project that has
 * procurement requests or logged timesheet entries (FK RESTRICT) fails with 23503, which
 * the destructive confirm surfaces as a classified toast; budget/task/document children
 * cascade-delete (0001 `on delete cascade`). Archive (soft) stays the recommended path;
 * this hard delete is the irreversible escape hatch.
 */
export async function deleteProject(id: string): Promise<void> {
  const { data, error } = await supabase.from('projects').delete().eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Project not found or you do not have permission to delete it.');
}

/**
 * Set a project's `contract_value` through the SoD-scoped security-definer RPC (AC-PRJ-006,
 * ADR-0019). `contract_value` is removed from the direct-UPDATE column grant in 0014, so this
 * RPC is the SOLE writer of that column. The RPC re-asserts org + role + status: a PM may set
 * it while the project is pre-win; on a WON/on-hand project only Executive/Finance/Admin may
 * (segregation of duties). org_id is NEVER sent — the RPC re-derives org from auth context.
 * A rejection surfaces as an `AppError` preserving the Postgres code (`42501` SoD/role,
 * `P0001` illegal state, `P0002` not found) for `classifyMutationError`.
 */
export interface SetProjectContractValueInput {
  id: string;
  value: number;
  /** Does `value` already include `taxAmount`? Not inferable later — the caller must state it. */
  taxTreatment: TaxTreatment;
  /** Total tax on the contract value. 0 means "no tax"; it never means "unknown". */
  taxAmount: number;
  /** Authored tax percentage (e.g. 11 for PPN 11%). null/undefined = not recorded — never 0%. */
  taxRate?: number | null;
  taxBaseNumerator?: number;
  taxBaseDenominator?: number;
  /** ERPNext taxes-and-charges template name; absent for a standalone org. */
  taxTemplate?: string | null;
  /** OD-TAX-4: is the project subject to VAT (PPN)? Omit to leave it unchanged; only Finance/Admin may move it. */
  subjectToVat?: boolean;
}

/**
 * #513 (migration 0197). `taxTreatment` and `taxAmount` are REQUIRED members and the function takes
 * ONE object, exactly as #505 reshaped `createInvoice`: the RPC raises P0001 when either is missing,
 * so the type system MIRRORS THAT GATE and a caller that forgets one fails to compile instead of
 * failing in front of a user. Positional was no longer expressible anyway — TypeScript forbids a
 * required parameter after an optional one, and appending them as OPTIONAL trailing params would
 * have re-created exactly the omission this issue exists to make impossible.
 *
 * Unlike `createProject` there is no zero-value exemption here: 0197's RPC demands the basis on
 * EVERY set, including a set back to 0, because it is `contract_value`'s sole writer and a value
 * that moved while its treatment stayed behind would describe the OLD number.
 *
 * ⛔ Never give `taxTreatment` a default, a fallback, or a `?? 'exclusive'` on this path. A
 * silently-wrong marker is indistinguishable from a deliberate one, which is the defect itself.
 */
export async function setProjectContractValue(
  input: SetProjectContractValueInput,
): Promise<void> {
  const { error } = await supabase.rpc('set_project_contract_value', {
    p_id: input.id,
    p_value: input.value,
    // Sent unconditionally — required by the type, so there is no `?? undefined` to fall through
    // to the RPC's P0001 gate.
    p_tax_treatment: input.taxTreatment,
    p_tax_amount: input.taxAmount,
    p_tax_rate: input.taxRate ?? undefined,
    p_tax_template: input.taxTemplate ?? undefined,
    ...(input.taxBaseNumerator !== undefined ? { p_tax_base_numerator: input.taxBaseNumerator } : {}),
    ...(input.taxBaseDenominator !== undefined ? { p_tax_base_denominator: input.taxBaseDenominator } : {}),
    ...(input.subjectToVat !== undefined ? { p_subject_to_vat: input.subjectToVat } : {}),
  });
  if (error) throwWrite(error as PostgrestErrorLike);
}

/**
 * #3708: the second person confirms the contract value a Project Manager entered. `value` is the figure they read; the
 * database refuses when it is no longer the one on record, when they entered it, or when their role does not hold won values.
 */
export async function confirmProjectContractValue(id: string, value: number): Promise<void> {
  const { error } = await supabase.rpc('confirm_project_contract_value', { p_id: id, p_value: value });
  if (error) throwWrite(error as PostgrestErrorLike);
}

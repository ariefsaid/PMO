import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import { fetchAllRowsByKeyset } from '@/src/lib/pagedRead';
import type { Tables } from '@/src/lib/supabase/database.types';

/**
 * Org-owned work-order cost category catalogue (MP3.12, migration 3039).
 *
 * Reads return every row of the caller's organisation (live and archived) with a stable keyset
 * order. Writes go through the guarded Admin-only RPCs: the caller passes the exact observed
 * `updated_at` version; a stale version (`40001`) is surfaced, never refreshed and replayed.
 * org_id is never sent: RLS and the RPCs scope everything to the caller's organisation.
 */

export type WorkOrderCostCategory = Tables<'work_order_cost_categories'>;

export const WORK_ORDER_COST_CATEGORY_CODE_MAX = 20;
export const WORK_ORDER_COST_CATEGORY_NAME_MAX = 120;

export interface WorkOrderCostCategoryInput {
  code: string;
  name: string;
}

/** The exact observed version a guarded write must present. */
export type WorkOrderCostCategoryVersion = Pick<WorkOrderCostCategory, 'id' | 'updated_at'>;

const CATEGORY_COLUMNS = 'id, org_id, code, name, archived_at, created_at, updated_at';

function isCategoryRow(value: unknown): value is WorkOrderCostCategory {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && row.id !== ''
    && typeof row.org_id === 'string' && row.org_id !== ''
    && typeof row.code === 'string'
    && typeof row.name === 'string'
    && (row.archived_at === null || typeof row.archived_at === 'string')
    && typeof row.created_at === 'string'
    && typeof row.updated_at === 'string';
}

function requireRow(data: unknown): WorkOrderCostCategory {
  if (!isCategoryRow(data)) throw new AppError('the server returned an invalid work order cost category');
  return data;
}

function requireVersion(current: WorkOrderCostCategoryVersion | null | undefined): WorkOrderCostCategoryVersion {
  if (!current || typeof current.id !== 'string' || current.id === ''
    || typeof current.updated_at !== 'string' || current.updated_at === '') {
    throw new AppError('work order cost category id and exact updated_at version are required', '22023');
  }
  return current;
}

/** Every category of the caller's organisation, live and archived, sorted by name then code then id. */
export async function listWorkOrderCostCategories(): Promise<WorkOrderCostCategory[]> {
  const rows = await fetchAllRowsByKeyset<WorkOrderCostCategory>(async (afterId, limit) => {
    let q = supabase
      .from('work_order_cost_categories')
      .select(CATEGORY_COLUMNS)
      .order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    return q.limit(limit) as unknown as PromiseLike<{ data: WorkOrderCostCategory[] | null; error: { message: string; code?: string } | null }>;
  });
  return rows
    .map(requireRow)
    .sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
}

/** Admin-only create. The database trims, assigns org_id and returns the full row. */
export async function createWorkOrderCostCategory(input: WorkOrderCostCategoryInput): Promise<WorkOrderCostCategory> {
  const { data, error } = await supabase.rpc('create_work_order_cost_category', {
    p_code: input.code,
    p_name: input.name,
  });
  if (error) throw toAppError(error);
  return requireRow(data);
}

/** Admin-only rename at the exact observed version. A stale version is raised, never replayed. */
export async function renameWorkOrderCostCategory(
  current: WorkOrderCostCategoryVersion,
  name: string,
): Promise<WorkOrderCostCategory> {
  const version = requireVersion(current);
  const { data, error } = await supabase.rpc('rename_work_order_cost_category_if_current', {
    p_id: version.id,
    p_expected_updated_at: version.updated_at,
    p_name: name,
  });
  if (error) throw toAppError(error);
  return requireRow(data);
}

/** Admin-only archive/restore at the exact observed version. A stale version is raised, never replayed. */
export async function setWorkOrderCostCategoryArchived(
  current: WorkOrderCostCategoryVersion,
  archived: boolean,
): Promise<WorkOrderCostCategory> {
  const version = requireVersion(current);
  if (typeof archived !== 'boolean') {
    throw new AppError('archived state is required', '22023');
  }
  const { data, error } = await supabase.rpc('set_work_order_cost_category_archived_if_current', {
    p_id: version.id,
    p_expected_updated_at: version.updated_at,
    p_archived: archived,
  });
  if (error) throw toAppError(error);
  return requireRow(data);
}

export function archiveWorkOrderCostCategory(current: WorkOrderCostCategoryVersion): Promise<WorkOrderCostCategory> {
  return setWorkOrderCostCategoryArchived(current, true);
}

export function restoreWorkOrderCostCategory(current: WorkOrderCostCategoryVersion): Promise<WorkOrderCostCategory> {
  return setWorkOrderCostCategoryArchived(current, false);
}

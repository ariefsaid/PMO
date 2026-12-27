import { supabase } from '@/src/lib/supabase/client';
import { assertWriteLanded, toAppError } from '@/src/lib/appError';
import type { Tables, TablesInsert } from '@/src/lib/supabase/database.types';
import { nullableArg } from './nullableArg';
import { fetchAllPages } from '@/src/lib/pagedRead';

export interface IssueClosingReportSettings {
  org_id: string;
  enabled: boolean;
  /** `text` with a CHECK ('type' | 'department_groups') in the database, which the generated type states as `string`. */
  grouping_mode: 'type' | 'department_groups';
  created_at: string;
  updated_at: string;
  updated_by: string | null;
}

/** The generated row says `grouping_mode: string`; the column's CHECK bounds it, so narrow where it is read. */
const groupingMode = (row: Tables<'issue_closing_report_settings'>): IssueClosingReportSettings =>
  ({ ...row, grouping_mode: row.grouping_mode as IssueClosingReportSettings['grouping_mode'] });

export interface IssueDepartmentGroup {
  id: string;
  org_id: string;
  name: string;
  issue_types: string[];
  created_at?: string;
  updated_at?: string;
}

export interface IssueDepartmentGroupInput {
  id?: string;
  name: string;
  issue_types: string[];
}

export interface IssueClosingTimeReportRow {
  department: string;
  total_issues: number;
  closed_issues: number;
  open_issues: number;
  avg_closing_hours: number | null;
  median_closing_hours: number | null;
  overdue_issues: number;
}

export interface IssueClosingTimeReportFilter {
  dateFrom?: string;
  dateTo?: string;
  groupingMode?: 'type' | 'department_groups';
}

interface PostgrestErrorLike {
  message: string;
  code?: string;
}

function throwWrite(error: PostgrestErrorLike): never {
  throw toAppError(error);
}

/**
 * Fetch the organisation's closing-time report settings.
 * Returns null if not configured yet (which defaults to enabled=false).
 */
export async function getIssueClosingReportSettings(): Promise<IssueClosingReportSettings | null> {
  const { data, error } = await supabase
    .from('issue_closing_report_settings')
    .select('*')
    .maybeSingle();
  if (error) throwWrite(error);
  return data ? groupingMode(data) : null;
}

/**
 * Update or initialize the organisation's closing-time report settings.
 */
export async function updateIssueClosingReportSettings(
  input: { enabled?: boolean; grouping_mode?: 'type' | 'department_groups' },
): Promise<IssueClosingReportSettings> {
  const { data: current } = await supabase
    .from('issue_closing_report_settings')
    .select('org_id')
    .maybeSingle();

  if (current?.org_id) {
    const patch: Partial<IssueClosingReportSettings> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof input.enabled === 'boolean') patch.enabled = input.enabled;
    if (input.grouping_mode) patch.grouping_mode = input.grouping_mode;

    const { data, error } = await supabase
      .from('issue_closing_report_settings')
      .update(patch)
      .eq('org_id', current.org_id)
      .select('*')
      .single();
    if (error) throwWrite(error);
    return groupingMode(data);
  }

  // Insert default/initial row
  const insert = {
    enabled: input.enabled ?? false,
    grouping_mode: input.grouping_mode ?? 'type',
  };
  // `org_id` is stamped by issue_closing_report_settings_stamp_org_id (migration 1424), which introspection cannot see,
  // so the generated Insert type asks for a column the client must not send (ADR-0017).
  const { data, error } = await supabase
    .from('issue_closing_report_settings')
    .insert(insert as TablesInsert<'issue_closing_report_settings'>)
    .select('*')
    .single();
  if (error) throwWrite(error);
  return groupingMode(data);
}

/**
 * List all custom department groups for the caller's organisation.
 */
export async function listIssueDepartmentGroups(): Promise<IssueDepartmentGroup[]> {
  return fetchAllPages((from, to) => supabase
    .from('issue_department_groups')
    .select('*')
    .order('name', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to));
}

/**
 * Create or update a department group.
 */
export async function saveIssueDepartmentGroup(input: IssueDepartmentGroupInput): Promise<IssueDepartmentGroup> {
  if (input.id) {
    const { data, error } = await supabase
      .from('issue_department_groups')
      .update({
        name: input.name.trim(),
        issue_types: input.issue_types,
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.id)
      .select('*')
      .single();
    if (error) throwWrite(error);
    assertWriteLanded(data ? [data] : [], 'Department group not found or you do not have permission.');
    return data;
  }

  const { data, error } = await supabase
    .from('issue_department_groups')
    .insert({
      name: input.name.trim(),
      issue_types: input.issue_types,
    })
    .select('*')
    .single();
  if (error) throwWrite(error);
  return data;
}

/**
 * Delete a department group by id.
 */
export async function deleteIssueDepartmentGroup(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('issue_department_groups')
    .delete()
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Department group not found or you do not have permission to delete it.');
}

/**
 * Fetch the aggregated closing-time report by department from the database RPC.
 */
export async function getIssueClosingTimeReport(
  filter?: IssueClosingTimeReportFilter,
): Promise<IssueClosingTimeReportRow[]> {
  const { data, error } = await supabase.rpc('get_issue_closing_time_report', {
    p_date_from: nullableArg(filter?.dateFrom || null),
    p_date_to: nullableArg(filter?.dateTo || null),
    p_grouping_mode: nullableArg(filter?.groupingMode || null),
  });
  if (error) throwWrite(error);
  return (data ?? []).map((row: Record<string, unknown>) => ({
    department: String(row.department ?? 'Unassigned'),
    total_issues: Number(row.total_issues ?? 0),
    closed_issues: Number(row.closed_issues ?? 0),
    open_issues: Number(row.open_issues ?? 0),
    avg_closing_hours: row.avg_closing_hours !== null && row.avg_closing_hours !== undefined ? Number(row.avg_closing_hours) : null,
    median_closing_hours: row.median_closing_hours !== null && row.median_closing_hours !== undefined ? Number(row.median_closing_hours) : null,
    overdue_issues: Number(row.overdue_issues ?? 0),
  }));
}

/** One validated site day of a work order: the report's site day, its stopped time, and the difference, in minutes. */
export interface WorkOrderEffectiveHoursRow {
  work_date: string;
  /** Null when the report has no start/end time; never shown as 0. */
  worked_minutes: number | null;
  stopped_minutes: number;
  effective_minutes: number | null;
  has_times: boolean;
}

/**
 * Effective working hours of a work order per day (migration 1823): worked (the validated daily site report's site day) minus
 * stopped (its idle periods), from reports already captured. A security-invoker read, so the caller's own row security applies.
 */
export async function getWorkOrderEffectiveHours(workOrderId: string, from: string, to: string): Promise<WorkOrderEffectiveHoursRow[]> {
  const { data, error } = await supabase.rpc('get_work_order_effective_hours', { p_work_order: workOrderId, p_from: from, p_to: to });
  if (error) throwWrite(error);
  return (data ?? []).map((r) => ({
    work_date: r.work_date,
    worked_minutes: r.has_times ? r.worked_minutes : null,
    stopped_minutes: r.stopped_minutes,
    effective_minutes: r.has_times ? r.effective_minutes : null,
    has_times: r.has_times,
  }));
}

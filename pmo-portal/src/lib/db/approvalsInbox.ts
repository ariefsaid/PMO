import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import type { Role } from '@/src/auth/AuthContext';
import type { Json } from '@/src/lib/supabase/database.types';

/** One kind's rows exactly as that kind's own list read returned them (PostgREST row shape). */
type RawRows = Record<string, unknown>[];

/**
 * `approvals_inbox()` (migration 2911): every list the Approvals page used to read, in one caller-scoped read.
 * A kind the caller's role never read is absent. A kind whose read failed is named in `failed` and its key is absent,
 * so it fails alone, as it did when it had its own request.
 */
export interface ApprovalsInboxRaw {
  failed: string[];
  decisions?: RawRows;
  standing?: boolean;
  material?: RawRows;
  acceptances?: RawRows;
  leave?: RawRows;
  medical?: RawRows;
  medicalCanEnter?: boolean;
  timesheets?: RawRows;
  reopenable?: RawRows;
  pushes?: RawRows;
  procurements?: RawRows;
  procurementRoutes?: RawRows;
  expenses?: RawRows;
  expenseRoutes?: RawRows;
  imprestPlans?: RawRows;
  imprestReplenishments?: RawRows;
  invoices?: RawRows;
  invoiceTier?: string;
}

const isRow = (v: Json | undefined): v is { [key: string]: Json | undefined } => typeof v === 'object' && v !== null && !Array.isArray(v);
const rowsOf = (v: Json | undefined): RawRows | undefined => (Array.isArray(v) ? v.filter(isRow) : undefined);
const flagOf = (v: Json | undefined): boolean | undefined => (typeof v === 'boolean' ? v : undefined);

/** `viewRole` is the role the page narrowed the timesheet manager queue by; the database still decides which rows exist. */
export async function readApprovalsInbox(viewRole: Role | null, client: typeof supabase = supabase, signal?: AbortSignal): Promise<ApprovalsInboxRaw> {
  const call = viewRole ? client.rpc('approvals_inbox', { p_view_role: viewRole }) : client.rpc('approvals_inbox');
  const { data, error } = await (signal ? call.abortSignal(signal) : call);
  if (error) throw toAppError(error);
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.failed)) {
    throw new AppError('Approvals inbox unavailable', 'PGRST103');
  }
  return {
    failed: data.failed.filter((kind): kind is string => typeof kind === 'string'),
    decisions: rowsOf(data.decisions), standing: flagOf(data.standing), material: rowsOf(data.material),
    acceptances: rowsOf(data.acceptances), leave: rowsOf(data.leave), medical: rowsOf(data.medical), medicalCanEnter: flagOf(data.medicalCanEnter),
    timesheets: rowsOf(data.timesheets), reopenable: rowsOf(data.reopenable), pushes: rowsOf(data.pushes),
    procurements: rowsOf(data.procurements), procurementRoutes: rowsOf(data.procurementRoutes),
    expenses: rowsOf(data.expenses), expenseRoutes: rowsOf(data.expenseRoutes),
    imprestPlans: rowsOf(data.imprestPlans), imprestReplenishments: rowsOf(data.imprestReplenishments),
    invoices: rowsOf(data.invoices), invoiceTier: typeof data.invoiceTier === 'string' ? data.invoiceTier : undefined,
  };
}

type RowKind = 'decisions' | 'material' | 'acceptances' | 'leave' | 'medical' | 'timesheets' | 'reopenable' | 'pushes' | 'procurements'
  | 'procurementRoutes' | 'expenses' | 'expenseRoutes' | 'imprestPlans' | 'imprestReplenishments' | 'invoices';

/** The raw rows of one kind (empty when the caller's role never read that kind), or the failure that kind alone had. */
export function inboxRows(inbox: ApprovalsInboxRaw, kind: RowKind, failedAs: string = kind): RawRows {
  if (inbox.failed.includes(failedAs)) throw new AppError(`Approvals inbox: ${failedAs} unavailable`, 'PGRST103');
  return inbox[kind] ?? [];
}

/** A yes/no fact of the inbox, or the failure it alone had. */
export function inboxFlag(inbox: ApprovalsInboxRaw, kind: 'standing' | 'medicalCanEnter', failedAs: string): boolean {
  if (inbox.failed.includes(failedAs)) throw new AppError(`Approvals inbox: ${failedAs} unavailable`, 'PGRST103');
  return inbox[kind] === true;
}

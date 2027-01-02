import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import { fetchAllPages } from '@/src/lib/pagedRead';
import type { DatabaseListedKind } from '@/src/lib/approvals/waitingKinds';

export interface WaitingDecisionRow {
  kind: DatabaseListedKind;
  recordId: string;
  projectId: string | null;
  title: string;
  createdAt: string;
  /** A payment request also names who asks, its project and its amount with tax. The amount is null for a person who may not read it. */
  requesterName?: string | null;
  amount?: number | null;
  currency?: string | null;
  projectName?: string | null;
  /** The purchase that the caller decides with this request. The database names it, so that the purchase is not a second row. */
  purchaseId?: string | null;
}

/** `my_waiting_decisions()` (1560): what the caller may decide now among the kinds that had no per-person read. The database is the authority. */
export async function listWaitingDecisions(signal?: AbortSignal): Promise<WaitingDecisionRow[]> {
  const data = await fetchAllPages((from, to) => supabase.rpc('my_waiting_decisions').range(from, to), signal);
  return toWaitingDecisionRows(data);
}

/** The rows of `my_waiting_decisions()` as the screen holds them (also what the Approvals inbox reads once for every kind). */
export function toWaitingDecisionRows(data: { kind: string; record_id: string; project_id: string | null; title: string; created_at: string; requester_name: string | null; amount: number | null; currency: string | null; project_name: string | null; purchase_id: string | null }[]): WaitingDecisionRow[] {
  return data.map((r) => ({ kind: r.kind as DatabaseListedKind, recordId: r.record_id, projectId: r.project_id, title: r.title, createdAt: r.created_at,
    requesterName: r.requester_name, amount: r.amount, currency: r.currency, projectName: r.project_name, purchaseId: r.purchase_id }));
}

/** `my_decision_standing()` (1560): true when the caller can decide anything at all, so the Approvals entry is offered. */
export async function hasDecisionStanding(): Promise<boolean> {
  const { data, error } = await supabase.rpc('my_decision_standing');
  if (error) throw toAppError(error);
  return data === true;
}

/**
 * `my_waiting_for_you_count()` (2846): the Approvals badge's ONE read — the same population the Approvals
 * inbox builds from its list reads (`useWaitingForYou`), summed by the database instead of downloaded.
 * The arms mirror the inbox per kind; the transition RPCs stay the authority (ADR-0016). A light account
 * or an inactive member makes the call FAIL, as their list reads do — never a quiet 0.
 */
export async function readWaitingForYouCount({ signal }: { signal?: AbortSignal } = {}): Promise<number> {
  const call = supabase.rpc('my_waiting_for_you_count');
  const { data, error } = await (signal ? call.abortSignal(signal) : call);
  if (error) throw toAppError(error);
  const value = typeof data === 'number' ? data : Number(data);
  if (!Number.isFinite(value)) throw new AppError('my_waiting_for_you_count returned no number', 'PGRST103');
  return value;
}

import { fetchAllPages } from '@/src/lib/pagedRead';
import { supabase } from '@/src/lib/supabase/client';
import { throwIfAborted } from '@/src/lib/supabase/abortedFetch';
import { AppError, toAppError } from '@/src/lib/appError';
import { nullableArg } from './nullableArg';

/**
 * The light-account phone home screen's data (#2710, migrations 1205-1209). `my_home()` returns only the caller's own items:
 * assigned tasks, work orders rostered today, reported issues. No price or budget field exists in the response.
 */
export interface MyHomeTask { id: string; name: string; status: string; end_date: string | null; project_id: string; project_name: string }
/** What became of today's clock-in on a work order (1552): clocked in at `at`, waiting for the supervisor, or refused with a reason. */
export interface MyHomeCheckIn {
  state: 'clocked_in' | 'pending' | 'rejected'; at?: string | null; outcome?: string; reason?: string | null;
  /** After a refusal: the full name of the person who refused (3095). Absent from an older database. */
  by?: string | null;
  /** A waiting check-in: metres from the area centre (3095), so the card keeps saying how far after a reload. */
  distance_m?: number | null;
}
/** The work order's check-in area (3095): a centre and a radius in metres. */
export interface MyHomeArea { lat: number; lng: number; radius_m: number }
export interface MyHomeWorkOrder {
  work_order_id: string; title: string; project_name: string; crew_id: string; crew_name: string;
  /** The person's own record in the workforce register; null when they have none (no clock-in then). */
  my_worker_id: string | null; is_controller: boolean;
  /** #2705: the work order has a check-in area, so a position is read on the tap. Absent or false = today's clock-in. */
  has_area?: boolean;
  /** 3095: the area itself, so the form can say inside or outside before sending. Null or absent: the client does not hold it. */
  area?: MyHomeArea | null;
  /** Today's clock-in result here; null or absent = not clocked in yet. */
  check_in?: MyHomeCheckIn | null;
}
export interface MyHomeIssue { id: string; type: string; severity: string; status: string; incident_date: string; description: string | null }
export interface MyHome {
  today: string; tasks: MyHomeTask[]; work_orders: MyHomeWorkOrder[]; issues: MyHomeIssue[];
  /** Built-in role key that decides outside-area check-ins; null = the crew's Foreman or a crew manager. */
  decider_role: string | null;
}

/** A delivery addressed to the person, to confirm with count and photo. Supplied by the handover ticket; none exists yet. */
export interface MyDelivery { id: string; number: string; description: string; lineCount: number }

export async function getMyHome(signal?: AbortSignal): Promise<MyHome> {
  throwIfAborted(signal);
  const call = supabase.rpc('my_home');
  const { data, error } = await (signal ? call.abortSignal(signal) : call);
  if (error) throw toAppError(error);
  // `my_home` is declared `returns jsonb`, so its generated type is `Json` and carries no shape; the interface above is
  // the contract, and every field is defaulted rather than trusted.
  const home = data as unknown as MyHome | null;
  return { today: home?.today ?? '', tasks: home?.tasks ?? [], work_orders: home?.work_orders ?? [], issues: home?.issues ?? [], decider_role: home?.decider_role ?? null };
}

/** A light account may change only the status of its own task (database-enforced). */
export async function setMyTaskStatus(taskId: string, status: 'To Do' | 'In Progress' | 'Done' | 'Blocked'): Promise<void> {
  const { data, error } = await supabase.from('tasks').update({ status }).eq('id', taskId).select('id');
  if (error) throw toAppError(error);
  if (!data || data.length === 0) throw new AppError('Task not found', 'PGRST116');
}

/**
 * Transfers sent to the person that wait for their count. The database decides who sees what (a light account reads only its own
 * transfer, 1480), so the filter on `to_user_id` is for the full accounts that can read every transfer. Read-only: the count,
 * photo and confirmation go through the transfer page and `receive_stock_transfer`.
 */
export async function getMyDeliveries(userId: string): Promise<MyDelivery[]> {
  const rows = await fetchAllPages((from, to) => supabase
    .from('stock_transfers').select('id, number, note, sent_by, stock_transfer_lines(id)')
    .eq('status', 'Sent').eq('to_user_id', userId).order('sent_at', { ascending: false }).order('id').range(from, to));
  return rows.filter((r) => r.sent_by !== userId) // the sender never counts their own shipment
    .map((r) => ({ id: r.id, number: r.number, description: r.note ?? '', lineCount: r.stock_transfer_lines?.length ?? 0 }));
}

export interface SeatReport { full: number; light: number; total: number }
export async function getSeatReport(): Promise<SeatReport> {
  const { data, error } = await supabase.rpc('org_seat_report');
  if (error) throw toAppError(error);
  // `org_seat_report` is declared `returns jsonb` too: `Json` in, the shape stated here, each figure defaulted.
  const r = data as unknown as Partial<SeatReport> | null;
  return { full: Number(r?.full ?? 0), light: Number(r?.light ?? 0), total: Number(r?.total ?? 0) };
}

export type AbsenceReason = 'sick' | 'other';
export interface MyAbsence { reason: AbsenceReason; note: string | null }

/** "I am not coming in today": the caller's own report for today (the database names the person, never the client). */
export async function reportAbsence(reason: AbsenceReason, note: string): Promise<void> {
  const { error } = await supabase.rpc('report_absence', { p_reason: reason, p_note: nullableArg(note.trim() || null) });
  if (error) throw toAppError(error);
}

/** The caller takes back their own report for today, so Clock in opens again. No report left to take back is not an error. */
export async function withdrawAbsence(): Promise<void> {
  const { error } = await supabase.rpc('withdraw_absence_report');
  if (error) throw toAppError(error);
}

/**
 * The caller's report for a date, if any. The read names the person (#3200): RLS also shows a crew leader and a crew manager the
 * reports of the people they cover, so a read by date alone answered with a crew member's report as the caller's own.
 */
export async function getMyAbsence(workDate: string, personId: string): Promise<MyAbsence | null> {
  const { data, error } = await supabase.from('absence_reports').select('reason, note')
    .eq('person_id', personId).eq('work_date', workDate).limit(1);
  if (error) throw toAppError(error);
  const row = (data as MyAbsence[] | null)?.[0];
  return row ?? null;
}

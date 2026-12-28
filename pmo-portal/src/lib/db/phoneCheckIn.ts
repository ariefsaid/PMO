import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { toAppError } from '@/src/lib/appError';
import { refuseCutList } from '@/src/lib/pagedRead';
import { toStorageAppError } from '@/src/lib/storageError';

/**
 * Phone check-in at the work location (#2705, migrations 1210-1214). The database decides inside / outside from the position it
 * receives (haversine in SQL); nothing here computes distance or sends an "inside" flag.
 *
 * A clock-in proves presence only (#3237, migrations 3090-3093): it sends no hours and the database stores none. The selfie is
 * uploaded first (`uploadCheckInPhoto`) and its path goes with the check-in.
 */
export type CheckInStatus = 'recorded' | 'pending' | 'needs_position';
/** `no_photo`: the camera was blocked, so the clock-in waits for the supervisor. `no_area`: the work order has no check-in area. */
export type CheckInOutcome = 'inside' | 'outside' | 'not_rostered' | 'no_position' | 'no_area' | 'no_photo';
export interface CheckInResult { status: CheckInStatus; outcome?: CheckInOutcome; id?: string; distance_m?: number | null }

export interface CheckInArgs {
  workOrderId: string; crewId: string | null;
  /** @deprecated Not sent and not read: a clock-in sets no hours. Kept optional so the current screen still compiles. */
  hours?: number;
  position?: { lat: number; lng: number; accuracy: number };
  /** The path `uploadCheckInPhoto` returned. Without it the clock-in is a request for the supervisor (outcome `no_photo`). */
  photoPath?: string | null;
  /** Permission refused or no fix: ask the supervisor without a position. */
  noPosition?: boolean;
}

export async function phoneCheckIn(a: CheckInArgs): Promise<CheckInResult> {
  const { data, error } = await supabase.rpc('phone_check_in', {
    p_work_order_id: a.workOrderId, p_crew_id: nullableArg(a.crewId),
    p_lat: nullableArg(a.position?.lat ?? null), p_lng: nullableArg(a.position?.lng ?? null),
    p_accuracy: nullableArg(a.position?.accuracy ?? null),
    p_no_position: a.noPosition ?? false,
    p_photo_path: a.photoPath ?? undefined,
  });
  if (error) throw toAppError(error);
  // `phone_check_in` is declared `returns jsonb`, so the generated type is `Json` and carries no shape; this interface is
  // the contract.
  return data as unknown as CheckInResult;
}

export const CHECK_IN_PHOTO_BUCKET = 'checkin-photos';
/** The bucket takes jpeg and webp up to 1 MB. */
const PHOTO_EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/**
 * Upload the selfie to `<org id>/<user id>/<random name>` and return that path. The folders are the caller's own: the storage policy
 * refuses any other. A failure keeps the status code (a 413 is a photo over the limit).
 */
export async function uploadCheckInPhoto(photo: Blob, owner: { orgId: string; userId: string }): Promise<string> {
  const ext = PHOTO_EXTENSION[photo.type];
  const path = `${owner.orgId}/${owner.userId}/${crypto.randomUUID()}.${ext ?? 'jpg'}`;
  const { error } = await supabase.storage.from(CHECK_IN_PHOTO_BUCKET).upload(path, photo, { upsert: false, contentType: photo.type });
  if (error) throw toStorageAppError(error);
  return path;
}

/**
 * Short-lived addresses (60 seconds) for a list of photos, signed in ONE call. An entry that fails (no right, or the object is gone) is
 * null in the result; the others still come back. The screen signs only the open request's photo and the next one, never one per row.
 */
export async function getCheckInPhotoUrls(paths: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  if (paths.length === 0) return out;
  const { data, error } = await supabase.storage.from(CHECK_IN_PHOTO_BUCKET).createSignedUrls(paths, 60);
  if (error || !data) throw toStorageAppError(error ?? { message: 'The photo links could not be made.' });
  for (const p of paths) out[p] = null;
  for (const e of data) if (e.path && !e.error && e.signedUrl) out[e.path] = e.signedUrl;
  return out;
}

export interface CheckInRequest {
  id: string; work_order_id: string; work_order_title: string; worker_name: string; crew_id: string | null; crew_name: string | null;
  work_date: string; hours: number; outcome: CheckInOutcome; distance_m: number | null; accuracy_m: number | null; checked_in_at: string;
  /** The area this request is judged against (1553); null when the work order has none. */
  area_lat: number | null; area_lng: number | null; area_radius_m: number | null;
  /** The selfie in `checkin-photos`; null when the camera was blocked, or after the 90-day deletion. */
  photo_path: string | null;
  /** Whether the person is on the work order's roster that day (in, or leading, a rostered crew). */
  rostered: boolean;
}

export async function listCheckInRequests(): Promise<CheckInRequest[]> {
  const { data, error } = await supabase.rpc('phone_check_in_requests');
  if (error) throw toAppError(error);
  // `returns table` states no nullability, so the generated row marks every column NOT NULL; the crew, its name, the
  // distance, the accuracy and the area are genuinely absent without a position, and the outcome is bounded by the database's own case.
  return refuseCutList(data).map((row) => ({
    id: row.id, work_order_id: row.work_order_id, work_order_title: row.work_order_title, worker_name: row.worker_name,
    crew_id: row.crew_id ?? null, crew_name: row.crew_name ?? null, work_date: row.work_date, hours: row.hours,
    outcome: row.outcome as CheckInOutcome, distance_m: row.distance_m ?? null, accuracy_m: row.accuracy_m ?? null,
    checked_in_at: row.checked_in_at,
    area_lat: row.area_lat ?? null, area_lng: row.area_lng ?? null, area_radius_m: row.area_radius_m ?? null,
    photo_path: row.photo_path ?? null, rostered: row.rostered,
  }));
}

export async function decideCheckIn(id: string, approve: boolean, reason: string | null): Promise<void> {
  const { error } = await supabase.rpc('phone_check_in_decide', { p_request_id: id, p_approve: approve, p_reason: reason ?? undefined });
  if (error) throw toAppError(error);
}

export interface WorkOrderArea { lat: number; lng: number; radius_m: number }

export async function getWorkOrderArea(workOrderId: string): Promise<WorkOrderArea | null> {
  const { data, error } = await supabase.from('work_orders').select('area_lat, area_lng, area_radius_m').eq('id', workOrderId).maybeSingle();
  if (error) throw toAppError(error);
  if (!data || data.area_lat == null || data.area_lng == null || data.area_radius_m == null) return null;
  return { lat: data.area_lat, lng: data.area_lng, radius_m: data.area_radius_m };
}

/**
 * Admin, Executive, Project Manager and Finance set the area through the definer RPC (the work-order column grant names no area
 * column, so a direct write is refused); `null` clears it. The database decides who may.
 */
export async function setWorkOrderArea(workOrderId: string, area: WorkOrderArea | null): Promise<void> {
  const { error } = await supabase.rpc('set_work_order_check_in_area', {
    p_work_order: workOrderId, p_lat: nullableArg(area?.lat ?? null), p_lng: nullableArg(area?.lng ?? null), p_radius_m: nullableArg(area?.radius_m ?? null),
  });
  if (error) throw toAppError(error);
}

export async function getSupervisorRole(): Promise<string | null> {
  const { data, error } = await supabase.rpc('get_phone_check_in_supervisor_role');
  if (error) throw toAppError(error);
  return data ?? null;
}

export async function setSupervisorRole(role: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_phone_check_in_supervisor_role', { p_role: nullableArg(role) });
  if (error) throw toAppError(error);
}
